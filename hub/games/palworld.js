// Palworld dedicated server module.
'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const U = require('../lib/util');
const C = require('../lib/content');

const P = (inst) => {
  const d = inst.dir;
  return {
    win64: path.join(d, 'Pal', 'Binaries', 'Win64'),
    exe: path.join(d, 'Pal', 'Binaries', 'Win64', 'PalServer-Win64-Shipping-Cmd.exe'),
    settings: path.join(d, 'Pal', 'Saved', 'Config', 'WindowsServer', 'PalWorldSettings.ini'),
    userSettings: path.join(d, 'Pal', 'Saved', 'Config', 'WindowsServer', 'GameUserSettings.ini'),
    defaults: path.join(d, 'DefaultPalWorldSettings.ini'),
    saves: path.join(d, 'Pal', 'Saved', 'SaveGames', '0'),
    paks: path.join(d, 'Pal', 'Content', 'Paks', '~mods'),
    logic: path.join(d, 'Pal', 'Content', 'Paks', 'LogicMods'),
  };
};

// ---------------------------------------------------------------- PalWorldSettings.ini
function splitTop(s) {
  const out = []; let cur = ''; let depth = 0; let q = false;
  for (const ch of s) {
    if (ch === '"') q = !q;
    if (!q && ch === '(') depth++;
    if (!q && ch === ')') depth--;
    if (!q && depth === 0 && ch === ',') { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
function rawSettings(inst) {
  let txt = '';
  try { txt = fs.readFileSync(P(inst).settings, 'utf8'); } catch {}
  if (!/OptionSettings=\(/.test(txt)) { try { txt = fs.readFileSync(P(inst).defaults, 'utf8'); } catch { return null; } }
  return txt;
}
function parse(txt) {
  const start = txt.indexOf('OptionSettings=(');
  if (start < 0) return null;
  const open = start + 'OptionSettings='.length;
  let depth = 0, q = false, end = -1;
  for (let i = open; i < txt.length; i++) {
    const ch = txt[i];
    if (ch === '"') q = !q;
    if (q) continue;
    if (ch === '(') depth++;
    if (ch === ')') { depth--; if (depth === 0) { end = i; break; } }
  }
  const entries = splitTop(txt.slice(open + 1, end)).map((p) => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; });
  return { entries, before: txt.slice(0, open), after: txt.slice(end + 1) };
}
function getRaw(inst) { const t = rawSettings(inst); const p = t && parse(t); return p ? Object.fromEntries(p.entries) : null; }
function writeRaw(inst, updates) {
  const txt = rawSettings(inst);
  if (!txt) throw new Error('Server files are not installed yet.');
  const p = parse(txt);
  const map = new Map(p.entries);
  for (const [k, v] of Object.entries(updates)) map.set(k, String(v));
  let header = p.before;
  if (!/\[\/Script\/Pal\.PalGameWorldSettings\]/.test(header)) header = '[/Script/Pal.PalGameWorldSettings]\r\n' + header;
  fs.mkdirSync(path.dirname(P(inst).settings), { recursive: true });
  fs.writeFileSync(P(inst).settings, `${header}(${[...map].map(([k, v]) => `${k}=${v}`).join(',')})${p.after}`);
}
function ensureSettings(inst) {
  const s = getRaw(inst);
  if (!s) return;
  const u = {};
  if (!(s.AdminPassword || '').replace(/"/g, '')) u.AdminPassword = `"${crypto.randomBytes(9).toString('base64url')}"`;
  if (s.RCONEnabled !== 'True') u.RCONEnabled = 'True';
  if (s.RESTAPIEnabled !== 'True') u.RESTAPIEnabled = 'True';
  if (s.PublicPort !== String(inst.port)) u.PublicPort = String(inst.port);
  if (s.ServerPlayerMaxNum !== String(inst.maxPlayers)) u.ServerPlayerMaxNum = String(inst.maxPlayers);
  // Give each Palworld server its own admin ports so several can run side by side.
  const off = inst.port - 8211;
  if (!s.RCONPort || s.RCONPort === '25575') u.RCONPort = String(25575 + (off > 0 && off < 1000 ? off : 0));
  if (!fs.existsSync(P(inst).settings) || Object.keys(u).length) writeRaw(inst, u);
}
const adminPw = (inst) => ((getRaw(inst) || {}).AdminPassword || '').replace(/^"|"$/g, '');

// ---- ban list: Pal/Saved/SaveGames/banlist.txt, one ID per line (steam_7656...). The server reads it at start; while it runs, the REST API bans and unbans.
const A = require('../lib/access');
const banFile = (inst) => path.join(inst.dir, 'Pal', 'Saved', 'SaveGames', 'banlist.txt');
const banLines = (inst) => { try { return fs.readFileSync(banFile(inst), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean); } catch { return []; } };
const saveBans = (inst, l) => { fs.mkdirSync(path.dirname(banFile(inst)), { recursive: true }); fs.writeFileSync(banFile(inst), l.length ? l.join('\r\n') + '\r\n' : ''); };
const palId = (who) => { const t = String(who).trim(); if (/^(steam|xbox|gdk)_\w+$/i.test(t)) return t; return 'steam_' + A.needSteam(t); };
const palAccess = {
  whitelistWhy: 'Palworld has no whitelist. To keep strangers out, set a join password in Settings (Server password).',
  bans: {
    hint: 'Steam ID or steamcommunity.com/profiles/ link',
    note: 'Ban players from the Players list, or paste their Steam ID here.',
    list: (inst) => banLines(inst).map((id) => ({ id, name: (inst.banNames || {})[id] || id, detail: (inst.banNames || {})[id] ? id : '', url: /^steam_\d{17}$/.test(id) ? `https://steamcommunity.com/profiles/${id.slice(6)}` : '' })),
    async add(inst, who, ctx, b = {}) {
      const id = palId(who); if (b.name) inst.banNames = { ...(inst.banNames || {}), [id]: String(b.name).slice(0, 60) };
      if (ctx.running) await rest(inst, 'POST', 'ban', { userid: id, message: 'Banned' }).catch(() => {});
      if (!banLines(inst).includes(id)) saveBans(inst, [...banLines(inst), id]); return { name: (inst.banNames || {})[id] || id };
    },
    async remove(inst, id, ctx) {
      if (ctx.running) await rest(inst, 'POST', 'unban', { userid: id }).catch(() => {});
      saveBans(inst, banLines(inst).filter((x) => x !== id)); if (inst.banNames) delete inst.banNames[id];
    },
  },
};

async function rest(inst, method, ep, body) {
  const s = getRaw(inst) || {};
  const r = await fetch(`http://127.0.0.1:${s.RESTAPIPort || 8212}/v1/api/${ep}`, {
    method, headers: { Authorization: 'Basic ' + Buffer.from(`admin:${adminPw(inst)}`).toString('base64'), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`REST ${ep}: ${r.status} ${t}`);
  try { return JSON.parse(t); } catch { return t; }
}
function rcon(inst, command) {
  return new Promise((resolve, reject) => {
    const s = getRaw(inst) || {};
    const sock = net.connect(Number(s.RCONPort || 25575), '127.0.0.1');
    let buf = Buffer.alloc(0); let authed = false; let done = false; let out = '';
    const finish = (err) => { if (done) return; done = true; sock.destroy(); err ? reject(err) : resolve(out.trim()); };
    const timer = setTimeout(() => (authed ? finish() : finish(new Error('RCON timeout'))), 4000);
    const send = (id, type, body) => {
      const b = Buffer.from(body, 'utf8'); const pkt = Buffer.alloc(14 + b.length);
      pkt.writeInt32LE(10 + b.length, 0); pkt.writeInt32LE(id, 4); pkt.writeInt32LE(type, 8); b.copy(pkt, 12); sock.write(pkt);
    };
    sock.on('connect', () => send(1, 3, adminPw(inst)));
    sock.on('error', (e) => { clearTimeout(timer); finish(e); });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4) {
        const size = buf.readInt32LE(0); if (buf.length < size + 4) break;
        const id = buf.readInt32LE(4); const type = buf.readInt32LE(8);
        const body = buf.slice(12, 4 + size - 2).toString('utf8'); buf = buf.slice(4 + size);
        if (!authed && type === 2) {
          if (id === -1) { clearTimeout(timer); return finish(new Error('RCON auth failed')); }
          authed = true; send(2, 2, command); clearTimeout(timer); setTimeout(() => finish(), 1500);
        } else if (authed && type === 0) { out += body; clearTimeout(timer); setTimeout(() => finish(), 300); }
      }
    });
  });
}

// ---------------------------------------------------------------- mods
const ue4ssMods = (inst) => fs.existsSync(path.join(P(inst).win64, 'Mods')) && !fs.existsSync(path.join(P(inst).win64, 'ue4ss'))
  ? path.join(P(inst).win64, 'Mods') : path.join(P(inst).win64, 'ue4ss', 'Mods');
const ue4ssInstalled = (inst) => fs.existsSync(path.join(P(inst).win64, 'ue4ss', 'UE4SS.dll')) || fs.existsSync(path.join(P(inst).win64, 'UE4SS.dll'));

function copyTracked(inst, src, dest, files) {
  for (const f of U.walk(src)) {
    const to = path.join(dest, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(src, f), to);
    files.push(path.relative(inst.dir, to));
  }
}
// Work out what kind of mod an extracted folder is and copy it to the right place.
function placeMod(inst, stage, name) {
  const files = []; const types = new Set(); const claimed = new Set();
  const all = U.walk(stage).map((f) => f.split(path.sep).join('/'));
  const claim = (pre) => all.forEach((f) => { if (pre === '' || f.startsWith(pre)) claimed.add(f); });
  const palRoot = all.map((f) => f.match(/^(.*?)(?:^|\/)Pal\/(Binaries|Content)\//)).find(Boolean);
  if (palRoot) { const pre = palRoot[1] ? palRoot[1] + '/' : ''; copyTracked(inst, path.join(stage, pre, 'Pal'), path.join(inst.dir, 'Pal'), files); claim(pre + 'Pal/'); types.add('game-files'); }
  const ue = all.find((f) => !claimed.has(f) && /(^|\/)UE4SS\.dll$/i.test(f));
  if (ue) {
    const dir = path.posix.dirname(ue); const root = /(^|\/)ue4ss$/i.test(dir) ? path.posix.dirname(dir) : dir;
    copyTracked(inst, root === '.' ? stage : path.join(stage, root), P(inst).win64, files); claim(root === '.' ? '' : root + '/'); types.add('ue4ss');
  }
  const modDirs = new Set();
  for (const f of all) { if (claimed.has(f)) continue; const m = f.match(/^(.*?)(?:^|\/)?(Scripts\/main\.lua|dlls\/main\.dll)$/i); if (m) modDirs.add(m[1].replace(/\/$/, '')); }
  for (const md of modDirs) {
    const base = md ? path.posix.basename(md) : '';
    const modName = !base || /^(mod|mods|lua|scripts?|ue4ss|shimloader)$/i.test(base) ? U.safeName(name).replace(/\s+/g, '') : base;
    const target = path.join(ue4ssMods(inst), modName);
    copyTracked(inst, md ? path.join(stage, md) : stage, target, files);
    fs.writeFileSync(path.join(target, 'enabled.txt'), ''); files.push(path.relative(inst.dir, path.join(target, 'enabled.txt')));
    claim(md ? md + '/' : ''); types.add('lua');
  }
  for (const f of all) {
    if (claimed.has(f) || !/\.(pak|ucas|utoc)$/i.test(f)) continue;
    const dest = /(^|\/)LogicMods\//i.test(f) ? P(inst).logic : P(inst).paks;
    fs.mkdirSync(dest, { recursive: true });
    const to = path.join(dest, path.posix.basename(f)); fs.copyFileSync(path.join(stage, f), to);
    files.push(path.relative(inst.dir, to)); claimed.add(f); types.add(dest === P(inst).logic ? 'logic-pak' : 'pak');
  }
  if (!files.length) throw new Error('Could not recognise this mod (no .pak files, UE4SS mod folder, or Pal/ folder inside).');
  return { files, types: [...types] };
}
async function installArchive(inst, file, meta, ctx) {
  const stage = U.tmpPath('stage');
  try {
    if (/\.(pak|ucas|utoc)$/i.test(meta.filename || file)) { fs.mkdirSync(stage, { recursive: true }); fs.copyFileSync(file, path.join(stage, meta.filename || path.basename(file))); }
    else await U.extract(file, stage);
    if (C.find(inst, meta.id)) C.remove(inst, meta.id);
    const placed = placeMod(inst, stage, meta.name);
    const item = C.add(inst, { ...meta, kind: 'mod', ...placed, tags: placed.types });
    ctx.log(`Installed "${meta.name}" (${placed.types.join(', ')}).`);
    if (placed.types.includes('lua') && !ue4ssInstalled(inst)) ctx.log('This is a UE4SS script mod: install "UE4SS (mod loader)" from the Browse tab for it to load.');
    return item;
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

// ---------------------------------------------------------------- player tweaks
// Things Palworld has no server setting for. A small server-side script (palworld-tweaks/main.lua) changes the game's own values through
// UE4SS. Players install nothing. With every tweak at its default, neither the script nor the mod loader is put on the server.
// ok = comfortable range, max = the most BSSU accepts. These are BSSU's own careful estimates, not limits published by Palworld:
// carry weight is a 32-bit float (it gets imprecise as it grows), health is stored multiplied by 1000, unused stat points are 16-bit.
const TWEAKS = {
  noTemperature: { def: false, quick: true, label: 'Turn off heat and cold', help: 'Players never take damage or get hungrier from the weather, so no heat or cold gear is needed.' },
  noHunger: { def: false, quick: true, label: 'Turn off player hunger', help: 'Players stop getting hungry. Eating still works.' },
  noPalHunger: { def: false, quick: true, label: 'Turn off Pal hunger', help: 'Pals stop getting hungry, including the ones working at bases.' },
  playerEditor: { def: false, label: "Edit players' stats", help: 'Adds an Edit stats button for each player in the Players tab.' },
  carryWeight: { def: 300, min: 1, max: 100000, ok: [300, 5000], label: 'Carry weight to start with', help: 'How much every player can carry before adding stat points. Normal is 300.' },
  weightPerPoint: { def: 50, min: 0, max: 5000, ok: [50, 1000], label: 'Extra carry weight per stat point', help: 'Normal is 50.' },
  healthPerPoint: { def: 100, min: 0, max: 10000, ok: [100, 500], label: 'Extra health per stat point', help: 'Normal is 100.' },
  staminaPerPoint: { def: 10, min: 0, max: 1000, ok: [10, 50], label: 'Extra stamina per stat point', help: 'Normal is 10.' },
  attackPerPoint: { def: 2, min: 0, max: 100, ok: [2, 10], label: 'Extra attack per stat point', help: 'Normal is 2.' },
  workPerPoint: { def: 50, min: 0, max: 1000, ok: [50, 200], label: 'Extra work speed per stat point', help: 'Normal is 50.' },
  capturePerPoint: { def: 0.5, min: 0, max: 10, ok: [0.5, 2], label: 'Extra capture power per capture point', help: 'Normal is 0.5. Players get capture points from effigies, not from levels.' },
  pointsPerLevel: { def: 1, min: 1, max: 20, ok: [1, 5], whole: true, label: 'Stat points per level', help: 'Normal is 1. Only counts for levels gained while this is on, and players keep the points.' },
};
const tweakValue = (inst, k) => (inst.tweaks && inst.tweaks[k] !== undefined ? inst.tweaks[k] : TWEAKS[k].def);
const changedTweaks = (inst) => Object.keys(TWEAKS).filter((k) => tweakValue(inst, k) !== TWEAKS[k].def);
function checkRange(label, v, r) {
  if (v === '' || !Number.isFinite(Number(v)) || Number(v) < r.min || Number(v) > r.max) throw new Error(`${label} must be between ${r.min} and ${r.max}.`);
}
function setTweak(inst, k, v) {
  const t = TWEAKS[k]; if (!t) return;
  if (typeof t.def === 'boolean') v = v === true;
  else {
    v = v === '' || v == null ? t.def : Number(v);
    checkRange(t.label, v, t);
    if (t.whole) v = Math.round(v);
  }
  inst.tweaks = { ...(inst.tweaks || {}), [k]: v };
}
const UE4SS_TESTED = 'v4.0.0'; // checked against Palworld v1.1.0
async function applyTweaks(inst, ctx) {
  const on = changedTweaks(inst); const loader = C.find(inst, 'ue4ss');
  const dirOf = () => path.join(ue4ssMods(inst), 'BSSUTweaks');
  if (!on.length) {
    fs.rmSync(dirOf(), { recursive: true, force: true });
    // Take the mod loader out again too, if it was only there for the tweaks.
    if (loader && loader.forTweaks && !C.list(inst).some((c) => c.id !== 'ue4ss' && (c.tags || []).some((t) => /lua|logic-pak|game-files/.test(t)))) { C.remove(inst, 'ue4ss'); ctx.log('Player tweaks are all off: removed the mod loader that BSSU added for them.'); }
    return;
  }
  if (!ue4ssInstalled(inst)) {
    ctx.log('Player tweaks need the UE4SS mod loader. Backing up the world, then adding it...');
    if (fs.existsSync(module.exports.backupDir(inst)) && ctx.backup) ctx.backup();
    await module.exports.content.install(inst, 'loader', { id: 'ue4ss', name: 'UE4SS (mod loader)', url: 'https://github.com/UE4SS-RE/RE-UE4SS', description: 'Script mod loader for Unreal Engine games. Added by BSSU for player tweaks.', tag: UE4SS_TESTED, forTweaks: true }, ctx);
  }
  const dir = dirOf(); const status = path.join(dir, 'status.txt');
  fs.mkdirSync(path.join(dir, 'Scripts'), { recursive: true });
  fs.rmSync(status, { force: true });
  fs.copyFileSync(path.join(__dirname, 'palworld-tweaks', 'main.lua'), path.join(dir, 'Scripts', 'main.lua'));
  const rel = path.relative(P(inst).win64, status).split(path.sep).join('/');
  fs.writeFileSync(path.join(dir, 'Scripts', 'config.lua'), `-- Written by BSSU on every start. Change these in BSSU, not here.\nreturn {\n  statusFile = "${rel}",\n${on.map((k) => `  ${k} = ${tweakValue(inst, k)},`).join('\n')}\n}\n`);
  fs.writeFileSync(path.join(dir, 'enabled.txt'), '');
  // Report in the console whether the game accepted them (a Palworld update could break this).
  const t0 = Date.now();
  const timer = setInterval(() => {
    let txt = ''; try { txt = fs.readFileSync(status, 'utf8'); } catch {}
    if (!txt && Date.now() - t0 < 120000) return;
    clearInterval(timer);
    const bad = txt.split(/\r?\n/).filter((l) => l.startsWith('FAILED')).map((l) => l.slice(7)); const good = txt.split(/\r?\n/).filter((l) => l.startsWith('OK')).map((l) => l.slice(3));
    if (good.length) ctx.log(`Player tweaks on: ${good.join(', ')}.`, 'resp');
    if (bad.length) ctx.log(`Player tweaks that didn't work: ${bad.join(', ')}. A Palworld update may have changed something.`, 'err');
    if (!txt) ctx.log("Player tweaks didn't load. The rest of the server isn't affected.", 'err');
  }, 1000);
  timer.unref();
}

// ---------------------------------------------------------------- player stat editor (talks to the script in palworld-tweaks/main.lua)
// 50 is the game's own limit (PalGameSetting.MaxUseablePoint_SumStatusPointAndExStatusPoint_PerParameter): SetStatusPoint ignores more.
const STAT_OK = { min: 0, max: 50, ok: [0, 50] };
const statFields = (inst) => [
  { key: 'health', label: 'Health', per: tweakValue(inst, 'healthPerPoint'), unit: 'health', ...STAT_OK },
  { key: 'stamina', label: 'Stamina', per: tweakValue(inst, 'staminaPerPoint'), unit: 'stamina', ...STAT_OK },
  { key: 'attack', label: 'Attack', per: tweakValue(inst, 'attackPerPoint'), unit: 'attack', ...STAT_OK },
  { key: 'weight', label: 'Carry weight', per: tweakValue(inst, 'weightPerPoint'), unit: 'carry weight', ...STAT_OK },
  { key: 'work', label: 'Work speed', per: tweakValue(inst, 'workPerPoint'), unit: 'work speed', ...STAT_OK },
  { key: 'unspent', label: 'Unspent stat points', min: 0, max: 1000, ok: [0, 100] },
];
const tweakDir = (inst) => path.join(ue4ssMods(inst), 'BSSUTweaks');
const editorReady = (inst) => { try { return fs.readFileSync(path.join(tweakDir(inst), 'status.txt'), 'utf8').includes('player stat editing'); } catch { return false; } };
const editorQueue = {}; const editBackups = {}; let editorSeq = 0;
function askEditor(inst, verb, who, extra = []) {
  const run = async () => {
    const dir = tweakDir(inst); const id = `${process.pid}-${++editorSeq}`; const clean = (s) => String(s || '').replace(/[\r\n]/g, ' ');
    const reply = path.join(dir, 'reply.txt');
    fs.rmSync(reply, { force: true });
    fs.writeFileSync(path.join(dir, 'request.tmp'), [id, verb, clean(who.uid).replace(/-/g, '').toUpperCase(), clean(who.name), ...extra].join('\n') + '\n');
    fs.renameSync(path.join(dir, 'request.tmp'), path.join(dir, 'request.txt'));
    for (const end = Date.now() + 8000; Date.now() < end;) {
      await new Promise((r) => setTimeout(r, 150));
      let l; try { l = fs.readFileSync(reply, 'utf8').split(/\r?\n/); } catch { continue; }
      if (l[0] !== id) continue;
      if (l[1] !== 'ok') throw new Error(l[2] || 'The server refused that.');
      return Object.fromEntries(l.slice(2).filter(Boolean).map((x) => { const [k, v] = x.split('='); return [k, Number(v)]; }));
    }
    fs.rmSync(path.join(dir, 'request.txt'), { force: true });
    throw new Error("The server didn't answer. Try again in a moment.");
  };
  const p = (editorQueue[inst.id] || Promise.resolve()).then(run, run); editorQueue[inst.id] = p.catch(() => {}); return p;
}
// Stat points a player's level gives, at this server's points-per-level setting (used to ask before going over).
const withEarned = (inst, now) => ({ ...now, earned: Math.max(0, now.level - 1) * tweakValue(inst, 'pointsPerLevel') });
const playerStats = {
  state: (inst) => ({ on: editorReady(inst), enabled: changedTweaks(inst).length > 0, fields: statFields(inst) }),
  get: async (inst, who) => withEarned(inst, await askEditor(inst, 'get', who)),
  async set(inst, who, values, ctx) {
    const lines = [];
    for (const f of statFields(inst)) {
      if (values[f.key] === undefined) continue;
      checkRange(f.label, values[f.key], f);
      if (!Number.isInteger(Number(values[f.key]))) throw new Error(`${f.label} must be a whole number.`);
      lines.push(`${f.key}=${Number(values[f.key])}`);
    }
    if (!lines.length) return playerStats.get(inst, who);
    // One world backup per server run, before the first edit: stat points are saved with the character.
    const started = fs.statSync(path.join(tweakDir(inst), 'status.txt')).mtimeMs;
    if (editBackups[inst.id] !== started && ctx && ctx.backup) { ctx.backup(); editBackups[inst.id] = started; }
    const now = await askEditor(inst, 'set', who, lines);
    const missed = lines.filter((l) => { const [k, v] = l.split('='); return now[k] !== Number(v); });
    if (missed.length) throw new Error(`The game didn't accept: ${missed.join(', ')}. It allows 50 points per stat, including bonus points.`);
    if (ctx) ctx.log(`Stats changed for ${who.name || who.uid}: ${lines.join(', ')}.`);
    return withEarned(inst, now);
  },
};

// ---------------------------------------------------------------- settings presentation
const QUICK = ['ServerName', 'ServerDescription', 'ServerPassword', 'AdminPassword', 'ServerPlayerMaxNum', 'Difficulty', 'DeathPenalty', 'ExpRate', 'PalCaptureRate',
  'PalSpawnNumRate', 'WorkSpeedRate', 'CollectionDropRate', 'EnemyDropItemRate', 'DayTimeSpeedRate', 'NightTimeSpeedRate', 'PalEggDefaultHatchingTime',
  'GuildPlayerMaxNum', 'BaseCampMaxNumInGuild', 'BaseCampWorkerMaxNum', 'bIsPvP', 'bEnableFriendlyFire', 'bEnableInvaderEnemy'];
const SELECTS = { Difficulty: ['None', 'Casual', 'Normal', 'Hard'], DeathPenalty: ['None', 'Item', 'ItemAndEquipment', 'All'] };
const LABELS = { ServerPlayerMaxNum: 'Max players (1–32)', ServerPassword: 'Join password', DeathPenalty: 'On death, drop', ExpRate: 'XP rate', PalEggDefaultHatchingTime: 'Egg hatch time (hours)', bEnableInvaderEnemy: 'Raids on bases' };
// Official settings about players, shown together with the tweaks at the top of the Settings tab.
const PLAYER = {
  PlayerDamageRateAttack: ['Player damage dealt', '1 is normal, 2 is double.'],
  PlayerDamageRateDefense: ['Player damage taken', '1 is normal. Lower is tougher: 0.5 means half damage.'],
  PlayerStaminaDecreaceRate: ['Player stamina use', '1 is normal. Lower means stamina lasts longer.'],
  PlayerAutoHPRegeneRate: ['Player health regeneration', '1 is normal, 2 heals twice as fast.'],
  PlayerAutoHpRegeneRateInSleep: ['Player health regeneration while sleeping', '1 is normal, 2 heals twice as fast.'],
  PlayerStomachDecreaceRate: ['Player hunger speed', '1 is normal, 0.5 is half as fast. Does nothing while player hunger is turned off.'],
  ItemWeightRate: ['Item weight', '1 is normal, 0.5 makes everything weigh half.'],
  EquipmentDurabilityDamageRate: ['Gear wear', '1 is normal, 0.5 makes gear last twice as long.'],
};
const RANGES = { // comfortable range and max for official settings (see TWEAKS)
  ServerPlayerMaxNum: { min: 1, max: 32, ok: [1, 32] },
  ExpRate: { min: 0, max: 20, ok: [0.5, 5] },
  PalCaptureRate: { min: 0, max: 10, ok: [0.5, 2] },
  PalSpawnNumRate: { min: 0, max: 3, ok: [0.5, 2] },   // more Pals = more server load
  WorkSpeedRate: { min: 0, max: 20, ok: [0.5, 5] },
  CollectionDropRate: { min: 0, max: 10, ok: [0.5, 3] },
  EnemyDropItemRate: { min: 0, max: 10, ok: [0.5, 3] },
  DayTimeSpeedRate: { min: 0.1, max: 10, ok: [0.3, 3] },
  NightTimeSpeedRate: { min: 0.1, max: 10, ok: [0.3, 3] },
  PalEggDefaultHatchingTime: { min: 0, max: 240, ok: [0, 24] },
  GuildPlayerMaxNum: { min: 1, max: 100, ok: [1, 32] },
  BaseCampMaxNumInGuild: { min: 1, max: 10, ok: [1, 6] },
  BaseCampWorkerMaxNum: { min: 1, max: 50, ok: [5, 20] },
  PlayerDamageRateAttack: { min: 0, max: 10, ok: [0.5, 3] },
  PlayerDamageRateDefense: { min: 0, max: 10, ok: [0.3, 2] },
  PlayerStaminaDecreaceRate: { min: 0, max: 10, ok: [0.2, 2] },
  PlayerAutoHPRegeneRate: { min: 0, max: 20, ok: [0.5, 5] },
  PlayerAutoHpRegeneRateInSleep: { min: 0, max: 20, ok: [0.5, 5] },
  PlayerStomachDecreaceRate: { min: 0, max: 10, ok: [0.2, 2] },
  ItemWeightRate: { min: 0, max: 10, ok: [0.1, 1] },
  EquipmentDurabilityDamageRate: { min: 0, max: 10, ok: [0.2, 2] },
};
// "bIsPvP" -> "PvP", "PalAutoHPRegeneRate" -> "Pal Auto HP Regen Rate": keep short forms whole when splitting at capitals.
const SHORT = { PvP: 'Pvp', RESTAPI: 'RestApi', RCON: 'Rcon', HP: 'Hp', UId: 'Uid', TTL: 'Ttl', URL: 'Url', IP: 'Ip', FX: 'Fx', UNKO: 'Unko' };
const WHOLE = { Pvp: 'PvP', 'Rest Api': 'REST API', Rcon: 'RCON', Hp: 'HP', Uid: 'ID', Ttl: 'TTL', Url: 'URL', Ip: 'IP', Fx: 'FX', Unko: 'UNKO', Decreace: 'Decrease', Regene: 'Regen' };
function splitName(k) {
  let s = k.replace(/^b(?=[A-Z])/, '');
  for (const [a, b] of Object.entries(SHORT)) s = s.split(a).join(b);
  s = s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^Is (?=.)/, '');
  for (const [a, b] of Object.entries(WHOLE)) s = s.replace(new RegExp(`\\b${a}\\b`, 'g'), b);
  return s;
}
const pretty = (k) => (PLAYER[k] && PLAYER[k][0]) || LABELS[k] || splitName(k);

// ---------------------------------------------------------------- worlds
function activeWorld(inst) {
  try { const m = fs.readFileSync(P(inst).userSettings, 'utf8').match(/DedicatedServerName=(\w+)/); return m && m[1]; } catch { return null; }
}
function setActiveWorld(inst, id) {
  const f = P(inst).userSettings;
  let t = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  if (/DedicatedServerName=\w*/.test(t)) t = t.replace(/DedicatedServerName=\w*/, `DedicatedServerName=${id}`);
  else if (/\[\/Script\/Pal\.PalGameLocalSettings\]/.test(t)) t = t.replace(/\[\/Script\/Pal\.PalGameLocalSettings\]/, `$&\r\nDedicatedServerName=${id}`);
  else t += `\r\n[/Script/Pal.PalGameLocalSettings]\r\nDedicatedServerName=${id}\r\n`;
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t);
}
const worldNames = (inst) => U.readJSON(path.join(U.DATA, 'instances', inst.id, 'world-names.json'), {});

const TS_SORTS = [{ id: 'downloads', name: 'Most downloads' }, { id: 'likes', name: 'Most liked' }, { id: 'newest', name: 'Newest' }, { id: 'updated', name: 'Recently updated' }, { id: 'name', name: 'Name' }];
module.exports = {
  id: 'palworld',
  name: 'Palworld',
  description: 'Dedicated Palworld server via SteamCMD, with UE4SS / .pak mod support.',
  defaultPort: 8211, protocol: 'UDP', maxPlayersLimit: 32,
  flavors: [{ id: 'dedicated', name: 'Dedicated server', description: 'Official Palworld dedicated server (Steam app 2394010).' }],
  async versions() { return [{ id: 'latest', label: 'Latest (Steam)' }]; },
  defaults: () => ({ maxPlayers: 32, launchArgs: '-useperfthreads -NoAsyncLoadingThread -UseMultithreadForDS' }),

  async install(inst, ctx) {
    ctx.log('Installing / updating Palworld server files with SteamCMD (about 6 GB on first install)...');
    ctx.log('SteamCMD prints very little while it downloads — BSSU shows the progress below every 20 seconds. This can take 5–30 minutes depending on your internet.');
    // SteamCMD is silent while downloading when its output is piped, so report how much has arrived.
    const TOTAL = 6.0 * 1024 ** 3; let last = -1; const t0 = Date.now();
    const timer = setInterval(() => {
      try {
        const got = U.dirSize(inst.dir);
        if (got === last) { ctx.log(`Still working… (${Math.round((Date.now() - t0) / 60000)} min so far — Steam may be verifying or unpacking)`); return; }
        last = got;
        ctx.log(`Downloaded about ${(got / 1024 ** 3).toFixed(2)} GB of ~6 GB (${Math.min(99, Math.round(got / TOTAL * 100))}%)`);
      } catch {}
    }, 20000);
    try {
      await U.steamcmd(['+force_install_dir', inst.dir, '+app_update', '2394010', 'validate'], ctx.log);
      if (!fs.existsSync(P(inst).exe)) {
        // First SteamCMD run often only updates itself; run once more.
        ctx.log('SteamCMD finished updating itself — now downloading the Palworld server...');
        await U.steamcmd(['+force_install_dir', inst.dir, '+app_update', '2394010', 'validate'], ctx.log);
      }
    } finally { clearInterval(timer); }
    if (!fs.existsSync(P(inst).exe)) throw new Error('Palworld server files did not install.');
    ensureSettings(inst);
  },
  installed: (inst) => fs.existsSync(P(inst).exe),
  async launch(inst, ctx) {
    ensureSettings(inst);
    if (ctx) { try { await applyTweaks(inst, ctx); } catch (e) { ctx.log(`Player tweaks couldn't be added, starting without them: ${e.message}`, 'err'); } }
    return { cmd: P(inst).exe, args: ['Pal', `-port=${inst.port}`, `-players=${inst.maxPlayers}`, ...String(inst.launchArgs || '').split(/\s+/).filter(Boolean)], cwd: P(inst).win64 };
  },
  ready: /Running Palworld dedicated server|Game Engine Initialized/i,
  async probeReady(inst) { await rest(inst, 'GET', 'info'); return true; },
  async stop(inst, ctx) {
    try { await rest(inst, 'POST', 'save'); } catch { try { await rcon(inst, 'Save'); } catch {} }
    try { await rest(inst, 'POST', 'shutdown', { waittime: 1, message: 'Server shutting down' }); } catch { try { await rcon(inst, 'Shutdown 1 Server_shutting_down'); } catch {} }
  },
  async command(inst, cmd, ctx) {
    const [name, ...args] = cmd.replace(/^\//, '').split(/\s+/);
    try { const out = await rcon(inst, cmd.replace(/^\//, '')); ctx.log(out || '(ok)', 'resp'); return; } catch (e) {
      const text = args.join(' ');
      const map = {
        save: () => rest(inst, 'POST', 'save'), broadcast: () => rest(inst, 'POST', 'announce', { message: text }),
        showplayers: () => rest(inst, 'GET', 'players'), info: () => rest(inst, 'GET', 'info'),
        kickplayer: () => rest(inst, 'POST', 'kick', { userid: args[0], message: args.slice(1).join(' ') }),
        banplayer: () => rest(inst, 'POST', 'ban', { userid: args[0], message: args.slice(1).join(' ') }),
        unbanplayer: () => rest(inst, 'POST', 'unban', { userid: args[0] }),
      };
      const fn = map[name.toLowerCase()];
      if (!fn) throw new Error(`RCON failed (${e.message})`);
      const r = await fn(); ctx.log(typeof r === 'string' ? r || '(ok)' : JSON.stringify(r, null, 2), 'resp');
    }
  },
  quickCommands: [{ label: 'Save world', cmd: 'Save' }, { label: 'Show players', cmd: 'ShowPlayers' }, { label: 'Info', cmd: 'Info' }],
  broadcast: (msg) => `Broadcast ${msg}`,
  help: ['Save', 'Broadcast <message>', 'ShowPlayers', 'Info', 'KickPlayer <userid>', 'BanPlayer <userid>', 'UnBanPlayer <userid>', 'Shutdown <seconds> <message>', 'DoExit'],

  async stats(inst) {
    const out = {};
    try { const m = await rest(inst, 'GET', 'metrics'); Object.assign(out, { players: m.currentplayernum, maxPlayers: m.maxplayernum, fps: m.serverfps, day: m.days }); } catch {}
    try { const i = await rest(inst, 'GET', 'info'); out.version = i.version; } catch {}
    return out;
  },
  playerStats,
  async players(inst) {
    const r = await rest(inst, 'GET', 'players');
    return (r.players || []).map((p) => ({ name: p.name, id: p.userId, uid: p.playerId, detail: `Lv ${p.level} · ${Math.round(p.ping || 0)} ms` }));
  },
  async kick(inst, id) { await rest(inst, 'POST', 'kick', { userid: id, message: 'Kicked' }); },
  async ban(inst, id, ctx, name) { await palAccess.bans.add(inst, id, { running: true }, { name }); },
  access: palAccess,

  settings: {
    get(inst) {
      const s = getRaw(inst); if (!s) return null;
      const tweaks = Object.entries(TWEAKS).map(([k, t], i) => ({ key: `tweak.${k}`, label: t.label, help: t.help, group: 'Players', type: typeof t.def === 'boolean' ? 'bool' : 'num', value: tweakValue(inst, k), min: t.min, max: t.max, ok: t.ok, quick: !!t.quick, order: 100 + i }));
      return [...tweaks, ...Object.entries(s).map(([k, v]) => {
        let type = 'text', value = v;
        if (v === 'True' || v === 'False') { type = 'bool'; value = v === 'True'; }
        else if (SELECTS[k]) { type = 'select'; }
        else if (/^-?\d+(\.\d+)?$/.test(v)) { type = 'num'; value = Number(v); }
        else if (/^".*"$/.test(v)) value = v.slice(1, -1);
        else type = 'raw';
        return { key: k, label: pretty(k), type, value, options: SELECTS[k], quick: QUICK.includes(k), order: QUICK.indexOf(k), ...(PLAYER[k] ? { group: 'Players', help: PLAYER[k][1] } : {}), ...(type === 'num' ? RANGES[k] : {}) };
      })];
    },
    set(inst, values) {
      const s = getRaw(inst) || {};
      const out = {};
      // Check everything first, so one bad number doesn't leave half the changes saved.
      for (const [k, v] of Object.entries(values)) {
        const t = k.startsWith('tweak.') && TWEAKS[k.slice(6)];
        if (t && t.ok && v !== '' && v != null) checkRange(t.label, v, t);
        if (RANGES[k]) checkRange(pretty(k), v, RANGES[k]);
        else if (!t && v === '' && /^-?\d+(\.\d+)?$/.test(s[k] || '')) throw new Error(`${pretty(k)} needs a number.`);
      }
      for (const [k, v] of Object.entries(values)) {
        if (k.startsWith('tweak.')) { setTweak(inst, k.slice(6), v); continue; }
        const cur = s[k] || '';
        if (typeof v === 'boolean') out[k] = v ? 'True' : 'False';
        else if (/^".*"$/.test(cur) || (cur === '' && typeof v === 'string' && !/^[\w.]+$/.test(v))) out[k] = `"${String(v).replace(/"/g, '')}"`;
        else out[k] = String(v);
      }
      if (out.ServerPlayerMaxNum) { inst.maxPlayers = Math.max(1, Math.min(32, Math.round(Number(out.ServerPlayerMaxNum)) || 32)); out.ServerPlayerMaxNum = String(inst.maxPlayers); }
      if (out.PublicPort) inst.port = Number(out.PublicPort) || inst.port;
      writeRaw(inst, out);
    },
  },
  onOptionsChanged(inst) { try { ensureSettings(inst); } catch {} },

  worlds: {
    createFields: [{ key: 'name', label: 'World name (just for this list)', type: 'text' }],
    list(inst) {
      const dir = P(inst).saves; const active = activeWorld(inst); const names = worldNames(inst);
      const ids = fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'Level.sav'))) : [];
      if (active && !ids.includes(active)) ids.push(active);
      return ids.map((id) => {
        const p = path.join(dir, id);
        const exists = fs.existsSync(path.join(p, 'Level.sav'));
        return { id, name: names[id] || id, active: id === active, size: exists ? U.dirSize(p) : 0, modified: exists ? fs.statSync(path.join(p, 'Level.sav')).mtimeMs : null, pending: !exists };
      });
    },
    create(inst, opts) {
      const id = crypto.randomBytes(16).toString('hex').toUpperCase();
      const names = worldNames(inst); names[id] = opts.name || `World ${Object.keys(names).length + 1}`;
      U.writeJSON(path.join(U.DATA, 'instances', inst.id, 'world-names.json'), names);
      setActiveWorld(inst, id);
      return { id, note: 'The new world is generated the next time the server starts.' };
    },
    activate(inst, id) { setActiveWorld(inst, id); },
    rename(inst, id, name) { const n = worldNames(inst); n[id] = name; U.writeJSON(path.join(U.DATA, 'instances', inst.id, 'world-names.json'), n); },
    remove(inst, id) { if (id === activeWorld(inst)) throw new Error('Switch to another world before deleting this one.'); fs.rmSync(path.join(P(inst).saves, id), { recursive: true, force: true }); },
    dir: (inst, id) => path.join(P(inst).saves, id),
  },
  backupDir: (inst) => path.join(inst.dir, 'Pal', 'Saved', 'SaveGames'),

  // Modpacks: r2modman / Gale profile exports (.r2z) or share codes, and plain .zip bundles of several mods.
  modpack: {
    accept: '.r2z,.zip',
    formats: 'r2modman / Gale profile exports (.r2z) or a profile code, or a .zip bundle containing several mods (.pak files and/or UE4SS mod folders).',
    sources: [{ id: 'code', name: 'r2modman / Gale profile code', kind: 'text', placeholder: 'Profile code, e.g. 0192f3a8-…' }],
    createsServer: false,
    async fetch(source, ref, hub, ctx) {
      const code = String(ref).trim();
      ctx.log(`Fetching profile ${code}...`);
      const txt = await U.fetchText(`https://thunderstore.io/api/experimental/legacyprofile/get/${encodeURIComponent(code)}/`);
      const b64 = txt.replace(/^#r2modman\s*/, '').trim();
      const file = U.tmpPath('profile.r2z'); fs.writeFileSync(file, Buffer.from(b64, 'base64'));
      return { file, filename: 'profile.r2z' };
    },
    async read(file, filename) {
      const stage = U.tmpPath('pack'); await U.extract(file, stage);
      try {
        const r2x = path.join(stage, 'export.r2x');
        if (fs.existsSync(r2x)) {
          const y = fs.readFileSync(r2x, 'utf8');
          const name = (y.match(/profileName:\s*(.+)/) || [])[1] || filename.replace(/\.\w+$/, '');
          const mods = [...y.matchAll(/-\s*name:\s*([\w.\-]+)[\s\S]*?enabled:\s*(true|false)/g)].filter((m) => m[2] === 'true').map((m) => m[1]);
          return { format: 'r2z', name: name.trim(), mods, count: mods.length };
        }
        return { format: 'bundle', name: filename.replace(/\.\w+$/, ''), count: U.walk(stage).filter((f) => /\.(pak|lua|zip)$/i.test(f)).length };
      } finally { fs.rmSync(stage, { recursive: true, force: true }); }
    },
    async apply(inst, file, filename, info, ctx) {
      let ok = 0; const failed = [];
      if (info.format === 'r2z') {
        const pkgs = await U.fetchJSON('https://thunderstore.io/c/palworld/api/v1/package/');
        const skip = /^(Thunderstore-unreal_shimloader|ebkr-r2modman|Kesomannen-GaleModManager)$/i;
        for (const full of info.mods) {
          if (skip.test(full)) continue;
          const p = pkgs.find((x) => x.full_name.toLowerCase() === full.toLowerCase());
          if (!p) { failed.push(full); ctx.log(`Not found on Thunderstore: ${full}`, 'err'); continue; }
          const v = p.versions[0];
          try {
            await module.exports.content.install(inst, 'thunderstore', { id: `ts-${p.full_name}`.toLowerCase(), name: p.name.replace(/_/g, ' '), version: v.version_number, icon: v.icon, url: p.package_url, description: v.description, download: v.download_url }, ctx);
            ok++;
          } catch (e) { failed.push(full); ctx.log(`Failed: ${full} (${e.message})`, 'err'); }
        }
      } else {
        // A bundle: install each inner archive separately, then whatever loose mods are left as one item.
        const stage = U.tmpPath('bundle'); await U.extract(file, stage);
        try {
          for (const inner of U.walk(stage).filter((f) => /\.(zip|7z|rar)$/i.test(f))) {
            try { await installArchive(inst, path.join(stage, inner), { id: 'file-' + U.safeName(path.basename(inner, path.extname(inner))).toLowerCase(), name: path.basename(inner, path.extname(inner)), source: 'modpack', filename: path.basename(inner) }, ctx); ok++; fs.rmSync(path.join(stage, inner)); }
            catch (e) { failed.push(inner); ctx.log(`Failed: ${inner} (${e.message})`, 'err'); }
          }
          if (U.walk(stage).some((f) => /\.(pak|ucas|utoc|lua|dll)$/i.test(f))) {
            if (C.find(inst, 'pack-' + U.safeName(info.name).toLowerCase())) C.remove(inst, 'pack-' + U.safeName(info.name).toLowerCase());
            const placed = placeMod(inst, stage, info.name);
            C.add(inst, { id: 'pack-' + U.safeName(info.name).toLowerCase(), name: info.name, source: 'modpack', kind: 'mod', ...placed, tags: placed.types });
            ok++;
          }
        } finally { fs.rmSync(stage, { recursive: true, force: true }); }
      }
      ctx.log(`Modpack "${info.name}": ${ok} installed${failed.length ? `, ${failed.length} failed` : ''}.`, failed.length ? 'err' : 'resp');
      return { installed: ok, failed };
    },
  },

  content: {
    label: 'Mods',
    sources(inst) {
      return [
        { id: 'thunderstore', name: 'Thunderstore', description: 'Palworld mods with one-click install.', sorts: TS_SORTS, filters: [{ id: 'category', name: 'Category', options: ['Mods', 'Libraries', 'Tools', 'Audio', 'Misc'].map((c) => ({ id: c, name: c })) }] },
        { id: 'loader', name: 'Mod loader', description: 'UE4SS, needed for script (Lua) mods.' },
      ];
    },
    banner(inst) { return ue4ssInstalled(inst) ? null : 'UE4SS (the mod loader) is not installed. Script/Lua mods need it; .pak mods work without it. Get it from Browse → Mod loader.'; },
    async search(inst, source, q, hub, o = {}) {
      if (source === 'loader') {
        return [{ id: 'ue4ss', name: 'UE4SS (mod loader)', author: 'UE4SS-RE', description: 'Script mod loader for Unreal Engine games. Required for Lua mods.', icon: '', downloads: null, url: 'https://github.com/UE4SS-RE/RE-UE4SS' }];
      }
      const pkgs = await U.fetchJSON('https://thunderstore.io/c/palworld/api/v1/package/');
      const skip = new Set(['r2modman', 'GaleModManager', 'unreal_shimloader']);
      const ql = (q || '').toLowerCase();
      const cat = (o.filter || {}).category; const PER = 30; const page = o.page || 1;
      const all = pkgs.filter((p) => !p.is_deprecated && !skip.has(p.name) && (!cat || (p.categories || []).includes(cat))).map((p) => {
        const v = p.versions[0];
        return { id: `ts-${p.full_name}`.toLowerCase(), name: p.name.replace(/_/g, ' '), author: p.owner, version: v.version_number, description: v.description, icon: v.icon,
          downloads: p.versions.reduce((a, x) => a + x.downloads, 0), likes: p.rating_score, created: p.date_created, updated: p.date_updated, url: p.package_url, download: v.download_url };
      }).filter((x) => !ql || (x.name + x.description + x.author).toLowerCase().includes(ql))
        .sort({ likes: (a, b) => b.likes - a.likes, newest: (a, b) => String(b.created).localeCompare(a.created), updated: (a, b) => String(b.updated).localeCompare(a.updated), name: (a, b) => a.name.localeCompare(b.name) }[o.sort] || ((a, b) => b.downloads - a.downloads));
      return { items: all.slice((page - 1) * PER, page * PER), page, pages: Math.max(1, Math.ceil(all.length / PER)), total: all.length };
    },
    async install(inst, source, item, ctx) {
      let url = item.download, version = item.version, meta = { id: item.id, name: item.name, source, icon: item.icon, url: item.url, description: item.description, version };
      if (source === 'loader') {
        const rel = await U.fetchJSON('https://api.github.com/repos/UE4SS-RE/RE-UE4SS/releases/' + (item.tag ? `tags/${item.tag}` : 'latest'));
        const asset = (rel.assets || []).find((a) => /^UE4SS_v[\d.]+\.zip$/i.test(a.name));
        if (!asset) throw new Error('No UE4SS release found.');
        url = asset.browser_download_url; meta = { ...meta, id: 'ue4ss', version: rel.tag_name, ...(item.forTweaks ? { forTweaks: true } : {}) };
      }
      const tmp = U.tmpPath('dl');
      ctx.log(`Downloading ${item.name}...`);
      const filename = await U.download(url, tmp);
      try { return await installArchive(inst, tmp, { ...meta, filename }, ctx); } finally { fs.rmSync(tmp, { force: true }); }
    },
    async installFile(inst, file, filename, meta, ctx) {
      const name = filename.replace(/\.(zip|7z|rar|pak)$/i, '');
      return installArchive(inst, file, { id: 'file-' + U.safeName(name).toLowerCase(), name, source: meta.source || 'file', url: meta.url || '', filename, ...meta }, ctx);
    },
    accept: '.zip,.7z,.rar,.pak',
    untracked(inst) {
      const out = C.untracked(inst, [path.relative(inst.dir, P(inst).paks), path.relative(inst.dir, P(inst).logic)], (n) => /\.pak$/i.test(n));
      const md = ue4ssMods(inst);
      if (fs.existsSync(md)) {
        const tracked = C.list(inst).flatMap((c) => c.files.map((f) => f.toLowerCase()));
        for (const e of fs.readdirSync(md, { withFileTypes: true })) {
          if (e.name === 'BSSUTweaks') continue;   // BSSU's own (player tweaks)
          const rel = path.relative(inst.dir, path.join(md, e.name)).toLowerCase();
          if (e.isDirectory() && !tracked.some((t) => t.startsWith(rel + path.sep))) out.push(path.relative(inst.dir, path.join(md, e.name)));
        }
      }
      return out;
    },
    configFiles(inst, item) {
      return item.files.filter((f) => /\.(lua|ini|json|txt|cfg|toml|ya?ml)$/i.test(f) && !/enabled\.txt$/i.test(f))
        .sort((a, b) => (/config|setting/i.test(b) - /config|setting/i.test(a)) || a.localeCompare(b));
    },
  },
};
