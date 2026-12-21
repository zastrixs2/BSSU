// Project Zomboid (Build 42). Runs on the Java that comes with it and reads commands from its console.
// Everything the server makes goes into <server>\Zomboid. The settings pages are built from the game's own files, which explain every setting.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const U = require('../lib/util');
const C = require('../lib/content');
const W = require('../lib/workshop');

const APP = 380870, GAME = 108600;
const home = (inst, ...p) => path.join(inst.dir, 'Zomboid', ...p);
const world = (inst) => inst.world || 'bssu';
const iniFile = (inst, w = world(inst)) => home(inst, 'Server', `${w}.ini`);
const luaFile = (inst, w = world(inst)) => home(inst, 'Server', `${w}_SandboxVars.lua`);
const javaExe = (inst) => path.join(inst.dir, 'jre64', 'bin', 'java.exe');
const clean = (v) => String(v ?? '').replace(/[\r\n]/g, ' ').slice(0, 2000);
const PRESETS = [['Apocalypse', 'Apocalypse', 'The normal game. Tough, slow zombies, scarce loot.'], ['Outbreak', 'Outbreak', 'More relaxed.'], ['Rising', 'Rising', 'Day one: the outbreak grows over time.'], ['Extinction', 'Extinction', 'Very hard.'], ['SixMonthsLater', 'Six months later', 'Power and water are gone, houses are looted.']];

