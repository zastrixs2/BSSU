// Hytale. The server files come from Hytale's own downloader, which asks the owner to sign in with their Hytale account in the browser.
// BSSU never sees that account: it only shows the link and code the downloader prints.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('../lib/util');
const C = require('../lib/content');

const TOOL = path.join(U.TOOLS, 'hytale'); const EXE = path.join(TOOL, 'hytale-downloader-windows-amd64.exe');
const srv = (inst, ...p) => path.join(inst.dir, 'Server', ...p);
const cfgFile = (inst) => srv(inst, 'config.json');
const cfg = (inst) => U.readJSON(cfgFile(inst), null);
const clean = (v) => String(v ?? '').replace(/[\r\n]/g, ' ').slice(0, 500);
const waiting = new Map();      // server id -> sign-in link while the downloader waits

async function tool(ctx) {
  if (fs.existsSync(EXE)) return; const zip = U.tmpPath('hytale.zip');
  try { ctx.log("Downloading Hytale's own server downloader..."); await U.download('https://downloader.hytale.com/hytale-downloader.zip', zip); await U.extract(zip, TOOL); } finally { fs.rmSync(zip, { force: true }); }
  for (const f of fs.readdirSync(TOOL)) if (/linux/i.test(f)) fs.rmSync(path.join(TOOL, f), { force: true });
  if (!fs.existsSync(EXE)) throw new Error("Hytale's downloader looks different than expected, so it can't be used yet.");
}
async function fetchServer(inst, ctx) {
  await tool(ctx); const zip = U.tmpPath('hytale-server.zip'); let said = false;
  const line = (l) => {
    const url = (l.match(/https:\/\/[^\s"]+/) || [])[0];
    if (url && /(^|\.)hytale\.com$/.test(new URL(url).hostname)) { if (!waiting.has(inst.id) || /user_code=/.test(url)) waiting.set(inst.id, url); if (!said) { said = true; ctx.log('Hytale needs you to sign in once. Open the link below and approve it with your Hytale account. The download then starts by itself.'); } } else if (/\d+(\.\d+)?\s?%/.test(l)) waiting.delete(inst.id);
    ctx.log(l);
  };
  try {
    const code = await U.run(EXE, ['-download-path', zip, ...(inst.version === 'pre-release' ? ['-patchline', 'pre-release'] : [])], { cwd: TOOL, owner: inst.dir }, line);
    if (code !== 0 || !fs.existsSync(zip)) throw new Error("Hytale's downloader didn't finish. If you didn't sign in in time, click Install and try again.");
    ctx.log('Unpacking...'); const stage = path.join(inst.dir, '.new'); fs.rmSync(stage, { recursive: true, force: true });
    try {
      await U.extract(zip, stage); if (!fs.existsSync(path.join(stage, 'Server', 'HytaleServer.jar')) || !fs.existsSync(path.join(stage, 'Assets.zip'))) throw new Error("The Hytale download doesn't look like a server.");
      // New program files go over the old ones; worlds, mods and settings are never in the download.
      fs.cpSync(path.join(stage, 'Server'), srv(inst), { recursive: true }); fs.rmSync(path.join(inst.dir, 'Assets.zip'), { force: true }); fs.renameSync(path.join(stage, 'Assets.zip'), path.join(inst.dir, 'Assets.zip'));
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  } finally { waiting.delete(inst.id); fs.rmSync(zip, { force: true }); }
}

const NAMES = { ServerName: 'Server name', MOTD: 'Message of the day', Password: 'Join password', MaxPlayers: 'Max players', MaxViewRadius: 'View distance (chunks)', 'Defaults.World': 'World players start in', 'Defaults.GameMode': 'Game mode' };
const QUICK = ['ServerName', 'MOTD', 'Password', 'MaxViewRadius', 'Defaults.GameMode'];
const START = (inst) => ({ ServerName: clean(inst.name), MOTD: '', Password: '', MaxPlayers: inst.maxPlayers, MaxViewRadius: 16 });
// Simple values in config.json, with "Defaults.GameMode" style names for the ones inside groups.
function flat(o, pre = '', out = []) {
  for (const [k, v] of Object.entries(o || {})) {
    if (v && typeof v === 'object') { if (!Array.isArray(v) && !/^(Mods|AuthCredentialStore|PlayerStorage|Modules|LogLevels)$/.test(k)) flat(v, `${pre}${k}.`, out); } else if (k !== 'Version') out.push([pre + k, v]);
  }
  return out;
}
function put(o, key, v) { const p = key.split('.'); const last = p.pop(); for (const k of p) o = o[k] = o[k] || {}; o[last] = v; }
const activeWorld = (inst) => ((cfg(inst) || {}).Defaults || {}).World || 'default';
const worldDir = (inst, id) => srv(inst, 'universe', 'worlds', ...(id ? [path.basename(id)] : []));

let gameId = 0; // Hytale's number on CurseForge, looked up with the user's own key
const cf = () => require('./minecraft').curseforge;
async function cfGame(key) { if (!gameId) { const l = await cf().api('/games?pageSize=50', key); const g = l.find((x) => x.slug === 'hytale'); if (!g) throw new Error("CurseForge doesn't list Hytale mods for your key."); gameId = g.id; } return gameId; }
function place(inst, file, filename, meta) {
  if (!/\.(jar|zip)$/i.test(filename)) throw new Error('Hytale mods are .jar or .zip files.'); if (C.find(inst, meta.id)) C.remove(inst, meta.id);
  const rel = path.join('Server', 'mods', path.basename(filename)); fs.mkdirSync(srv(inst, 'mods'), { recursive: true }); fs.copyFileSync(file, path.join(inst.dir, rel)); return C.add(inst, { kind: 'mod', tags: ['mod'], ...meta, files: [rel] });
}

// ---- whitelist and bans: Hytale's file formats are still changing, so BSSU uses its own commands (/whitelist, /ban, /unban) and remembers
// what was sent (inst.hyAccess). Changes made while the server is off are sent the next time it starts.
const A = require('../lib/access');
const hyName = (n) => { const t = clean(n).trim(); if (!/^[A-Za-z0-9_]{2,32}$/.test(t)) throw new Error('Type a Hytale player name.'); return t; };
const hyList = (inst, k) => (inst.hyAccess || {})[k] || [];
const hySet = (inst, k, l) => { inst.hyAccess = { ...(inst.hyAccess || {}), [k]: l }; };
const hySend = (inst, ctx, list, key, cmd) => { if (ctx.running) ctx.send(cmd); else A.queue(inst, { list, key, cmd }); };
const hyAccess = {
  whitelist: {
    hint: 'Hytale player name',
    note: "BSSU uses Hytale's /whitelist commands. This list shows players added through BSSU.",
    on: (inst) => !!(inst.hyAccess || {}).wlOn,
    async setOn(inst, on, ctx) { hySend(inst, ctx, 'wl', 'onoff', on ? '/whitelist enable' : '/whitelist disable'); inst.hyAccess = { ...(inst.hyAccess || {}), wlOn: on }; },
    list: (inst) => hyList(inst, 'wl').map((n) => ({ id: n, name: n })),
    async add(inst, who, ctx) { const n = hyName(who); hySend(inst, ctx, 'wl', '+' + n, `/whitelist add ${n}`); if (!hyList(inst, 'wl').includes(n)) hySet(inst, 'wl', [...hyList(inst, 'wl'), n]); return { name: n }; },
    async remove(inst, id, ctx) { const n = hyName(id); hySend(inst, ctx, 'wl', '+' + n, `/whitelist remove ${n}`); hySet(inst, 'wl', hyList(inst, 'wl').filter((x) => x !== n)); },
  },
  bans: {
    hint: 'Hytale player name',
    note: "BSSU uses Hytale's /ban and /unban commands. This list shows players banned through BSSU.",
    list: (inst) => hyList(inst, 'bans').map((n) => ({ id: n, name: n })),
    async add(inst, who, ctx) { const n = hyName(who); hySend(inst, ctx, 'bans', '+' + n, `/ban ${n}`); if (!hyList(inst, 'bans').includes(n)) hySet(inst, 'bans', [...hyList(inst, 'bans'), n]); return { name: n }; },
    async remove(inst, id, ctx) { const n = hyName(id); hySend(inst, ctx, 'bans', '+' + n, `/unban ${n}`); hySet(inst, 'bans', hyList(inst, 'bans').filter((x) => x !== n)); },
  },
};

const mod = {
  id: 'hytale', name: 'Hytale', letter: 'H', color: '#3c8fd6',
  description: 'Hytale dedicated server (early access). Needs your own Hytale account to download and sign in the server.',
  howto: 'In Hytale: Servers → Add Server, paste the address, then join.', sizeNote: 'about 4 GB', signIn: 'You sign in with your own Hytale account in the browser: once to download the server, and once to let players join. BSSU shows you the links.',
  defaultPort: 5520, protocol: 'UDP', maxPlayersLimit: 500,
  flavors: [{ id: 'hytale', name: 'Hytale', description: 'Official server with support for mods.', content: 'mods' }],
  versions: async () => [{ id: 'release', label: 'Newest release' }, { id: 'pre-release', label: 'Pre-release (for testing)' }],
  defaults: () => ({ maxPlayers: 20, memoryMB: 6144, keepBackups: 10 }),
  memBudget: (inst) => (Number(inst.memoryMB) || 6144) * 1048576 * 1.3,
  notice: (inst) => (waiting.has(inst.id) ? `Hytale is waiting for you to sign in: ${waiting.get(inst.id)}` : mod.installed(inst) && !fs.existsSync(srv(inst, 'auth.enc')) ? 'Players can join after you sign in the server: start it, press "Sign in server" in the Console, open the link it shows, then press "Remember sign-in".' : null),
  async install(inst, ctx) {
    await fetchServer(inst, ctx); await U.ensureJava(25, (l) => ctx.log(l));
    if (!cfg(inst)) U.writeJSON(cfgFile(inst), START(inst)); fs.mkdirSync(srv(inst, 'mods'), { recursive: true }); ctx.log('Installed Hytale.');
  },
  installed: (inst) => fs.existsSync(srv(inst, 'HytaleServer.jar')) && fs.existsSync(path.join(inst.dir, 'Assets.zip')),
  async launch(inst, ctx) {
    const java = await U.ensureJava(25, (l) => ctx.log(l)); mod.onOptionsChanged(inst); const mb = Math.max(2048, Number(inst.memoryMB) || 6144);
    return { cmd: java, args: [`-Xmx${mb}m`, '-jar', 'HytaleServer.jar', '--assets', path.join('..', 'Assets.zip'), '--bind', `${process.env.BSSU_BIND || '0.0.0.0'}:${inst.port}`], cwd: srv(inst), clean: (l) => l.replace(/\x1b\[[\d;]*m/g, '') };
  },
  ready: /Server Booted|Server (started|booted|is ready)|Listening on/i,
  async stop(inst, ctx) { ctx.send('stop'); },
  async command(inst, cmd, ctx) { ctx.send(cmd); },
  quickCommands: [{ label: 'Sign in server', cmd: '/auth login device' }, { label: 'Remember sign-in', cmd: '/auth persistence Encrypted' }, { label: "Who's on", cmd: '/who' }, { label: 'Help', cmd: '/help' }],
  broadcast: (msg) => `/say ${clean(msg)}`,
  help: ['/auth login device (sign in the server)', '/auth persistence Encrypted (stay signed in)', '/who', '/say <message>', '/op add <player>', '/kick <player>', '/ban <player>', '/help', 'stop'],
  async stats(inst) { return { maxPlayers: inst.maxPlayers, version: inst.version === 'pre-release' ? 'Pre-release' : 'Release' }; },
  async players() { throw new Error("BSSU can't read Hytale's player list yet. Type /who in the Console to see who's on."); },
  async kick(inst, id, ctx) { ctx.send(`/kick ${clean(id)}`); }, async ban(inst, id, ctx) { await hyAccess.bans.add(inst, id, ctx); },
  access: hyAccess,
  onReady: (inst, ctx) => A.flush(inst, async (q) => { ctx.send(q.cmd); await U.sleep(300); }),
  onOptionsChanged(inst) { const c = cfg(inst); if (c && c.MaxPlayers !== inst.maxPlayers) { c.MaxPlayers = inst.maxPlayers; U.writeJSON(cfgFile(inst), c); } },
  settings: {
    get(inst) { const c = cfg(inst); if (!c) return null; return flat(c).map(([k, v]) => ({ key: k, label: NAMES[k] || k.replace(/\./g, ': ').replace(/([a-z])([A-Z])/g, '$1 $2'), ...(k === 'Defaults.GameMode' ? { type: 'select', options: ['Adventure', 'Creative'] } : { type: typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'num' : 'text' }), value: v ?? '', quick: QUICK.includes(k), order: QUICK.includes(k) ? QUICK.indexOf(k) : 50 })); },
    set(inst, values) {
      const c = cfg(inst); if (!c) throw new Error('Install the server first.'); const now = Object.fromEntries(flat(c));
      for (const [k, v] of Object.entries(values)) {
        if (!(k in now)) continue;
        if (typeof now[k] === 'number') { if (v === '') continue; if (!Number.isFinite(Number(v))) throw new Error(`${NAMES[k] || k}: type a number.`); put(c, k, Number(v)); } else put(c, k, typeof now[k] === 'boolean' ? !!v : clean(v));
      }
      if (Number(values.MaxPlayers)) inst.maxPlayers = Number(values.MaxPlayers); U.writeJSON(cfgFile(inst), c);
    },
  },
  worldsUi: { tab: 'Worlds', one: 'world', add: '', title: '', note: 'Players start in the <b>active</b> world. Make more worlds with the /world command in the Console.', hint: '', empty: 'The first world is made when the server starts.', ok: '' },
  worlds: {
    createFields: [],
    list(inst) { const d = worldDir(inst); return (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []).filter((e) => e.isDirectory()).map((e) => ({ id: e.name, name: e.name, active: e.name === activeWorld(inst), size: U.dirSize(path.join(d, e.name)), modified: fs.statSync(path.join(d, e.name)).mtimeMs })); },
    create() { throw new Error('Make new worlds with the /world command in the Console.'); },
    activate(inst, id) { const c = cfg(inst); if (!c || !fs.existsSync(worldDir(inst, id))) throw new Error('World not found.'); put(c, 'Defaults.World', path.basename(id)); U.writeJSON(cfgFile(inst), c); },
    remove(inst, id) { if (id === activeWorld(inst)) throw new Error('Switch to another world before deleting this one.'); fs.rmSync(worldDir(inst, id), { recursive: true, force: true }); },
    dir: (inst, id) => worldDir(inst, id),
  },
  backupDir: (inst) => srv(inst, 'universe'),
  content: {
    label: 'Mods', accept: '.jar,.zip', banner: () => null,
    sources: (inst, hub) => [{ id: 'curseforge', name: 'CurseForge', description: 'Hytale mods (needs a free API key in Hub settings).', needsKey: !hub.curseforgeKey, sorts: cf().sorts, filters: [] }],
    async search(inst, source, q, hub, o = {}) { return cf().find({ gameId: await cfGame(hub.curseforgeKey) }, hub.curseforgeKey, q, o); },
    async install(inst, source, item, ctx, hub) {
      const id = String(item.id).replace(/\D/g, ''); const [m, files] = await Promise.all([cf().api(`/mods/${id}`, hub.curseforgeKey), cf().api(`/mods/${id}/files?pageSize=20`, hub.curseforgeKey)]); const f = files.find((x) => x.releaseType === 1) || files[0];
      if (!f) throw new Error('This mod has no files.'); if (!f.downloadUrl) throw new Error(`${m.name}'s author only allows downloads from CurseForge's own site. Download it there, then add the file under "Add from file / link".`);
      const tmp = U.tmpPath('mod');
      try { ctx.log(`Downloading ${m.name}...`); await U.download(f.downloadUrl, tmp); return place(inst, tmp, f.fileName, { id: `curseforge-${id}`, name: m.name, source: 'curseforge', version: f.displayName, icon: m.logo && m.logo.thumbnailUrl, url: m.links.websiteUrl, description: m.summary }); } finally { fs.rmSync(tmp, { force: true }); }
    },
    async installFile(inst, file, filename, meta) { const n = filename.replace(/\.\w+$/, ''); return place(inst, file, filename, { id: 'file-' + U.safeName(n).toLowerCase(), name: n, source: meta.source || 'file', url: meta.url || '' }); },
    untracked: (inst) => C.untracked(inst, [path.join('Server', 'mods')], (n) => /\.(jar|zip)$/i.test(n)),
    configFiles(inst, it) { const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''); return U.walk(srv(inst, 'mods')).filter((f) => /\.json$/i.test(f) && norm(f).includes(norm(it.name))).map((f) => path.join('Server', 'mods', f)); },
  },
};
module.exports = mod;
