// Terraria server module: Vanilla, tModLoader (mods from Steam Workshop), TShock (plugins).
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('../lib/util');
const C = require('../lib/content');
const W = require('../lib/workshop');

const TML_APP = 1281930;
const cfgFile = (inst) => path.join(inst.dir, 'serverconfig.txt');
const worldsDir = (inst) => path.join(inst.dir, 'worlds');
const modsDir = (inst) => path.join(inst.dir, 'Mods');

async function latestRelease(repo) { return U.fetchJSON(`https://api.github.com/repos/${repo}/releases/latest`); }

async function versions(flavor) {
  if (flavor === 'vanilla') {
    const names = await U.fetchJSON('https://terraria.org/api/get/dedicated-servers-names');
    return [...new Set(names)].map((n) => { const v = n.match(/(\d+)/)[1]; return { id: n, label: `Terraria ${v.split('').join('.')}` }; });
  }
  if (flavor === 'tmodloader') { const r = await latestRelease('tModLoader/tModLoader'); return [{ id: r.tag_name, label: `tModLoader ${r.tag_name}` }]; }
  if (flavor === 'tshock') { const r = await latestRelease('Pryaxis/TShock'); const a = r.assets.find((x) => /win-x64/.test(x.name)); return [{ id: r.tag_name, label: a ? a.name.replace(/-win-x64-Release\.zip$/, '').replace(/-/g, ' ') : r.tag_name }]; }
  return [];
}

const DOTNET = { tmodloader: 8, tshock: 9 };
async function install(inst, ctx) {
  fs.mkdirSync(inst.dir, { recursive: true });
  const zip = U.tmpPath('terraria.zip'); const stage = U.tmpPath('terraria');
  try {
    if (inst.flavor === 'vanilla') {
      const file = inst.version && /\.zip$/.test(inst.version) ? inst.version : (await versions('vanilla'))[0].id;
      ctx.log(`Downloading ${file}...`);
      await U.download(`https://terraria.org/api/download/pc-dedicated-server/${file}`, zip);
      await U.extract(zip, stage);
      const win = U.walk(stage).find((f) => /[\\/]Windows[\\/]TerrariaServer\.exe$/i.test(f));
      if (!win) throw new Error('TerrariaServer.exe not found in the download.');
      fs.cpSync(path.join(stage, path.dirname(win)), inst.dir, { recursive: true });
      inst.launch = { exe: 'TerrariaServer.exe' };
    } else if (inst.flavor === 'tmodloader') {
      const r = await latestRelease('tModLoader/tModLoader'); const a = r.assets.find((x) => x.name === 'tModLoader.zip');
      ctx.log(`Downloading tModLoader ${r.tag_name}...`);
      await U.download(a.browser_download_url, zip); await U.extract(zip, inst.dir);
      inst.version = r.tag_name; inst.launch = { dotnet: 'tModLoader.dll' };
      fs.mkdirSync(modsDir(inst), { recursive: true });
      if (!fs.existsSync(path.join(modsDir(inst), 'enabled.json'))) fs.writeFileSync(path.join(modsDir(inst), 'enabled.json'), '[]');
    } else if (inst.flavor === 'tshock') {
      const r = await latestRelease('Pryaxis/TShock'); const a = r.assets.find((x) => /win-x64/.test(x.name));
      ctx.log(`Downloading ${a.name}...`);
      await U.download(a.browser_download_url, zip); await U.extract(zip, inst.dir);
      inst.version = r.tag_name; inst.launch = { exe: 'TShock.Server.exe' };
    }
    if (inst.flavor !== 'vanilla') await U.ensureDotnet(DOTNET[inst.flavor], (l) => ctx.log(l));
    fs.mkdirSync(worldsDir(inst), { recursive: true });
    // The vanilla download ships an example serverconfig.txt with everything commented out, so check for our keys, not the file.
    if (!cfg(inst).world) {
      U.writeKV(cfgFile(inst), { world: path.join(worldsDir(inst), 'World.wld'), autocreate: 2, worldname: 'World', difficulty: 0, maxplayers: inst.maxPlayers,
        port: inst.port, password: '', motd: `Welcome to ${inst.name}!`, worldpath: worldsDir(inst), secure: 1, upnp: 0, language: 'en-US', npcstream: 60, priority: 1 });
    }
    ctx.log(`Installed Terraria (${inst.flavor}).`);
  } finally { fs.rmSync(zip, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); }
}