// ---- the two settings files
function readIni(inst) {
  const f = iniFile(inst); const out = []; let note = []; if (!fs.existsSync(f)) return out;
  for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (l.startsWith('#')) { note.push(l.replace(/^#\s?/, '')); continue; }
    const i = l.indexOf('='); if (i > 0) out.push({ key: l.slice(0, i), value: l.slice(i + 1), note: note.join(' ') }); note = [];
  }
  return out;
}
const iniValue = (inst, k) => (readIni(inst).find((x) => x.key === k) || {}).value || '';
// Lua settings are one per line, with tables inside: "Speed" in ZombieLore becomes "ZombieLore.Speed".
function eachLua(lines, fn) {
  const stack = []; let note = [];
  lines.forEach((l, i) => {
    const t = l.trim(); let m;
    if (t.startsWith('--')) { note.push(t.slice(2).trim()); return; }
    if ((m = t.match(/^(\w+)\s*=\s*\{$/))) stack.push(m[1]); else if (/^\},?$/.test(t)) stack.pop();
    else if ((m = l.match(/^(\s*)(\w+)(\s*=\s*)(.*?)(,?)\s*$/))) fn({ key: [...stack.slice(1), m[2]].join('.'), value: m[4], note, line: i, put: (v) => `${m[1]}${m[2]}${m[3]}${v}${m[5]}` });
    note = [];
  });
}
function readLua(inst) { const out = []; if (fs.existsSync(luaFile(inst))) eachLua(fs.readFileSync(luaFile(inst), 'utf8').split(/\r?\n/), (e) => out.push(e)); return out; }
function writeLua(inst, values) {
  const lines = fs.readFileSync(luaFile(inst), 'utf8').split(/\r?\n/);
  eachLua(lines, (e) => { if (e.key in values) lines[e.line] = e.put(values[e.key]); });
  fs.writeFileSync(luaFile(inst), lines.join('\n'));
}

// ---- names and choices in plain English, from the game's own language file
const words = {};
function lang(inst) {
  if (words[inst.dir]) return words[inst.dir];
  const read = (n) => { try { return JSON.parse(fs.readFileSync(path.join(inst.dir, 'media', 'lua', 'shared', 'Translate', 'EN', n), 'utf8')); } catch { return {}; } };
  return (words[inst.dir] = { s: read('Sandbox.json'), u: read('UI.json') });
}
const spaced = (k) => k.replace(/New$|^.*\./g, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/^(\w)(.*)$/, (m, a, b) => a + b.replace(/ [A-Z](?=[a-z])/g, (x) => x.toLowerCase()));
const ALIAS = { Zombies: 'ZombieCount', Distribution: 'ZombieDistribution' };
const groupOf = (k) => (/^(ZombieLore|ZombieConfig)\.|^Zombie|^Distribution$/.test(k) ? 'Zombies' : /^MultiplierConfig\./.test(k) ? 'XP rates' : /Loot|RollsMultiplier/.test(k) ? 'Loot' : /Car|Vehicle|Gas|Fuel|Siren|Traffic/.test(k) ? 'Vehicles and fuel' : /^Animal|Rat|Fish/.test(k) ? 'Animals' : /Farm|Plant|Nature|Compost|Food|Nutrition|Fridge/.test(k) ? 'Farming and food' : /^(Day|Start|Night|Temperature|Rain|Fog|Max(Fog|Rain)|Climate|Water|Elec|Erosion|TimeSince|Helicopter|MetaEvent|Basement|Map\.|EnableSnow)/.test(k) ? 'World, time and weather' : 'Survival');
const HIDE = /^(VERSION|Version|ResetID|ServerPlayerID|DefaultPort|UDPPort|MaxPlayers|RCONPort|RCONPassword|server_browser_announced_ip|Mods|WorkshopItems)$/;
const LABEL = { PublicName: 'Server name', Password: 'Join password', PublicDescription: 'Description', Open: 'Anyone can join', Public: "Show in the game's server list", PVP: 'Players can hurt each other', PauseEmpty: 'Pause when nobody is on', UPnP: 'Open router ports automatically (UPnP)', ServerWelcomeMessage: 'Welcome message', Map: 'Map folders', VoiceEnable: 'Voice chat', Seed: 'World seed', BackupsCount: "Game's own backups to keep", BackupsOnStart: "Game's own backup on every start" };
const HELP = { UPnP: 'Asks your router to forward the ports for you. Off means BSSU never changes your router.', BackupsOnStart: 'BSSU already makes backups, so this is off to save space.', Open: 'Off means only people you add with the adduser command can join.' };
const QUICK = ['PublicName', 'Password', 'PVP', 'PauseEmpty', 'Zombies', 'ZombieLore.Speed', 'DayLength', 'MultiplierConfig.Global', 'FoodLootNew'];
const QLABEL = { 'ZombieLore.Speed': 'Zombie speed', 'MultiplierConfig.Global': 'XP rate (all skills)', FoodLootNew: 'Food loot', Zombies: 'Zombie count' };

function field(e, inst, sandbox) {
  const { s, u } = lang(inst); const base = e.key.split('.').pop(); const note = Array.isArray(e.note) ? e.note.join('\n') : e.note || ''; const k = ALIAS[base] || base; const num = (re) => { const m = note.match(re); return m ? Number(m[1]) : undefined; };
  const f = { key: (sandbox ? 'sb.' : '') + e.key, label: QLABEL[e.key] || LABEL[e.key] || (sandbox ? s[`Sandbox_${k}`] : u[`UI_ServerOption_${k}`]) || spaced(e.key), group: sandbox ? groupOf(e.key) : 'Server', quick: QUICK.includes(e.key) };
  f.order = f.quick ? QUICK.indexOf(e.key) : 50;
  f.help = HELP[e.key] || (note || (sandbox ? s[`Sandbox_${k}_tooltip`] : u[`UI_ServerOption_${k}_tooltip`]) || '').split('\n').filter((l) => !/^\d+ = /.test(l)).join(' ').replace(/\s*(Min|Max|Default)\s*[:=]\s*[^ ].*$/, '').trim();
  let raw = e.value; if (sandbox) raw = raw.replace(/^"(.*)"$/, '$1');
  if (raw === 'true' || raw === 'false') return { ...f, type: 'bool', value: raw === 'true' };
  if (sandbox && /^-?\d+$/.test(raw)) {
    let opts = note.split('\n').map((l) => l.match(/^(\d+) = (.+)$/)).filter(Boolean).map((m) => [m[1], m[2]]);
    if (!opts.length) for (let i = 1; s[`Sandbox_${k}_option${i}`]; i++) opts.push([String(i), s[`Sandbox_${k}_option${i}`]]);
    if (opts.some((o) => o[0] === raw)) return { ...f, type: 'select', value: raw, options: opts.map((o) => o[0]), optionLabels: opts.map((o) => o[1]) };
  }
  if (/^-?\d+(\.\d+)?$/.test(raw)) return { ...f, type: 'num', value: Number(raw), min: num(/Min: (-?[\d.]*\d)/), max: num(/Max: (-?[\d.]*\d)/), def: num(/Default: (-?[\d.]*\d)/) };
  return { ...f, type: 'text', value: raw };
}

// ---- mods: Workshop items are listed in the settings file; the server and the players download them from Steam themselves
const split = (s) => String(s || '').split(';').map((x) => x.trim()).filter(Boolean);
const bare = (id) => id.replace(/^\\/, '');
function setLists(inst, change) {
  const w = split(iniValue(inst, 'WorkshopItems')), m = split(iniValue(inst, 'Mods')).map(bare), maps = split(iniValue(inst, 'Map')); const v = { w: new Set(w), m: new Set(m), maps: new Set(maps) }; change(v);
  const main = 'Muldraugh, KY'; v.maps.delete(main);   // added maps go before the main one
  U.writeKV(iniFile(inst), { WorkshopItems: [...v.w].join(';'), Mods: [...v.m].map((x) => `\\${x}`).join(';'), Map: [...v.maps, main].join(';') });
}
function listOn(inst, it) { setLists(inst, (v) => { v.w.add(it.workshopId); (it.modIds || []).forEach((x) => v.m.add(x)); (it.mapFolders || []).forEach((x) => v.maps.add(x)); }); }
function listOff(inst, it) {
  const others = C.list(inst).filter((x) => x.id !== it.id && x.enabled); const used = (k, x) => others.some((o) => (o[k] || []).includes(x));
  setLists(inst, (v) => { v.w.delete(it.workshopId); (it.modIds || []).forEach((x) => used('modIds', x) || v.m.delete(x)); (it.mapFolders || []).forEach((x) => used('mapFolders', x) || v.maps.delete(x)); });
}
async function installMod(inst, id, ctx, seen = new Set()) {
  id = String(id); if (seen.has(id)) return null; seen.add(id);
  const [d] = await W.details([id]); if (!d || Number(d.consumer_app_id) !== GAME) throw new Error("That isn't a Project Zomboid Workshop item.");
  const kids = await W.children(id).catch(() => []); const c = W.card(d); const text = String(d.description || '').replace(/\[\/?[^\]]+\]/g, '\n');
  const tags = (d.tags || []).map((t) => t.tag); const grab = (re) => [...new Set([...text.matchAll(re)].map((m) => m[1].trim()).filter((x) => x && x.length < 100))];
  let modIds = grab(/^\W*mod\s?id\s*:\s*\\?([^\r\n,;]+)/gim), mapFolders = grab(/^\W*map folder\s*:\s*([^\r\n;]+)/gim).filter((x) => x !== 'Muldraugh, KY');
  if (!modIds.length && kids.length && !tags.some((t) => /^Build/.test(t))) { // a collection
    ctx.log(`"${c.name}" is a collection of ${kids.length} mods.`); let ok = 0;
    for (const k of kids) { try { await installMod(inst, k, ctx, seen); ok++; } catch (e) { ctx.log(`Skipped one mod: ${e.message}`, 'err'); } }
    if (!ok) throw new Error('None of the mods in that collection could be added.'); return { id: `collection-${id}`, name: c.name };
  }
  if (!modIds.length) { // the page doesn't say, so look inside the mod
    ctx.log(`Reading "${c.name}"...`);
    ({ modIds, mapFolders } = await W.withItem(GAME, id, ctx.log, (root, files) => ({
      modIds: [...new Set(files.filter((f) => /[\\/]mod\.info$/i.test(f)).map((f) => (fs.readFileSync(path.join(root, f), 'utf8').match(/^id\s*=\s*(.+)$/m) || [])[1]).filter(Boolean).map((x) => bare(x.trim())))],
      mapFolders: [...new Set(files.map((f) => (f.match(/[\\/]media[\\/]maps[\\/]([^\\/]+)[\\/]/i) || [])[1]).filter(Boolean))] })));
    if (!modIds.length) throw new Error("This Workshop item has no mod in it.");
  }
  const it = C.add(inst, { id: `workshop-${id}`, name: c.name, description: c.description, icon: c.icon, url: c.url, source: 'workshop', kind: 'mod', files: [], tags: tags.slice(0, 4), workshopId: id, modIds: modIds.map(bare), mapFolders });
  listOn(inst, it);
  if (modIds.length > 1) ctx.log(`"${c.name}" has ${modIds.length} parts: ${modIds.join(', ')}. All are on. If its page says to pick one, take the others out of "Mods that load" in Settings.`);
  if (!tags.includes('Build 42')) ctx.log(`"${c.name}" isn't marked for Build 42, so it may not work.`, 'err');
  for (const k of kids) if (!C.find(inst, `workshop-${k}`)) { try { await installMod(inst, k, ctx, seen); } catch (e) { ctx.log(`Skipped a needed mod: ${e.message}`, 'err'); } }
  ctx.log(`Added "${c.name}". The server downloads it the next time it starts.`); return it;
}

// A new world starts from one of the game's own difficulty presets.
function writePreset(inst, w, preset) {
  const f = path.join(inst.dir, 'media', 'lua', 'shared', 'Sandbox', `${PRESETS.some((p) => p[0] === preset) ? preset : 'Apocalypse'}.lua`); if (!fs.existsSync(f)) return;
  fs.mkdirSync(home(inst, 'Server'), { recursive: true });
  fs.writeFileSync(luaFile(inst, w), fs.readFileSync(f, 'utf8').replace(/^\s*return\s*\{/, 'SandboxVars = {').replace(/^(\s*)Version\s*=/m, '$1VERSION ='));
}

// ---- whitelist and bans. Accounts live in Zomboid/db/<world>.db (BSSU only reads it). The whitelist is on when "Open" is false: then only
// accounts already there can join. Changes go through the server's own commands; made while it's off, they're sent when it next starts.
const A = require('../lib/access');
const dbFile = (inst) => home(inst, 'db', `${world(inst)}.db`);
const accounts = (inst) => A.readDb(dbFile(inst), 'SELECT username, role, steamid, lastConnection FROM whitelist WHERE world = ? OR world IS NULL OR world = \'\'', world(inst));
const pzName = (n) => { const t = clean(n).replace(/"/g, '').trim(); if (!t || t.length > 40) throw new Error('Type a player name.'); return t; };
const pzSend = (inst, ctx, list, key, cmd, remove) => { if (ctx.running) ctx.send(cmd); else A.queue(inst, { list, key, cmd, remove }); };
const pending = (inst, list, rows) => { const q = A.queued(inst, list); const gone = new Set(q.filter((x) => x.remove).map((x) => x.key)); return [...rows.filter((r) => !gone.has(r.id)), ...q.filter((x) => !x.remove && !rows.some((r) => r.id === x.key)).map((x) => ({ id: x.key, name: x.key, detail: 'added when the server starts' }))]; };
const pzAccess = {
  whitelist: {
    hint: 'Player name',
    extra: { key: 'password', label: 'Password (optional)', help: 'The player types it the first time they join.' },
    note: 'With the whitelist on, only these accounts can join. Everyone who has joined before already has one.',
    on: (inst) => iniValue(inst, 'Open') === 'false',
    async setOn(inst, on, ctx) { U.writeKV(iniFile(inst), { Open: on ? 'false' : 'true' }); if (ctx.running) ctx.send(`changeoption Open "${on ? 'false' : 'true'}"`); },
    list: (inst) => pending(inst, 'whitelist', accounts(inst).filter((a) => a.role !== 1).map((a) => ({ id: a.username, name: a.username, detail: [a.role === 7 ? 'admin' : a.role >= 4 ? 'staff' : '', a.lastConnection ? `last on ${String(a.lastConnection).slice(0, 10)}` : 'never joined'].filter(Boolean).join(' · ') }))),
    async add(inst, who, ctx, b = {}) { const n = pzName(who); const pw = String(b.password || '').replace(/"/g, ''); pzSend(inst, ctx, 'whitelist', n, `adduser "${n}"${pw ? ` "${pw}"` : ''}`); if (ctx.running) await U.sleep(800); return { name: n }; },
    async remove(inst, id, ctx) { const n = pzName(id); pzSend(inst, ctx, 'whitelist', n, `removeuserfromwhitelist "${n}"`, true); if (ctx.running) await U.sleep(800); },
  },
  bans: {
    hint: 'Player name or Steam ID',
    note: 'Ban players from the Players list, or type a name or paste a Steam ID.',
    list: (inst) => pending(inst, 'bans', [
      ...accounts(inst).filter((a) => a.role === 1).map((a) => ({ id: a.username, name: a.username, detail: 'account' })),
      ...A.readDb(dbFile(inst), 'SELECT steamid, reason FROM bannedid').map((r) => ({ id: r.steamid, name: r.steamid, detail: ['Steam ID', r.reason].filter(Boolean).join(' · '), url: `https://steamcommunity.com/profiles/${r.steamid}` })),
    ]),
    async add(inst, who, ctx) { const sid = A.steam64(who); const key = sid || pzName(who); pzSend(inst, ctx, 'bans', key, sid ? `banid ${sid}` : `banuser "${key}"`); if (ctx.running) await U.sleep(800); return { name: key }; },
    async remove(inst, id, ctx) { const sid = /^\d{17}$/.test(id) ? id : null; const key = sid || pzName(id); pzSend(inst, ctx, 'bans', key, sid ? `unbanid ${sid}` : `unbanuser "${key}"`, true); if (ctx.running) await U.sleep(800); },
  },
};

const mod = {
  id: 'zomboid', name: 'Project Zomboid', letter: 'Z', color: '#b5532f', steamIcon: GAME,
  description: 'Project Zomboid (Build 42) dedicated server with Workshop mods and every sandbox setting.',
  howto: 'In Project Zomboid: Join → Favorites → Add, type the IP and the port, pick a username and password for yourself, then join.',
  sizeNote: 'about 6 GB', ownsExe: true, extraPorts: [{ offset: 1, protocol: 'UDP' }],
  defaultPort: 16261, protocol: 'UDP', maxPlayersLimit: 100, portSpan: 2,
  flavors: [{ id: 'b42', name: 'Project Zomboid', description: 'Official server, with or without Workshop mods.', content: 'mods' }],
  versions: async () => [{ id: 'latest', label: 'Newest from Steam' }],
  defaults: () => ({ maxPlayers: 16, memoryMB: 6144, updateOnStart: true, keepBackups: 5 }),
  memBudget: (inst) => (Number(inst.memoryMB) || 6144) * 1048576 * 1.35,
  createFields: [{ key: 'preset', label: 'Difficulty', type: 'select', options: PRESETS.map((p) => p[0]), optionLabels: PRESETS.map((p) => p[1]), optionHelp: PRESETS.map((p) => p[2]) }],
  applyCreate(inst, o) { if (PRESETS.some((p) => p[0] === o.preset)) inst.preset = o.preset; },
  async install(inst, ctx) {
    await U.steamApp(APP, inst.dir, ctx.log); delete words[inst.dir];
    if (!fs.existsSync(luaFile(inst))) writePreset(inst, world(inst), inst.preset);
    // The game fills in everything that isn't here on its first start. UPnP is off so BSSU never opens router ports by itself.
    if (!fs.existsSync(iniFile(inst))) U.writeKV(iniFile(inst), { PVP: 'true', PauseEmpty: 'true', Open: 'true', Public: 'false', PublicName: clean(inst.name), PublicDescription: '', Password: '', MaxPlayers: inst.maxPlayers, UPnP: 'false', BackupsCount: 1, BackupsOnStart: 'false', BackupsOnVersionChange: 'true', VoiceEnable: 'true', Map: 'Muldraugh, KY', Mods: '', WorkshopItems: '' });
    ctx.log('Installed Project Zomboid. The first start builds the world and can take a few minutes.');
  },
  update: (inst, ctx) => U.steamApp(APP, inst.dir, ctx.log, { validate: false }),
  installed: (inst) => fs.existsSync(javaExe(inst)) && fs.existsSync(path.join(inst.dir, 'java')),
  async launch(inst) {
    inst.secret = inst.secret || {}; if (!inst.secret.admin) inst.secret.admin = crypto.randomBytes(12).toString('hex');
    U.writeKV(iniFile(inst), { DefaultPort: inst.port, UDPPort: inst.port + 1, MaxPlayers: inst.maxPlayers });
    const mb = Math.max(2048, Number(inst.memoryMB) || 6144);
    const args = ['-Djava.awt.headless=true', '-Dzomboid.steam=1', '-Dzomboid.znetlog=1', '-XX:+UseZGC', '-XX:-CreateCoredumpOnCrash', '-XX:-OmitStackTraceInFastThrow', `-Xmx${mb}m`, '-Djava.library.path=natives/', '-cp', 'java/;java/projectzomboid.jar',
      'zombie.network.GameServer', `-cachedir=${home(inst)}`, '-servername', world(inst), '-adminusername', 'admin', '-adminpassword', inst.secret.admin, '-port', String(inst.port), '-udpport', String(inst.port + 1), ...(process.env.BSSU_BIND ? ['-ip', process.env.BSSU_BIND] : [])];
    return { cmd: javaExe(inst), args, cwd: inst.dir, hide: [inst.secret.admin], clean: (l) => l.replace(/^(LOG|WARN|ERROR|DEBUG)\s*:\s*(\w+)\s+f:\d+\s+st:[\d,]+(?: at .*?)?\s*>\s?/, (m, k, w) => (k === 'LOG' ? '' : `${k}: `)) };
  },
  ready: /\*\*\* SERVER STARTED/,
  // After "Server exited" the world is saved, but the program itself can hang around.
  exitLine: /Server exited\s*$/,
  async stop(inst, ctx) { ctx.send('quit'); },
  async command(inst, cmd, ctx) { ctx.send(cmd.replace(/^\//, '')); },
  quickCommands: [{ label: 'Save', cmd: 'save' }, { label: "Who's on", cmd: 'players' }, { label: 'Start rain', cmd: 'startrain' }, { label: 'Stop weather', cmd: 'stopweather' }, { label: 'Helicopter', cmd: 'chopper' }],
  broadcast: (msg) => `servermsg "${clean(msg).replace(/"/g, "'")}"`,
  playerActions: [{ label: 'Make admin', cmd: 'setaccesslevel "{id}" admin' }, { label: 'Remove admin', cmd: 'setaccesslevel "{id}" none' }],
  help: ['players', 'servermsg "message"', 'save', 'setaccesslevel "name" admin', 'kick "name"', 'banuser "name"', 'additem "name" "Base.Axe" 1', 'addvehicle "Base.VanAmbulance" "name"', 'addxp "name" Woodwork=2', 'createhorde 50 "name"', 'startrain / stoprain', 'adduser "name" "password" (when only added people can join)', 'help', 'quit (save & stop)'],
  async stats(inst, ctx) { const out = { maxPlayers: inst.maxPlayers, version: 'Build 42' }; if (ctx.cache.players) out.players = ctx.cache.players.length; return out; },
  async players(inst, ctx) {
    const lines = await ctx.capture('players', /Players connected \(\d+\)/i, 4000); const names = lines.map((l) => (l.match(/^\s*-\s?(.+?)\s*$/) || [])[1]).filter(Boolean);
    ctx.cache.players = names; return names.map((n) => ({ id: n, name: n }));
  },
  async kick(inst, id, ctx) { ctx.send(`kick "${clean(id).replace(/"/g, '')}"`); },
  async ban(inst, id, ctx) { await pzAccess.bans.add(inst, id, ctx); },
  access: pzAccess,
  onReady: (inst, ctx) => A.flush(inst, async (q) => { ctx.send(q.cmd); await U.sleep(400); }),

  onOptionsChanged(inst) { if (fs.existsSync(iniFile(inst))) U.writeKV(iniFile(inst), { DefaultPort: inst.port, UDPPort: inst.port + 1, MaxPlayers: inst.maxPlayers }); },
  settings: {
    get(inst) {
      if (!fs.existsSync(iniFile(inst))) return null;
      const ini = readIni(inst); const list = [...ini.filter((e) => !HIDE.test(e.key)).map((e) => field(e, inst, false)), ...readLua(inst).filter((e) => !HIDE.test(e.key)).map((e) => field(e, inst, true))];
      const mods = ini.find((e) => e.key === 'Mods'); if (mods) list.push({ key: 'Mods', label: 'Mods that load (in this order)', help: 'Filled in when you add mods. Separate names with ;', type: 'text', value: mods.value, group: 'Server', order: 60 });
      return list;
    },
    set(inst, values) {
      const now = Object.fromEntries(mod.settings.get(inst).map((f) => [f.key, f])); const ini = {}, sb = {};
      for (const [k, v] of Object.entries(values)) {
        const f = now[k]; if (!f) continue; if (f.type === 'num' && v === '') continue;
        if (f.type === 'num') { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${f.label}: type a number.`); if (f.max != null && n > f.max) throw new Error(`${f.label}: the highest it can go is ${f.max}.`); if (f.min != null && n < f.min) throw new Error(`${f.label}: the lowest it can go is ${f.min}.`); }
        if (f.type === 'select' && !f.options.includes(String(v))) throw new Error(`${f.label}: pick one from the list.`);
        if (k.startsWith('sb.')) sb[k.slice(3)] = f.type === 'text' ? `"${clean(v).replace(/["\\]/g, '')}"` : String(v); else ini[k] = clean(v);
      }
      if (Object.keys(ini).length) U.writeKV(iniFile(inst), ini); if (Object.keys(sb).length) writeLua(inst, sb);
    },
  },

  worlds: {
    createFields: [{ key: 'name', label: 'World name', type: 'text' }, { key: 'preset', label: 'Difficulty', type: 'select', options: PRESETS.map((p) => p[0]), optionLabels: PRESETS.map((p) => p[1]) }],
    list(inst) {
      const d = home(inst, 'Server'); const names = fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /\.ini$/i.test(f)).map((f) => f.slice(0, -4)) : [];
      return names.map((n) => { const p = home(inst, 'Saves', 'Multiplayer', n); const has = fs.existsSync(p); return { id: n, name: n === 'bssu' ? 'First world' : n, active: n === world(inst), pending: !has, size: has ? U.dirSize(p) : 0, modified: has ? fs.statSync(p).mtimeMs : 0 }; });
    },
    create(inst, o) {
      const n = String(o.name || '').trim().replace(/[^\w-]+/g, '_').slice(0, 40); if (!n) throw new Error('Type a name for the world.'); if (fs.existsSync(iniFile(inst, n))) throw new Error('A world with that name already exists.');
      if (fs.existsSync(iniFile(inst))) { fs.copyFileSync(iniFile(inst), iniFile(inst, n)); const keep = fs.readFileSync(iniFile(inst, n), 'utf8').split(/\r?\n/).filter((l) => !/^(ResetID|ServerPlayerID|Seed)=/.test(l)); fs.writeFileSync(iniFile(inst, n), keep.join('\r\n')); }
      writePreset(inst, n, o.preset); inst.world = n; return { id: n, note: 'It uses the same server settings and mods. The world is built the next time the server starts.' };
    },
    activate(inst, id) { if (!fs.existsSync(iniFile(inst, path.basename(id)))) throw new Error('World not found.'); inst.world = path.basename(id); },
    remove(inst, id) {
      const n = path.basename(id); if (n === world(inst)) throw new Error('Switch to another world before deleting this one.');
      fs.rmSync(home(inst, 'Saves', 'Multiplayer', n), { recursive: true, force: true }); fs.rmSync(home(inst, 'Saves', 'Multiplayer', `${n}_player`), { recursive: true, force: true }); fs.rmSync(home(inst, 'db', `${n}.db`), { force: true });
      for (const f of fs.readdirSync(home(inst, 'Server'))) if (f === `${n}.ini` || ['_SandboxVars.lua', '_spawnpoints.lua', '_spawnregions.lua'].some((x) => f === n + x)) fs.rmSync(home(inst, 'Server', f), { force: true });
    },
    dir: (inst, id) => home(inst, 'Saves', 'Multiplayer', path.basename(id)),
  },
  backupDir: (inst) => home(inst, 'Saves', 'Multiplayer', world(inst)),

  content: {
    label: 'Mods', accept: '',
    sources: () => [{ id: 'workshop', name: 'Steam Workshop', description: 'Players download the same mods by themselves when they join.', sorts: W.SORTS,
      filters: [{ id: 'build', name: 'Version', options: [{ id: 'any', name: 'Any version' }], none: 'Build 42' }, { id: 'tag', name: 'Type', options: ['Map', 'Vehicles', 'Weapons', 'Items', 'Building', 'Clothing/Armor', 'Farming', 'Food', 'Skills', 'Traits', 'QoL', 'Interface', 'Realistic', 'Hardmode', 'Military', 'Animals', 'Audio', 'Textures', 'Multiplayer', 'Framework', 'Misc'].map((t) => ({ id: t, name: t })) }] }],
    banner: () => null,
    search: (inst, source, q, hub, o = {}) => W.search(GAME, q, { page: o.page, sort: o.sort, tags: [(o.filter || {}).build === 'any' ? null : 'Build 42', (o.filter || {}).tag] }),
    install(inst, source, item, ctx) { if (!fs.existsSync(iniFile(inst))) throw new Error('Install the server first.'); return installMod(inst, item.id, ctx); },
    async installFile() { throw new Error('Project Zomboid servers only load mods from the Steam Workshop. Search for it there, or paste its Workshop link.'); },
    onToggle(inst, it, on) { if (on) listOn(inst, it); else listOff(inst, it); },
    onRemove(inst, it) { listOff(inst, it); fs.rmSync(path.join(inst.dir, 'steamapps', 'workshop', 'content', String(GAME), String(it.workshopId)), { recursive: true, force: true }); },
    untracked: () => [],
    configFiles: () => [],
  },
};
module.exports = mod;
