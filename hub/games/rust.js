// Rust: Vanilla, or with plugins through Oxide (uMod) or Carbon. Commands go over Rust's WebSocket remote console on 127.0.0.1.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('../lib/util');
const C = require('../lib/content');
const R = require('../lib/rcon');

const APP = 258550, ID = 'bssu';
const data = (inst, ...p) => path.join(inst.dir, 'server', ID, ...p);
const clean = (v) => String(v ?? '').replace(/["\r\n]/g, "'").slice(0, 1000);
const secret = (inst) => { inst.secret = inst.secret || {}; if (!inst.secret.rcon) inst.secret.rcon = R.makePassword(); return inst.secret.rcon; };
const rcon = (inst, cmd, o) => R.webSend(inst.port + 2, secret(inst), cmd, o);
const bind = () => process.env.BSSU_BIND || '0.0.0.0';
const base = (inst) => (inst.flavor === 'carbon' ? 'carbon' : 'oxide');
const plugDir = (inst) => path.join(base(inst), 'plugins');
const confDir = (inst) => path.join(base(inst), inst.flavor === 'carbon' ? 'configs' : 'config');
const printed = {}; // server id -> its last console lines
const randSeed = () => 1 + Math.floor(Math.random() * 2147483600);

// ---- Oxide / Carbon. A game update replaces their files, so they're put back whenever Steam's build number changed.
const buildId = (inst) => { try { return (fs.readFileSync(path.join(inst.dir, 'steamapps', `appmanifest_${APP}.acf`), 'utf8').match(/"buildid"\s+"(\d+)"/) || [])[1] || ''; } catch { return ''; } };
const hasFramework = (inst) => fs.existsSync(inst.flavor === 'carbon' ? path.join(inst.dir, 'carbon', 'managed') : path.join(inst.dir, 'RustDedicated_Data', 'Managed', 'Oxide.Rust.dll'));
async function framework(inst, ctx) {
  if (inst.flavor === 'vanilla') return;
  const build = buildId(inst); if (hasFramework(inst) && inst.frameBuild === build) return;
  let name = 'Oxide', url;
  if (inst.flavor === 'carbon') { name = 'Carbon'; url = 'https://github.com/CarbonCommunity/Carbon/releases/download/production_build/Carbon.Windows.Release.zip'; } else {
    const r = await U.githubLatest('OxideMod/Oxide.Rust'); const a = r.assets.find((x) => /^Oxide\.Rust\.zip$/i.test(x.name)); if (!a) throw new Error('Oxide has no Windows download right now. Try again later.'); url = a.url;
  }
  const zip = U.tmpPath('rust.zip');
  try { ctx.log(`Downloading ${name}...`); await U.download(url, zip); await U.extract(zip, inst.dir); } finally { fs.rmSync(zip, { force: true }); }
  for (const d of [plugDir(inst), confDir(inst)]) fs.mkdirSync(path.join(inst.dir, d), { recursive: true });
  inst.frameBuild = build; ctx.log(`${name} installed.`);
}

// ---- maps: each one is a seed and a size (or a link to a custom map). Their saves are separate files, so switching back keeps everything.
const mapId = (m) => (m.url ? `custom-${m.seed}` : `${m.size}-${m.seed}`);
const maps = (inst) => { if (!inst.maps || !inst.maps.length) inst.maps = [{ seed: randSeed(), size: 3500 }]; if (!inst.map || !inst.maps.some((m) => mapId(m) === inst.map)) inst.map = mapId(inst.maps[0]); return inst.maps; };
const current = (inst) => { const l = maps(inst); return l.find((m) => mapId(m) === inst.map) || l[0]; };
const saveFiles = (inst, m) => (fs.existsSync(data(inst)) ? fs.readdirSync(data(inst)).filter((f) => (m.url ? m.file && f.startsWith(m.file) : f.toLowerCase().startsWith(`proceduralmap.${m.size}.${m.seed}.`))) : []);
function newMap(o) {
  const url = String(o.url || '').trim(); if (url && !/^https?:\/\/\S+\.map(\?\S*)?$/i.test(url)) throw new Error('Custom map link: it must be a direct link that ends in .map');
  const seed = String(o.seed || '').trim(); if (seed && !(/^\d+$/.test(seed) && Number(seed) <= 2147483647)) throw new Error('Seed: type a number up to 2147483647, or leave it empty.');
  const size = Number(o.size) || 3500; if (size < 1000 || size > 6000) throw new Error('Map size: pick 1000 to 6000.');
  return { seed: seed ? Number(seed) : randSeed(), size, ...(url ? { url, file: path.basename(new URL(url).pathname).replace(/\.map$/i, '') } : {}) };
}
const SIZES = { options: ['3500', '1500', '2500', '3000', '4000', '4500', '5000', '6000'], optionLabels: ['3500 (normal)', '1500 (tiny, fast)', '2500 (small)', '3000', '4000 (big)', '4500', '5000', '6000 (huge, needs lots of RAM)'] };

// ---- settings, written to server.cfg between two marker lines. Lines outside them are the user's own.
const S = (key, label, type, def, x = {}) => ({ key, label, type, def, ...x });
const SETTINGS = [
  S('server.hostname', 'Server name', 'text', (i) => i.name, { quick: true }),
  S('server.description', 'Description', 'text', '', { help: 'Shown in the server browser. Use \\n for a new line.' }),
  S('server.url', 'Website', 'text', ''), S('server.headerimage', 'Banner image link', 'text', '', { help: 'A 1024 x 512 picture.' }),
  S('server.tags', 'Server tags', 'text', '', { help: 'For the server list, for example: monthly,vanilla,EU' }),
  S('server.gamemode', 'Game mode', 'select', '', { options: ['', 'softcore', 'hardcore', 'primitive'], optionLabels: ['Normal', 'Softcore', 'Hardcore', 'Primitive'], quick: true }),
  S('server.pve', "Players can't hurt each other (PvE)", 'bool', false, { quick: true, help: 'Attackers take the damage themselves.' }),
  S('relationshipmanager.maxteamsize', 'Biggest team size', 'num', 8, { min: 0, max: 128, ok: [2, 16], quick: true, help: '0 turns teams off.' }),
  S('env.daylength', 'Minutes per in-game day', 'num', 80, { min: 1, max: 100000, ok: [30, 120], quick: true, help: 'Normal is 80.' }),
  S('craft.instant', 'Instant crafting', 'bool', false, { quick: true }),
  S('decay.scale', 'Base decay speed', 'num', 1, { min: 0, max: 100, ok: [0, 1], quick: true, help: '0 means bases never decay.' }),
  S('server.radiation', 'Radiation', 'bool', true), S('server.stability', 'Building stability', 'bool', true, { help: 'Off lets players build floating bases.' }),
  S('server.events', 'World events (helicopter, airdrops, cargo ship)', 'bool', true),
  S('heli.lifetimeminutes', 'Minutes the attack helicopter stays', 'num', 30, { min: 0, max: 1000 }), S('heli.bulletdamagescale', 'Attack helicopter damage', 'num', 1, { min: 0, max: 100, ok: [0.5, 2] }),
  S('bradley.enabled', 'Bradley tank', 'bool', true), S('bradley.respawndelayminutes', 'Minutes until the Bradley comes back', 'num', 60, { min: 0, max: 100000 }),
  S('server.itemdespawn', 'Seconds until dropped items vanish', 'num', 300, { min: 10, max: 100000, ok: [180, 900] }), S('server.corpsedespawn', 'Seconds until bodies vanish', 'num', 300, { min: 10, max: 100000, ok: [180, 900] }),
  S('server.globalchat', 'Everyone sees all chat', 'bool', true), S('server.idlekick', 'Kick after this many idle minutes', 'num', 30, { min: 0, max: 100000 }),
  S('server.idlekickmode', 'Who gets kicked for being idle', 'select', '1', { options: ['0', '1', '2'], optionLabels: ['Nobody', 'Players', 'Players and admins'] }),
  S('server.saveinterval', 'Seconds between saves', 'num', 600, { min: 30, max: 100000, ok: [300, 900] }),
  S('server.autouploadmap', "Share the map through Rust's own service", 'bool', true, { help: 'The game does this by default so players download the map faster.' }),
];
const M1 = '// >>> BSSU settings (changed in BSSU)', M2 = '// <<< BSSU settings';
const val = (inst, f) => ((inst.cvars || {})[f.key] !== undefined ? inst.cvars[f.key] : typeof f.def === 'function' ? f.def(inst) : f.def);
function writeCfg(inst) {
  const f = data(inst, 'cfg', 'server.cfg'); fs.mkdirSync(path.dirname(f), { recursive: true }); const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const i = old.indexOf(M1), j = old.indexOf(M2); const own = (i >= 0 && j > i ? old.slice(0, i) + old.slice(j + M2.length) : old).trim();
  const L = SETTINGS.map((x) => `${x.key} "${x.type === 'bool' ? val(inst, x) === true : clean(val(inst, x))}"`);
  fs.writeFileSync(f, [M1, ...L, M2, own].join('\r\n').trim() + '\r\n');
}

// ---- plugins from uMod
const umod = new Map();
const TAGS = ['admin', 'building', 'chat', 'economy', 'fun', 'gathering', 'inventory', 'kits', 'loot', 'npc', 'pve', 'pvp', 'teleport', 'vehicle'];
async function umodSearch(q, o) {
  const [sort, dir] = { title: ['title', 'asc'], newest: ['published_at', 'desc'], updated: ['latest_release_at', 'desc'] }[o.sort] || ['downloads', 'desc'];
  const p = new URLSearchParams({ query: q || '', page: o.page || 1, sort, sortdir: dir, 'categories[]': 'rust' }); if (TAGS.includes((o.filter || {}).tag)) p.append('tags[]', o.filter.tag);
  const url = `https://umod.org/plugins/search.json?${p}`; const had = umod.get(url); if (had && Date.now() - had.at < 300e3) return had.r;
  const j = await U.fetchJSON(url).catch((e) => { throw new Error(/429/.test(e.message) ? 'uMod allows only a few searches a minute. Wait a minute and try again.' : e.message); });
  const r = { items: j.data.map((x) => ({ id: `umod-${x.name}`.toLowerCase(), name: x.title, author: x.author, description: x.description, icon: x.icon_url, downloads: x.downloads, url: x.url, plugin: x.name })), page: j.current_page, pages: j.last_page, total: j.total };
  if (umod.size > 100) umod.clear(); umod.set(url, { at: Date.now(), r }); return r;
}
const needPlugins = (inst) => { if (inst.flavor === 'vanilla') throw new Error('Plugins need an Oxide or Carbon server.'); };
async function installPlugin(inst, name, ctx, meta = {}, seen = new Set()) {
  needPlugins(inst); if (!/^\w+$/.test(name)) throw new Error('Unknown plugin.'); if (seen.has(name)) return null; seen.add(name);
  const tmp = U.tmpPath('plugin.cs');
  try { ctx.log(`Downloading ${meta.name || name}...`); await U.download(`https://umod.org/plugins/${name}.cs`, tmp); return await addCs(inst, tmp, ctx, { id: `umod-${name}`.toLowerCase(), name, source: 'umod', url: `https://umod.org/plugins/${name}`, ...meta }, seen); } finally { fs.rmSync(tmp, { force: true }); }
}
async function addCs(inst, file, ctx, meta, seen = new Set()) {
  const src = fs.readFileSync(file, 'utf8'); const cls = (src.match(/class\s+(\w+)\s*:\s*\w*Plugin\b/) || [])[1]; if (!cls) throw new Error("That isn't a Rust plugin.");
  const info = src.match(/\[Info\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"/) || [];
  // Plugins name the ones they can't run without on a "Requires" line.
  for (const r of [...src.matchAll(/^\s*\/\/\s*Requires:\s*(.+)$/gm)].flatMap((m) => m[1].split(',')).map((x) => x.trim()).filter((x) => /^\w+$/.test(x))) {
    if (C.list(inst).some((c) => c.plugin === r)) continue;
    try { ctx.log(`It needs ${r}. Getting that too...`); await installPlugin(inst, r, ctx, {}, seen); } catch (e) { ctx.log(`Couldn't get ${r}: ${e.message}`, 'err'); }
  }
  const rel = path.join(plugDir(inst), `${cls}.cs`); fs.mkdirSync(path.join(inst.dir, plugDir(inst)), { recursive: true });
  const old = C.list(inst).find((c) => c.plugin === cls && c.id !== meta.id); if (old) C.remove(inst, old.id);
  fs.copyFileSync(file, path.join(inst.dir, rel));
  const it = C.add(inst, { kind: 'plugin', tags: ['plugin'], ...meta, description: meta.description || (src.match(/\[Description\(\s*"([^"]*)"/) || [])[1] || '', name: meta.name && meta.name !== cls ? meta.name : info[1] || cls, version: info[3], files: [rel], plugin: cls });
  ctx.log(`Installed ${it.name}. ${ctx.running ? 'The server loads it by itself.' : 'Start the server once and its settings appear under Configure.'}`); return it;
}

// ---- ban list: server/<identity>/cfg/bans.cfg ("banid <id> "name" "reason" -1" per line). While the server runs, its own commands change it.
const A = require('../lib/access');
const banFile = (inst) => data(inst, 'cfg', 'bans.cfg');
const fileBans = (inst) => { try { return [...fs.readFileSync(banFile(inst), 'utf8').matchAll(/^banid\s+(\d{17})\s*(?:"([^"]*)")?\s*(?:"([^"]*)")?/gm)].map((m) => ({ id: m[1], name: m[2] || '', reason: m[3] || '' })); } catch { return []; } };
async function waitFile(inst, test) { for (let i = 0; i < 20; i++) { if (test(fileBans(inst))) return; await U.sleep(200); } }
// ---- whitelist: Rust has none, so with Oxide or Carbon BSSU adds the Whitelist plugin from uMod. Players on the list get its permission;
// permissions can only be given while the server runs, so BSSU gives them (and takes back removed ones) every time it starts.
const WL = 'Whitelist', WL_PERM = 'whitelist.allow';
const wlItem = (inst) => C.list(inst).find((c) => c.plugin === WL);
const grant = (inst, yes, id) => `${inst.flavor === 'carbon' ? 'c' : 'oxide'}.${yes ? 'grant' : 'revoke'} user ${id} ${WL_PERM}`;
// A plugin added a moment ago is still compiling for a few seconds: until it's loaded, its permission 'doesn't exist'. Try again until it does.
async function grantNow(inst, yes, id) { for (let n = 0; n < 40; n++) { const r = await rcon(inst, grant(inst, yes, id)).catch(() => ''); if (!/doesn't exist/i.test(r || '')) return true; await U.sleep(1000); } return false; }
async function syncWhitelist(inst, ctx) {
  if (!wlItem(inst) || !wlItem(inst).enabled) return;
  for (const id of inst.wlRevoke || []) await grantNow(inst, false, id);
  for (const id of Object.keys(inst.whitelist || {})) if (!await grantNow(inst, true, id)) return ctx.log("The Whitelist plugin didn't load, so BSSU couldn't hand it the list. Check the Console for errors.", 'err');
  inst.wlRevoke = [];
}
const rustAccess = {
  whitelistWhy: (inst) => (inst.flavor === 'vanilla' ? "Rust has no whitelist of its own. Make a Plugins (Oxide or Carbon) server: BSSU adds the Whitelist plugin for you. Until then, set a join password in Settings." : ''),
  whitelist: {
    supported: (inst) => inst.flavor !== 'vanilla',
    hint: 'Steam ID or steamcommunity.com/profiles/ link',
    note: 'Turning this on adds the Whitelist plugin from uMod. Only players on the list can join. Admins can always join.',
    on: (inst) => !!(wlItem(inst) && wlItem(inst).enabled),
    async setOn(inst, on, ctx) {
      const it = wlItem(inst);
      if (on && !it) await installPlugin(inst, WL, ctx, { name: 'Whitelist' }); else if (it && it.enabled !== on) C.setEnabled(inst, it.id, on);
      if (on && ctx.running) await syncWhitelist(inst, ctx);
    },
    list: (inst) => Object.entries(inst.whitelist || {}).map(([id, v]) => ({ id, name: v.name || id, detail: v.name ? id : '', url: `https://steamcommunity.com/profiles/${id}` })),
    async add(inst, who, ctx, b = {}) {
      const id = A.needSteam(who); inst.whitelist = { ...(inst.whitelist || {}), [id]: { name: b.name ? String(b.name).slice(0, 60) : '' } }; inst.wlRevoke = (inst.wlRevoke || []).filter((x) => x !== id);
      if (ctx.running && rustAccess.whitelist.on(inst)) await grantNow(inst, true, id); return { name: inst.whitelist[id].name || id };
    },
    async remove(inst, id, ctx) {
      if (inst.whitelist) delete inst.whitelist[id];
      if (ctx.running && rustAccess.whitelist.on(inst)) await grantNow(inst, false, id); else inst.wlRevoke = [...new Set([...(inst.wlRevoke || []), id])];
    },
  },
  bans: {
    hint: 'Steam ID or steamcommunity.com/profiles/ link',
    note: 'Ban players from the Players list, or paste their Steam ID here.',
    list: (inst) => fileBans(inst).map((b) => ({ id: b.id, name: b.name || b.id, detail: [b.name ? b.id : '', b.reason].filter(Boolean).join(' · '), url: `https://steamcommunity.com/profiles/${b.id}` })),
    async add(inst, who, ctx, b = {}) {
      const id = A.needSteam(who); const name = clean(b.name || '').replace(/"/g, '');
      if (ctx.running) { await rcon(inst, `banid ${id} "${name}" "Banned"`); await rcon(inst, `kick ${id} "Banned"`).catch(() => {}); await rcon(inst, 'server.writecfg'); await waitFile(inst, (l) => l.some((x) => x.id === id)); return { name: name || id }; }
      if (!fileBans(inst).some((x) => x.id === id)) { fs.mkdirSync(data(inst, 'cfg'), { recursive: true }); fs.appendFileSync(banFile(inst), `banid ${id} "${name}" "Banned" -1\r\n`); }
      return { name: name || id };
    },
    async remove(inst, id, ctx) {
      if (!/^\d{17}$/.test(id)) throw new Error('Unknown player.');
      if (ctx.running) { await rcon(inst, `unban ${id}`); await rcon(inst, 'server.writecfg'); return waitFile(inst, (l) => !l.some((x) => x.id === id)); }
      const keep = fs.readFileSync(banFile(inst), 'utf8').split(/\r?\n/).filter((l) => !new RegExp(`^banid\\s+${id}\\b`).test(l)); fs.writeFileSync(banFile(inst), keep.join('\r\n'));
    },
  },
};

const mod = {
  id: 'rust', name: 'Rust', letter: 'R', color: '#cd412b', steamIcon: 252490,
  description: 'Rust dedicated server: Vanilla, or with one-click plugins through Oxide or Carbon.',
  howto: 'In Rust: press F1, type client.connect and the address, then Enter.', connect: true, sizeNote: 'about 6 GB', liveContent: true,
  defaultPort: 28015, protocol: 'UDP', maxPlayersLimit: 500, portSpan: 3, extraPorts: [{ offset: 1, protocol: 'UDP' }], ownsExe: true,
  flavors: [
    { id: 'oxide', name: 'Plugins (Oxide)', description: 'Over 1,400 plugins from uMod, installed in one click. Players install nothing.', content: 'plugins' },
    { id: 'carbon', name: 'Plugins (Carbon)', description: 'A newer plugin loader. Runs the same uMod plugins.', content: 'plugins' },
    { id: 'vanilla', name: 'Vanilla', description: 'Official server, no plugins.', content: null },
  ],
  versions: async () => [{ id: 'latest', label: 'Newest from Steam' }],
  defaults: () => ({ maxPlayers: 50, updateOnStart: true, keepBackups: 5 }),
  memBudget: (inst) => (6 + (current(inst).size || 3500) / 1000) * 1024 ** 3,
  createFields: [{ key: 'size', label: 'Map size', type: 'select', ...SIZES }, { key: 'seed', label: 'Map seed (empty = random)', type: 'text' }],
  applyCreate(inst, o) { const m = newMap(o); inst.maps = [m]; inst.map = mapId(m); },
  async install(inst, ctx) { await U.steamApp(APP, inst.dir, ctx.log); inst.frameBuild = null; await framework(inst, ctx); maps(inst); writeCfg(inst); ctx.log('Installed Rust. The first start builds the map and can take a few minutes.'); },
  update: (inst, ctx) => U.steamApp(APP, inst.dir, ctx.log, { validate: false }),
  installed: (inst) => fs.existsSync(path.join(inst.dir, 'RustDedicated.exe')) && fs.existsSync(path.join(inst.dir, 'RustDedicated_Data')),
  async launch(inst, ctx) {
    await framework(inst, ctx); writeCfg(inst); const m = current(inst); const pw = secret(inst);
    if (inst.wipeBlueprints) { if (fs.existsSync(data(inst))) for (const f of fs.readdirSync(data(inst))) if (/^player\.blueprints\./i.test(f)) fs.rmSync(data(inst, f), { force: true }); delete inst.wipeBlueprints; ctx.log('Learned blueprints were reset.'); }
    const args = ['-batchmode', '-nographics', '-logfile', '-', '+server.ip', bind(), '+server.port', String(inst.port), '+server.queryport', String(inst.port + 1), '+rcon.ip', '127.0.0.1', '+rcon.port', String(inst.port + 2), '+rcon.web', '1', '+rcon.password', pw, '+app.port', '1-',
      '+server.identity', ID, '+server.maxplayers', String(inst.maxPlayers), '+server.hostname', clean(val(inst, SETTINGS[0])), ...(m.url ? ['+server.levelurl', m.url] : ['+server.level', 'Procedural Map', '+server.seed', String(m.seed), '+server.worldsize', String(m.size)]), ...String(inst.launchArgs || '').split(/\s+/).filter(Boolean)];
    const seen = (printed[inst.id] = []);
    return { cmd: path.join(inst.dir, 'RustDedicated.exe'), args, cwd: inst.dir, hide: [pw], clean: (l) => { l = l.replace(/\uFEFF/g, ''); seen.push(l.trim()); if (seen.length > 200) seen.shift(); return l; },
      // Every line is printed twice, the second time in colour.
      skip: (l) => !l.trim() || l.includes('\x1b') || /^\s*"memorysetup-|^\[UnityMemory\]|^Shader |shader is not supported|^The referenced script|breakpad|SetMinidumpSteamID/i.test(l) };
  },
  ready: /^Server startup complete/,
  async stop(inst) { await rcon(inst, 'server.save', { timeout: 20000 }).catch(() => {}); await rcon(inst, 'quit', { timeout: 1500 }); },
  async command(inst, cmd, ctx) {
    const seen = printed[inst.id] || []; const at = seen.length >= 200 ? 100 : seen.length; const out = await rcon(inst, cmd); if (!out) return;
    await U.sleep(150); const now = seen.slice(at); // some answers are also printed in the console by the server itself
    if (!out.split(/\r?\n/).every((l) => !l.trim() || now.includes(l.trim()))) ctx.log(out, 'resp');
  },
  quickCommands: [{ label: 'Status', cmd: 'status' }, { label: 'Save', cmd: 'server.save' }, { label: 'Airdrop', cmd: 'supply.call' }, { label: 'Helicopter', cmd: 'heli.call' }, { label: 'Make it day', cmd: 'env.time 9' }],
  broadcast: (msg) => `say ${clean(msg)}`,
  playerActions: [{ label: 'Make admin', cmd: 'ownerid {id}' }, { label: 'Remove admin', cmd: 'removeowner {id}' }],
  help: ['status', 'say <message>', 'kick <name or id> "reason"', 'banid <id>', 'unban <id>', 'ownerid <id> (make admin)', 'env.time 9', 'supply.call (airdrop)', 'heli.call', 'inventory.giveto <name> rifle.ak 1', 'server.save', 'server.writecfg', 'find <word> (search all commands)', 'oxide.plugins / c.plugins', 'oxide.grant group default <permission>', 'oxide.reload <plugin>'],
  async stats(inst, ctx) { const c = ctx.cache; if (!c.info || Date.now() - c.at > 10000) { c.at = Date.now(); c.info = JSON.parse(await rcon(inst, 'serverinfo', { need: true })); } return { players: c.info.Players, maxPlayers: inst.maxPlayers, version: c.info.Protocol || c.info.Version, fps: c.info.Framerate }; },
  async players(inst) { const l = JSON.parse(await rcon(inst, 'playerlist', { need: true }) || '[]'); return l.map((p) => ({ id: p.SteamID, name: p.DisplayName, detail: `Ping ${p.Ping}` })); },
  async kick(inst, id, ctx) { if (!/^\d{17}$/.test(id)) throw new Error('Unknown player.'); await mod.command(inst, `kick ${id} "Kicked"`, ctx); },
  async ban(inst, id, ctx, name) { if (!/^\d{17}$/.test(id)) throw new Error('Unknown player.'); await rustAccess.bans.add(inst, id, ctx, { name }); },
  access: rustAccess,
  onReady: (inst, ctx) => syncWhitelist(inst, ctx),

  onOptionsChanged() {},
  settings: {
    get: (inst) => (mod.installed(inst) ? SETTINGS.map((f, i) => ({ ...f, def: undefined, quick: !!f.quick, order: i, value: f.type === 'bool' ? val(inst, f) === true : f.type === 'num' ? Number(val(inst, f)) : String(val(inst, f)) })) : null),
    set(inst, values) {
      const next = { ...(inst.cvars || {}) };
      for (const [k, v] of Object.entries(values)) {
        const f = SETTINGS.find((x) => x.key === k); if (!f) continue; if (v === '' && f.type === 'num') { delete next[k]; continue; }
        if (f.type === 'num') { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${f.label}: type a number.`); if (n > f.max) throw new Error(`${f.label}: the highest it can go is ${f.max}.`); if (n < f.min) throw new Error(`${f.label}: the lowest it can go is ${f.min}.`); next[k] = n; }
        else if (f.type === 'select') { if (!f.options.includes(String(v))) throw new Error(`${f.label}: pick one from the list.`); next[k] = String(v); } else next[k] = f.type === 'bool' ? !!v : clean(v);
      }
      inst.cvars = next; writeCfg(inst);
    },
  },

  worldsUi: { tab: 'Maps', one: 'map', add: '+ New map (wipe)', title: 'New map', note: 'The server plays the <b>active</b> map. Every map keeps its own bases and loot, so you can switch back. A new map is a fresh wipe.', hint: 'The map is built the next time the server starts. Your current map is kept until you delete it.', empty: 'No maps yet.', ok: 'Create map' },
  worlds: {
    createFields: [{ key: 'size', label: 'Map size', type: 'select', ...SIZES }, { key: 'seed', label: 'Seed (empty = random)', type: 'text' }, { key: 'url', label: 'Custom map link (optional, ends in .map)', type: 'text' }, { key: 'bp', label: 'Learned blueprints', type: 'select', options: ['keep', 'reset'], optionLabels: ['Keep them', 'Reset them too'] }],
    list: (inst) => maps(inst).map((m) => { const f = saveFiles(inst, m).map((x) => { try { return fs.statSync(data(inst, x)); } catch { return null; } }).filter(Boolean); return { id: mapId(m), name: m.url ? `Custom map ${m.file}` : `Size ${m.size}, seed ${m.seed}`, active: mapId(m) === inst.map, pending: !f.length, size: f.reduce((a, x) => a + x.size, 0), modified: Math.max(0, ...f.map((x) => x.mtimeMs)) }; }),
    create(inst, o) { const m = newMap(o); if (maps(inst).some((x) => mapId(x) === mapId(m))) throw new Error('That map is already in the list.'); inst.maps.push(m); inst.map = mapId(m); if (o.bp === 'reset') inst.wipeBlueprints = true; return { id: mapId(m), note: 'It is built the next time the server starts.' }; },
    activate(inst, id) { if (!maps(inst).some((m) => mapId(m) === id)) throw new Error('Map not found.'); inst.map = id; },
    remove(inst, id) { if (id === inst.map) throw new Error('Switch to another map before deleting this one.'); const m = maps(inst).find((x) => mapId(x) === id); if (!m) return; for (const f of saveFiles(inst, m)) fs.rmSync(data(inst, f), { force: true }); inst.maps = inst.maps.filter((x) => x !== m); },
    // Only used to keep a copy before deleting: the save file holds every base and item.
    dir: (inst, id) => { const m = maps(inst).find((x) => mapId(x) === id); const f = m && saveFiles(inst, m).find((x) => /\.sav$/i.test(x)); return f ? data(inst, f) : data(inst, '__none__'); },
  },
  backupDir: (inst) => data(inst),

  content: {
    label: 'Plugins', accept: '.cs,.zip',
    sources: (inst) => (inst.flavor === 'vanilla' ? [] : [{ id: 'umod', name: 'uMod', description: 'Free Rust plugins. They work right away, even while the server runs.', sorts: [{ id: 'downloads', name: 'Most downloads' }, { id: 'updated', name: 'Recently updated' }, { id: 'newest', name: 'Newest' }, { id: 'title', name: 'Name' }], filters: [{ id: 'tag', name: 'Type', options: TAGS.map((t) => ({ id: t, name: ['npc', 'pve', 'pvp'].includes(t) ? t.toUpperCase() : t[0].toUpperCase() + t.slice(1) })) }] }]),
    banner: (inst) => (inst.flavor === 'vanilla' ? 'This is a Vanilla server, which has no plugins. Make an Oxide or Carbon server to use them.' : null),
    search: (inst, source, q, hub, o = {}) => umodSearch(q, o),
    install(inst, source, item, ctx) { return installPlugin(inst, item.plugin, ctx, { name: item.name, description: item.description, icon: item.icon, url: item.url }); },
    async installFile(inst, file, filename, meta, ctx) {
      needPlugins(inst); const idOf = (n) => 'file-' + U.safeName(n.replace(/\.cs$/i, '')).toLowerCase();
      if (/\.cs$/i.test(filename)) return addCs(inst, file, ctx, { id: idOf(filename), source: meta.source || 'file', url: meta.url || '' });
      const stage = U.tmpPath('plugins'); let last = null;
      try { await U.extract(file, stage); for (const f of U.walk(stage).filter((x) => /\.cs$/i.test(x))) last = await addCs(inst, path.join(stage, f), ctx, { id: idOf(path.basename(f)), source: meta.source || 'file' }); } finally { fs.rmSync(stage, { recursive: true, force: true }); }
      if (!last) throw new Error('Rust plugins are .cs files (or a .zip with them in it).'); return last;
    },
    untracked: (inst) => (inst.flavor === 'vanilla' ? [] : C.untracked(inst, [plugDir(inst)], (n) => /\.cs$/i.test(n))),
    configFiles(inst, it) {
      const out = []; const add = (f) => { if (fs.existsSync(path.join(inst.dir, f)) && !out.includes(f)) out.push(f); };
      add(path.join(confDir(inst), `${it.plugin}.json`)); add(path.join(base(inst), 'lang', 'en', `${it.plugin}.json`));
      for (const d of [confDir(inst), path.join(base(inst), 'data')]) { const p = path.join(inst.dir, d); if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) if (/\.json$/i.test(f) && f.toLowerCase().startsWith(String(it.plugin).toLowerCase())) add(path.join(d, f)); }
      return out;
    },
    // A saved config is used straight away by reloading just that plugin.
    async onConfigSaved(inst, it) { if (!it.plugin) return false; await rcon(inst, `${inst.flavor === 'carbon' ? 'c' : 'oxide'}.reload ${it.plugin}`, { timeout: 2000 }); return true; },
  },
};
module.exports = mod;