const cfg = (inst) => U.readKV(cfgFile(inst));
const QUICK = ['worldname', 'maxplayers', 'password', 'motd', 'difficulty', 'autocreate', 'port', 'secure', 'npcstream'];
const SELECTS = { difficulty: ['0', '1', '2', '3'], autocreate: ['1', '2', '3'] };
const OPTION_LABELS = { difficulty: ['Classic', 'Expert', 'Master', 'Journey'], autocreate: ['Small', 'Medium', 'Large'] };
const LABELS = { worldname: 'World name (for new worlds)', maxplayers: 'Max players', password: 'Join password', motd: 'Message of the day', difficulty: 'Difficulty (new worlds)', autocreate: 'World size (new worlds)', secure: 'Anti-cheat (secure)', npcstream: 'NPC stream (reduces enemy skipping)' };

// ---- tModLoader workshop mods
function readEnabled(inst) { try { return JSON.parse(fs.readFileSync(path.join(modsDir(inst), 'enabled.json'), 'utf8')); } catch { return []; } }
function writeEnabled(inst, list) { fs.mkdirSync(modsDir(inst), { recursive: true }); fs.writeFileSync(path.join(modsDir(inst), 'enabled.json'), JSON.stringify([...new Set(list)], null, 2)); }
const workshopDetails = W.details;
async function workshopInstall(inst, id, ctx, seen = new Set()) {
  if (seen.has(id)) return null; seen.add(id);
  const [d] = await workshopDetails([id]);
  if (!d) throw new Error('Workshop item not found.');
  ctx.log(`Downloading "${d.title}" from the Steam Workshop...`);
  // The download is copied into the server's Mods folder, then Steam's own copy is deleted so it isn't stored twice.
  const { fileName, rel } = await W.withItem(TML_APP, id, ctx.log, (root, files) => {
    const tmods = files.filter((f) => /\.tmod$/i.test(f)); if (!tmods.length) throw new Error('Download finished but no .tmod file was found.');
    // Workshop items keep one folder per tModLoader version; take the newest.
    tmods.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); const pick = tmods[tmods.length - 1]; const name = path.basename(pick); const to = path.join('Mods', name);
    if (C.find(inst, `workshop-${id}`)) C.remove(inst, `workshop-${id}`);
    fs.mkdirSync(modsDir(inst), { recursive: true }); fs.copyFileSync(path.join(root, pick), path.join(inst.dir, to)); return { fileName: name, rel: to };
  });
  writeEnabled(inst, [...readEnabled(inst), fileName.replace(/\.tmod$/i, '')]);
  const item = C.add(inst, { id: `workshop-${id}`, name: d.title, source: 'workshop', icon: d.preview_url, url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`, description: (d.description || '').replace(/\[[^\]]+\]/g, '').slice(0, 300), kind: 'mod', files: [rel], tags: ['workshop'], modName: fileName.replace(/\.tmod$/i, '') });
  ctx.log(`Installed "${d.title}".`);
  // Required items listed as Workshop children (dependencies).
  try {
    const kids = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetCollectionDetails/v1/', { method: 'POST', body: new URLSearchParams({ collectioncount: 1, 'publishedfileids[0]': id }) }).then((r) => r.json());
    for (const c of ((kids.response.collectiondetails || [])[0] || {}).children || []) {
      if (!C.find(inst, `workshop-${c.publishedfileid}`)) { try { await workshopInstall(inst, c.publishedfileid, ctx, seen); } catch (e) { ctx.log(`Dependency skipped: ${e.message}`, 'err'); } }
    }
  } catch {}
  return item;
}


// ---------------------------------------------------------------- whitelist and bans
// Terraria keeps bans in banlist.txt ("//name" then the IP). It bans by IP, so only players who are online can be banned; the file is read
// every time someone joins, so removing one works right away. TShock keeps bans in tshock/tshock.sqlite (BSSU only reads it, changes go
// through TShock's own commands) and has a whitelist of IP addresses (tshock/whitelist.txt).
const A = require('../lib/access');
const tsh = (inst, ...p) => path.join(inst.dir, 'tshock', ...p);
const banTxt = (inst) => path.join(inst.dir, 'banlist.txt');
function vanillaBans(inst) {
  let l; try { l = fs.readFileSync(banTxt(inst), 'utf8').split(/\r?\n/); } catch { return []; }
  const out = []; for (let i = 0; i < l.length; i++) { const m = l[i].match(/^\/\/(.*)$/); if (m && l[i + 1] && !l[i + 1].startsWith('//')) { out.push({ id: l[i + 1].trim(), name: m[1].trim() || l[i + 1].trim(), detail: l[i + 1].trim() }); i++; } }
  return out;
}
const tsConfig = (inst) => { try { return JSON.parse(fs.readFileSync(tsh(inst, 'config.json'), 'utf8')); } catch { return null; } };
const wlLines = (inst) => { try { return fs.readFileSync(tsh(inst, 'whitelist.txt'), 'utf8').split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#')); } catch { return []; } };
const saveWl = (inst, l) => { fs.mkdirSync(tsh(inst), { recursive: true }); fs.writeFileSync(tsh(inst, 'whitelist.txt'), l.join('\r\n') + (l.length ? '\r\n' : '')); };
const isIp = (t) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(t) && t.split('.').every((n) => Number(n) < 256);
const qName = (n) => String(n).replace(/"/g, '').trim();
const MAXTICKS = 3155378975999999999n;
function tsBans(inst) {
  const now = BigInt(Date.now()) * 10000n + 621355968000000000n; // .NET ticks
  return A.readDb(tsh(inst, 'tshock.sqlite'), 'SELECT TicketNumber, Identifier, Reason, Expiration FROM PlayerBans').filter((r) => { try { return BigInt(r.Expiration) > now; } catch { return true; } })
    .map((r) => { const [kind, ...rest] = String(r.Identifier).split(':'); const who = rest.join(':'); return { id: String(r.TicketNumber), name: who || r.Identifier, detail: [{ acc: 'account', name: 'character name', ip: 'IP address', uuid: 'device' }[kind] || kind, r.Reason && r.Reason !== 'Banned.' ? r.Reason : '', (() => { try { return BigInt(r.Expiration) >= MAXTICKS - 10n ** 12n ? '' : 'temporary'; } catch { return ''; } })()].filter(Boolean).join(' · ') }; });
}
const terrAccess = {
  whitelistWhy: (inst) => (inst.flavor === 'tshock' ? '' : `Terraria${inst.flavor === 'tmodloader' ? ' with mods' : ''} has no whitelist. Set a join password in Settings, or make a TShock server, which has one.`),
  whitelist: {
    supported: (inst) => inst.flavor === 'tshock',
    hint: 'IP address, like 203.0.113.7',
    note: "TShock's whitelist goes by IP address: each player can see theirs at whatismyip.com. Players on this PC use 127.0.0.1.",
    on: (inst) => !!((tsConfig(inst) || {}).Settings || {}).EnableWhitelist,
    async setOn(inst, on, ctx) {
      const c = tsConfig(inst); if (!c) throw new Error('Start the server once first, so TShock makes its settings.');
      c.Settings = { ...(c.Settings || {}), EnableWhitelist: on }; fs.writeFileSync(tsh(inst, 'config.json'), JSON.stringify(c, null, 2));
      if (on && !wlLines(inst).includes('127.0.0.1')) saveWl(inst, ['127.0.0.1', ...wlLines(inst)]);
      if (ctx.running) ctx.send('reload');
    },
    list: (inst) => wlLines(inst).map((ip) => ({ id: ip, name: ip, detail: ip === '127.0.0.1' ? 'this PC' : '' })),
    async add(inst, who, ctx) { const ip = who.trim(); if (!isIp(ip)) throw new Error("TShock's whitelist needs an IP address, like 203.0.113.7."); if (!wlLines(inst).includes(ip)) saveWl(inst, [...wlLines(inst), ip]); if (ctx.running) ctx.send('reload'); return { name: ip }; },
    async remove(inst, id, ctx) { saveWl(inst, wlLines(inst).filter((x) => x !== id)); if (ctx.running) ctx.send('reload'); },
  },
  bans: {
    hint: (inst) => (inst.flavor === 'tshock' ? 'Player name' : ''),
    note: (inst) => (inst.flavor === 'tshock' ? 'Ban players from the Players list, or type a name. A name typed here bans that character name.' : 'Terraria bans by IP address, so ban players from the Players list while they are on. Removing a ban works right away.'),
    list(inst) {
      if (inst.flavor !== 'tshock') return vanillaBans(inst);
      const q = A.queued(inst, 'bans'); const gone = new Set(q.filter((x) => x.remove).map((x) => x.key));
      return [...tsBans(inst).filter((b) => !gone.has(b.id)), ...q.filter((x) => !x.remove).map((x) => ({ id: 'q:' + x.key, name: x.key, detail: 'banned when the server starts' }))];
    },
    async add(inst, who, ctx) {
      if (inst.flavor !== 'tshock') { if (!ctx.running) throw new Error('Terraria bans by IP address: start the server and ban the player from the Players list while they are on.'); ctx.send(`ban ${who}`); await U.sleep(600); if (!vanillaBans(inst).some((b) => b.name === who)) throw new Error(`${who} isn't on the server right now. Terraria can only ban players who are on.`); return { name: who }; }
      const n = qName(who); if (!n) throw new Error('Type a player name.');
      if (ctx.running) { ctx.send(`ban add "name:${n}" "Banned" -e`); await U.sleep(800); } else A.queue(inst, { list: 'bans', key: n, cmd: `ban add "name:${n}" "Banned" -e` });
      return { name: n };
    },
    async remove(inst, id, ctx) {
      if (inst.flavor !== 'tshock') { const l = fs.readFileSync(banTxt(inst), 'utf8').split(/\r?\n/); const out = []; for (let i = 0; i < l.length; i++) { if (l[i].startsWith('//') && (l[i + 1] || '').trim() === id) { i++; continue; } out.push(l[i]); } fs.writeFileSync(banTxt(inst), out.join('\r\n')); return; }
      if (id.startsWith('q:')) { inst.accessQueue = (inst.accessQueue || []).filter((x) => !(x.list === 'bans' && x.key === id.slice(2))); return; }
      if (!/^\d+$/.test(id)) throw new Error('Unknown ban.');
      if (ctx.running) { ctx.send(`ban del ${id}`); await U.sleep(800); } else A.queue(inst, { list: 'bans', key: id, remove: true, cmd: `ban del ${id}` });
    },
  },
};
module.exports = {
  id: 'terraria',
  name: 'Terraria',
  description: 'Terraria dedicated server: Vanilla, tModLoader (mods) or TShock (plugins & admin tools).',
  defaultPort: 7777, protocol: 'TCP', maxPlayersLimit: 255,
  flavors: [
    { id: 'vanilla', name: 'Vanilla', description: 'Official Terraria dedicated server.', content: null },
    { id: 'tmodloader', name: 'tModLoader', description: 'Modded Terraria. Mods from the Steam Workshop. Players need tModLoader too.', content: 'mods' },
    { id: 'tshock', name: 'TShock', description: 'Vanilla-compatible server with admin tools, permissions and plugins.', content: 'plugins' },
  ],
  versions,
  defaults: () => ({ maxPlayers: 8 }),
  install,
  installed: (inst) => !!inst.launch && fs.existsSync(path.join(inst.dir, inst.launch.exe || inst.launch.dotnet)),
  async launch(inst) {
    const c = cfg(inst);
    const fix = { port: inst.port, maxplayers: inst.maxPlayers, worldpath: worldsDir(inst) };
    // Without a world + autocreate the server stops at an interactive menu, so always make sure both are set.
    if (!c.world) Object.assign(fix, { world: path.join(worldsDir(inst), 'World.wld'), worldname: c.worldname || 'World' });
    if (!c.autocreate) fix.autocreate = 2;
    U.writeKV(cfgFile(inst), fix);
    const args = ['-config', cfgFile(inst)];
    const dn = inst.flavor !== 'vanilla' ? await U.ensureDotnet(DOTNET[inst.flavor]) : null;
    const env = dn ? { ...process.env, DOTNET_ROOT: dn.root } : undefined;
    if (inst.flavor === 'tmodloader') {
      return { cmd: dn.exe, args: [inst.launch.dotnet, '-server', '-nosteam', '-modpath', modsDir(inst), '-tmlsavedirectory', path.join(inst.dir, 'tModLoaderData'), ...args], cwd: inst.dir, env };
    }
    if (inst.flavor === 'tshock') args.push('-configpath', path.join(inst.dir, 'tshock'), '-logpath', path.join(inst.dir, 'tshock', 'logs'));
    return { cmd: path.join(inst.dir, inst.launch.exe), args, cwd: inst.dir, env };
  },
  ready: /Server started|Listening on port/i,
  // On Windows every Terraria server (vanilla, tModLoader, TShock) reads its console as UTF-16. Sent as UTF-8, commands are
  // silently ignored, including 'exit', so the world isn't saved on stop.
  stdinEncoding: 'utf16le',
  async stop(inst, ctx) { ctx.send(inst.flavor === 'tshock' ? 'off' : 'exit'); },
  async command(inst, cmd, ctx) { ctx.send(cmd); },
  quickCommands: [{ label: 'Save', cmd: 'save' }, { label: 'Who\'s on', cmd: 'playing' }, { label: 'Dawn', cmd: 'dawn' }, { label: 'Settle liquids', cmd: 'settle' }],
  broadcast: (msg) => `say ${msg}`,
  help: ['playing', 'say <message>', 'kick <player>', 'ban <player>', 'password [pass]', 'motd [text]', 'time', 'dawn / noon / dusk / midnight', 'save', 'settle', 'exit (save & quit)'],
  async stats(inst, ctx) { const c = cfg(inst); const out = { maxPlayers: Number(c.maxplayers) || inst.maxPlayers, version: `${inst.flavor} ${inst.version || ''}`.trim() }; if (ctx.cache.players) out.players = ctx.cache.players.length; return out; },
  async players(inst, ctx) {
    const lines = await ctx.capture(inst.flavor === 'tshock' ? 'who' : 'playing', /player|online|No players connected/i, 2500);
    const names = [];
    for (const l of lines) {
      const m = l.match(/^\s*(.+?) \((\d+\.\d+\.\d+\.\d+)(:\d+)?\)\s*$/); if (m) names.push(m[1]);
      const t = l.match(/Online Players.*?:\s*(.+)$/i); if (t) names.push(...t[1].split(',').map((s) => s.trim()).filter(Boolean));
    }
    ctx.cache.players = names;
    return names.map((n) => ({ name: n, id: n }));
  },
  async kick(inst, id, ctx) { ctx.send(inst.flavor === 'tshock' ? `kick "${id}"` : `kick ${id}`); },
  async ban(inst, id, ctx) { ctx.send(inst.flavor === 'tshock' ? `ban add "${id}"` : `ban ${id}`); },
  access: terrAccess,
  async onReady(inst, ctx) { if (inst.flavor === 'tshock') await A.flush(inst, async (q) => { ctx.send(q.cmd); await U.sleep(400); }); },

  // Options and the Settings tab show the same port and player limit.
  onOptionsChanged(inst) { if (fs.existsSync(cfgFile(inst))) U.writeKV(cfgFile(inst), { port: inst.port, maxplayers: inst.maxPlayers }); },
  settings: {
    get(inst) {
      const c = cfg(inst); if (!Object.keys(c).length) return null;
      return Object.entries(c).map(([k, v]) => {
        let type = 'text', value = v;
        if (SELECTS[k]) type = 'select';
        else if (k === 'secure' || k === 'upnp') { type = 'bool'; value = v === '1'; }
        else if (/^-?\d+$/.test(v)) { type = 'num'; value = Number(v); }
        return { key: k, label: LABELS[k] || k, type, value, options: SELECTS[k], optionLabels: OPTION_LABELS[k], quick: QUICK.includes(k), order: QUICK.indexOf(k) };
      });
    },
    set(inst, values) {
      const out = {};
      for (const [k, v] of Object.entries(values)) out[k] = typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
      if (out.maxplayers) inst.maxPlayers = Number(out.maxplayers) || inst.maxPlayers;
      if (out.port) inst.port = Number(out.port) || inst.port;
      U.writeKV(cfgFile(inst), out);
    },
  },

  worlds: {
    createFields: [
      { key: 'name', label: 'World name', type: 'text' },
      { key: 'size', label: 'Size', type: 'select', options: ['1', '2', '3'], optionLabels: ['Small', 'Medium', 'Large'] },
      { key: 'difficulty', label: 'Difficulty', type: 'select', options: ['0', '1', '2', '3'], optionLabels: ['Classic', 'Expert', 'Master', 'Journey'] },
      { key: 'seed', label: 'Seed (optional)', type: 'text' },
    ],
    list(inst) {
      const active = cfg(inst).world || '';
      const files = fs.existsSync(worldsDir(inst)) ? fs.readdirSync(worldsDir(inst)).filter((f) => /\.wld$/i.test(f)) : [];
      const out = files.map((f) => { const p = path.join(worldsDir(inst), f); const st = fs.statSync(p); return { id: f, name: f.replace(/\.wld$/i, ''), active: path.resolve(p) === path.resolve(active), size: st.size, modified: st.mtimeMs }; });
      if (active && !out.some((w) => w.active)) out.push({ id: path.basename(active), name: path.basename(active).replace(/\.wld$/i, ''), active: true, size: 0, pending: true });
      return out;
    },
    create(inst, opts) {
      const name = U.safeName(opts.name || 'World').replace(/\s+/g, '_');
      const file = path.join(worldsDir(inst), `${name}.wld`);
      if (fs.existsSync(file)) throw new Error('A world with that name already exists.');
      U.writeKV(cfgFile(inst), { world: file, worldname: opts.name || name, autocreate: opts.size || 2, difficulty: opts.difficulty || 0, seed: opts.seed || '' });
      return { id: `${name}.wld`, note: 'The new world is generated the next time the server starts (takes a minute).' };
    },
    activate(inst, id) { U.writeKV(cfgFile(inst), { world: path.join(worldsDir(inst), path.basename(id)) }); },
    remove(inst, id) {
      const p = path.join(worldsDir(inst), path.basename(id));
      if (path.resolve(p) === path.resolve(cfg(inst).world || '')) throw new Error('Switch to another world before deleting this one.');
      for (const f of [p, p + '.bak', p.replace(/\.wld$/i, '.twld')]) fs.rmSync(f, { force: true });
    },
    dir: (inst, id) => path.join(worldsDir(inst), path.basename(id)),
  },
  backupDir: (inst) => worldsDir(inst),

  // Modpacks: tModLoader mod packs (.zip with .tmod files + enabled.json / install.txt), Steam Workshop collections, TShock plugin bundles (.zip).
  modpack: {
    accept: '.zip',
    formats: 'tModLoader: a mod pack .zip (exported from tModLoader\'s Mod Packs menu: .tmod files + enabled.json) or a Steam Workshop collection link. TShock: a .zip bundle of plugin .dll files.',
    sources: [{ id: 'collection', name: 'Steam Workshop collection', kind: 'text', placeholder: 'https://steamcommunity.com/sharedfiles/filedetails/?id=…' }],
    createsServer: false,
    async fetch(source, ref) {
      const id = (String(ref).match(/(\d{6,})/) || [])[1]; if (!id) throw new Error('Paste a Steam Workshop collection link or ID.');
      const r = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetCollectionDetails/v1/', { method: 'POST', body: new URLSearchParams({ collectioncount: 1, 'publishedfileids[0]': id }) }).then((x) => x.json());
      const kids = (((r.response.collectiondetails || [])[0] || {}).children || []).map((c) => c.publishedfileid);
      if (!kids.length) throw new Error('That isn\'t a Workshop collection (or it is empty/private).');
      const [d] = await workshopDetails([id]);
      const file = U.tmpPath('collection.json'); U.writeJSON(file, { collection: id, name: d ? d.title : `Collection ${id}`, items: kids });
      return { file, filename: 'collection.json' };
    },
    async read(file, filename) {
      if (/collection\.json$/.test(filename)) { const c = U.readJSON(file, {}); return { format: 'collection', name: c.name, items: c.items, count: c.items.length }; }
      const stage = U.tmpPath('pack'); await U.extract(file, stage);
      try {
        const all = U.walk(stage);
        const tmods = all.filter((f) => /\.tmod$/i.test(f)); const dlls = all.filter((f) => /\.dll$/i.test(f));
        const install = all.find((f) => /install\.txt$/i.test(f));
        const ids = install ? (fs.readFileSync(path.join(stage, install), 'utf8').match(/\d{6,}/g) || []) : [];
        if (tmods.length || ids.length) return { format: 'tmlpack', name: filename.replace(/\.\w+$/, ''), count: Math.max(tmods.length, ids.length), workshop: ids };
        if (dlls.length) return { format: 'plugins', name: filename.replace(/\.\w+$/, ''), count: dlls.length };
        throw new Error('No .tmod mods, install.txt or plugin .dll files found in this zip.');
      } finally { fs.rmSync(stage, { recursive: true, force: true }); }
    },
    async apply(inst, file, filename, info, ctx) {
      let ok = 0; const failed = [];
      if ((info.format === 'collection' || info.format === 'tmlpack') && inst.flavor !== 'tmodloader') throw new Error('Mod packs need a tModLoader server.');
      if (info.format === 'plugins' && inst.flavor !== 'tshock') throw new Error('Plugin bundles need a TShock server.');
      if (info.format === 'collection') {
        for (const id of info.items) { try { await workshopInstall(inst, id, ctx); ok++; } catch (e) { failed.push(id); ctx.log(`Failed: ${id} (${e.message})`, 'err'); } }
      } else if (info.format === 'tmlpack') {
        const stage = U.tmpPath('pack'); await U.extract(file, stage);
        try {
          const all = U.walk(stage);
          const enabledFile = all.find((f) => /enabled\.json$/i.test(f));
          const wanted = enabledFile ? new Set(U.readJSON(path.join(stage, enabledFile), [])) : null;
          for (const t of all.filter((f) => /\.tmod$/i.test(f))) {
            const name = path.basename(t, '.tmod'); const rel = path.join('Mods', path.basename(t));
            fs.mkdirSync(modsDir(inst), { recursive: true }); fs.copyFileSync(path.join(stage, t), path.join(inst.dir, rel));
            const on = !wanted || wanted.has(name);
            if (on) writeEnabled(inst, [...readEnabled(inst), name]);
            C.add(inst, { id: 'file-' + U.safeName(name).toLowerCase(), name, source: 'modpack', kind: 'mod', files: [rel], tags: ['modpack'], modName: name, description: `From mod pack ${info.name}` });
            if (!on) C.setEnabled(inst, 'file-' + U.safeName(name).toLowerCase(), false);
            ok++;
          }
          // Workshop IDs listed in install.txt that weren't included as files.
          for (const id of info.workshop || []) { if (C.find(inst, `workshop-${id}`)) continue; try { await workshopInstall(inst, id, ctx); ok++; } catch (e) { failed.push(id); ctx.log(`Failed: ${id} (${e.message})`, 'err'); } }
        } finally { fs.rmSync(stage, { recursive: true, force: true }); }
      } else {
        await module.exports.content.installFile(inst, file, `${U.safeName(info.name)}.zip`, { source: 'modpack' }, ctx); ok = info.count;
      }
      ctx.log(`Modpack "${info.name}": ${ok} installed${failed.length ? `, ${failed.length} failed` : ''}.`, failed.length ? 'err' : 'resp');
      return { installed: ok, failed };
    },
  },

  content: {
    label: (inst) => (inst.flavor === 'tshock' ? 'Plugins' : 'Mods'),
    sources(inst) {
      if (inst.flavor === 'tmodloader') return [{ id: 'workshop', name: 'Steam Workshop', description: 'tModLoader mods. Search, or paste a Workshop link/ID.', sorts: W.SORTS, filters: [{ id: 'tag', name: 'Type', options: ['New Content', 'Quality of Life', 'Gameplay Tweaks', 'Visual Tweaks', 'Audio Tweaks', 'World Generation', 'Library', 'Utility'].map((t) => ({ id: t, name: t })) }] }];
      if (inst.flavor === 'tshock') return [{ id: 'github', name: 'GitHub link', linkOnly: true, description: 'TShock plugins are shared on GitHub. Paste a release .zip/.dll link, or drop the file in.' }];
      return [];
    },
    banner(inst) { return inst.flavor === 'vanilla' ? 'Vanilla Terraria cannot load mods. Create a tModLoader server for mods, or TShock for plugins.' : null; },
    async search(inst, source, q, hub, o = {}) { return source === 'workshop' ? W.search(TML_APP, q, { page: o.page, sort: o.sort, tags: [(o.filter || {}).tag] }) : []; },
    async install(inst, source, item, ctx) {
      if (source === 'workshop') return workshopInstall(inst, item.id, ctx);
      throw new Error('Use "Add from file / link" for TShock plugins.');
    },
    async installFile(inst, file, filename, meta, ctx) {
      const name = filename.replace(/\.(zip|dll|tmod)$/i, '');
      const id = 'file-' + U.safeName(name).toLowerCase();
      if (C.find(inst, id)) C.remove(inst, id);
      if (inst.flavor === 'tmodloader') {
        if (!/\.tmod$/i.test(filename)) throw new Error('tModLoader mods are .tmod files (or install them from the Workshop tab).');
        const rel = path.join('Mods', filename); fs.mkdirSync(modsDir(inst), { recursive: true }); fs.copyFileSync(file, path.join(inst.dir, rel));
        writeEnabled(inst, [...readEnabled(inst), name]);
        return C.add(inst, { id, name, source: meta.source || 'file', kind: 'mod', files: [rel], tags: ['file'], modName: name, url: meta.url || '' });
      }
      if (inst.flavor === 'tshock') {
        const files = [];
        const dest = path.join(inst.dir, 'ServerPlugins');
        if (/\.dll$/i.test(filename)) { fs.copyFileSync(file, path.join(dest, filename)); files.push(path.join('ServerPlugins', filename)); }
        else if (/\.zip$/i.test(filename)) {
          const stage = U.tmpPath('plugin');
          try {
            await U.extract(file, stage);
            for (const f of U.walk(stage).filter((x) => /\.dll$/i.test(x))) {
              if (/^(TShockAPI|OTAPI|TerrariaServer)\.dll$/i.test(path.basename(f))) continue;
              fs.copyFileSync(path.join(stage, f), path.join(dest, path.basename(f))); files.push(path.join('ServerPlugins', path.basename(f)));
            }
          } finally { fs.rmSync(stage, { recursive: true, force: true }); }
        } else throw new Error('TShock plugins are .dll files (or a .zip containing them).');
        if (!files.length) throw new Error('No plugin .dll found.');
        return C.add(inst, { id, name, source: meta.source || 'file', kind: 'plugin', files, tags: ['file'], url: meta.url || '' });
      }
      throw new Error('Vanilla Terraria cannot load mods.');
    },
    accept: '.tmod,.dll,.zip',
    onToggle(inst, item, enabled) {
      if (item.modName) { const list = readEnabled(inst).filter((n) => n !== item.modName); writeEnabled(inst, enabled ? [...list, item.modName] : list); }
    },
    onRemove(inst, item) { if (item.modName) writeEnabled(inst, readEnabled(inst).filter((n) => n !== item.modName)); },
    untracked(inst) {
      if (inst.flavor === 'tmodloader') return C.untracked(inst, ['Mods'], (n) => /\.tmod$/i.test(n));
      if (inst.flavor === 'tshock') return C.untracked(inst, ['ServerPlugins'], (n) => /\.dll$/i.test(n) && !/^TShockAPI/i.test(n));
      return [];
    },
    configFiles(inst, item) {
      const key = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const out = [];
      for (const base of ['tshock', 'tModLoaderData']) {
        const d = path.join(inst.dir, base); if (!fs.existsSync(d)) continue;
        for (const f of U.walk(d)) if (/\.(json|txt|toml|ya?ml)$/i.test(f) && f.toLowerCase().replace(/[^a-z0-9]/g, '').includes(key)) out.push(path.join(base, f));
      }
      return out;
    },
  },
};
