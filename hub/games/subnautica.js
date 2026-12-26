// Subnautica multiplayer through Nitrox (github.com/SubnauticaNitrox/Nitrox), the multiplayer mod. Subnautica has no server of its own.
// Nitrox's server reads the world from an installed copy of the game, so the owner needs Subnautica on this PC. BSSU only reads from that copy.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const U = require('../lib/util');
const steam = require('../lib/steamlib');

const REPO = 'SubnauticaNitrox/Nitrox';
const HASHES = { '1.8.1.0': '1b9cd0f1e9f0ed9a072d18a1a548ea3b307b5f94b25559e0a58bff3c8a986adc' }; // used when GitHub's API can't be asked
const EXE = 'Nitrox.Server.Subnautica.exe';
const clean = (v) => String(v ?? '').replace(/[\r\n]/g, ' ').slice(0, 300);

// ---- the owner's copy of the game: the folder they chose, else Steam, Epic, Microsoft Store or Nitrox's own SUBNAUTICA_INSTALLATION_PATH variable
const isGame = (d) => !!d && fs.existsSync(path.join(d, 'Subnautica.exe')) && fs.existsSync(path.join(d, 'Subnautica_Data', 'Managed'));
function epicCopy() {
  const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let files = []; try { files = fs.readdirSync(dir).filter((f) => /\.item$/i.test(f)); } catch {}
  return files.map((f) => (U.readJSON(path.join(dir, f), null) || {}).InstallLocation).find(isGame);
}
const xboxCopy = () => 'CDEFGHIJ'.split('').map((d) => `${d}:\\XboxGames\\Subnautica\\Content`).find(isGame);
const FOLDERS = path.join(U.DATA, 'gamefolders.json'); // { subnautica: folder }, one choice for all Subnautica servers on this PC
const chosen = () => (U.readJSON(FOLDERS, null) || {}).subnautica || '';
let seen = { at: 0, dir: null };
function autoDir() {
  if (Date.now() - seen.at < 15000) return seen.dir;
  const env = process.env.SUBNAUTICA_INSTALLATION_PATH; const s = steam.find(264710, isGame);
  seen = { at: Date.now(), dir: (isGame(env) && env) || (s && s.root) || epicCopy() || xboxCopy() || null }; return seen.dir;
}
// A chosen folder is never swapped for another copy without saying so.
const gameDir = () => { const c = chosen(); return c ? (isGame(c) ? c : null) : autoDir(); };
const problem = () => (chosen() ? `Subnautica isn't in the folder you chose anymore (${chosen()}). Choose its folder again in this server's Options.` : "BSSU can't find Subnautica on this PC. The server needs the game's own files, so install Subnautica from Steam, Epic Games or the Microsoft Store, or choose its folder in the Subnautica folder box (New server or Options).");
const needGame = () => { seen.at = 0; const d = gameDir(); if (!d) throw new Error(problem()); return d; };
const gameFolder = {
  label: 'Subnautica folder', help: 'The folder with Subnautica.exe in it. Leave it empty to let BSSU find your Steam, Epic Games or Microsoft Store copy. BSSU only reads from it. Used by all Subnautica servers on this PC.',
  state: () => ({ chosen: chosen(), found: autoDir() || '' }),
  set(dir) {
    const all = U.readJSON(FOLDERS, null) || {}; const d = String(dir || '').trim().replace(/^"|"$/g, '');
    if (!d) { delete all.subnautica; U.writeJSON(FOLDERS, all); return; }
    if (!path.isAbsolute(d)) throw new Error('Type the whole path of the folder, like D:\\Games\\Subnautica.');
    // Also right when they pick the folder around the game, or one inside it.
    const real = [d, path.join(d, 'Subnautica'), path.join(d, 'Content'), path.dirname(d)].map((x) => path.resolve(x)).find(isGame);
    if (!real) throw new Error("That folder doesn't have Subnautica in it. Pick the one with Subnautica.exe and Subnautica_Data.");
    all.subnautica = real; U.writeJSON(FOLDERS, all);
  },
};
// Nitrox uses the folder saved in its own options before the one BSSU gives it.
const nitroxPick = () => new Promise((res) => execFile('reg', ['query', 'HKCU\\SOFTWARE\\Nitrox', '/v', 'PreferredGamePath'], { windowsHide: true }, (e, out) => res(e ? '' : (String(out).match(/PreferredGamePath\s+REG_SZ\s+(.+)/) || [])[1]?.trim() || '')));

// ---- Nitrox: one copy per version, shared by all Subnautica servers
const nitrox = (v) => path.join(U.TOOLS, 'nitrox', U.safeName(v));
const hasNitrox = (v) => !!v && fs.existsSync(path.join(nitrox(v), EXE));
const sha256 = (f) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const getting = new Map(); // version -> download in progress, so two servers never unpack into the same folder
async function getNitrox(rel, ctx) {
  const a = rel.assets.find((x) => /win_x64\.zip$/i.test(x.name)); if (!a) throw new Error('Nitrox has no Windows download right now. Try again later.');
  const zip = U.tmpPath('nitrox.zip'); const stage = nitrox(rel.tag) + '.new';
  try {
    ctx.log(`Downloading Nitrox ${rel.tag}...`); await U.download(a.url, zip);
    const want = (a.digest || '').replace(/^sha256:/, '') || HASHES[rel.tag];
    if (want && (await sha256(zip)) !== want) throw new Error("The Nitrox download is damaged (it doesn't match Nitrox's checksum). Click Install and try again.");
    fs.rmSync(stage, { recursive: true, force: true }); await U.extract(zip, stage);
    if (!fs.existsSync(path.join(stage, EXE))) throw new Error('The Nitrox download looks different than expected, so BSSU can\'t use it yet.');
    fs.rmSync(nitrox(rel.tag), { recursive: true, force: true }); fs.renameSync(stage, nitrox(rel.tag));
  } finally { fs.rmSync(zip, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); }
}

// ---- worlds: every world is a folder in data\saves with its own server.cfg
const home = (inst) => path.join(inst.dir, 'data');
const saves = (inst) => path.join(home(inst), 'saves');
const world = (inst) => inst.world || 'My World';
const worldDir = (inst, id) => path.join(saves(inst), path.basename(id));
const cfgFile = (inst, id = world(inst)) => path.join(worldDir(inst, id), 'server.cfg');
const made = (inst, id) => ['Version.json', 'Version.nitrox'].some((f) => fs.existsSync(path.join(worldDir(inst, id), f)));
const worldName = (n) => String(n || '').replace(/[^\w \-]+/g, '').replace(/^[-\s]+/, '').trim().slice(0, 40);

const MODES = ['SURVIVAL', 'FREEDOM', 'HARDCORE', 'CREATIVE'];
const MODE_LABELS = ['Survival', 'Freedom (no food or water)', 'Hardcore (one life)', 'Creative'];
const PERMS = ['PLAYER', 'MODERATOR', 'ADMIN'];
// key -> [label, type, Nitrox's normal value]. "sec" is shown in seconds but kept in milliseconds.
const FIELDS = {
  GameMode: ['Game mode', 'mode', 'SURVIVAL'],
  ServerPassword: ['Join password', 'text', ''],
  MaxConnections: ['Max players', 'num', 100],
  KeepInventoryOnDeath: ['Keep items when you die', 'bool', false],
  PvPEnabled: ['Players can hurt each other', 'bool', true],
  SaveInterval: ['Save the world every (seconds)', 'sec', 120000],
  AdminPassword: ['Admin password', 'text', ''],
  ServerPort: ['Port', 'num', 11000],
  DefaultPlayerPerm: ['What players may do', 'perm', 'PLAYER'],
  LocalhostIsAdmin: ['Players on this PC are admins', 'bool', false],
  SafeBuilding: ['Block out-of-sync building', 'bool', true],
  LANDiscoveryEnabled: ['Show the server on your home network', 'bool', true],
  AutoPortForward: ['Open the port on the router (UPnP)', 'bool', false],
  CreateFullEntityCache: ['Load the whole map at the next start', 'bool', false],
  DisableAutoSave: ['Turn off autosave', 'bool', false],
  DisableAutoBackup: ["Turn off Nitrox's own backups", 'bool', true],
  MaxBackups: ["Nitrox's own backups to keep", 'num', 10],
  InitialSyncTimeout: ['Longest time to join (seconds)', 'sec', 120000],
  DefaultOxygenValue: ['New players: oxygen', 'num', 45],
  DefaultMaxOxygenValue: ['New players: most oxygen', 'num', 45],
  DefaultHealthValue: ['New players: health', 'num', 80],
  DefaultHungerValue: ['New players: food', 'num', 50.5],
  DefaultThirstValue: ['New players: water', 'num', 90.5],
  DefaultInfectionValue: ['New players: infection', 'num', 0.1],
};
const QUICK = ['GameMode', 'ServerPassword', 'MaxConnections', 'SaveInterval', 'KeepInventoryOnDeath', 'PvPEnabled'];
const LIMITS = { MaxConnections: [1, 100], SaveInterval: [10, 86400], InitialSyncTimeout: [10, 3600], MaxBackups: [0, 1000], ServerPort: [1, 65535], DefaultInfectionValue: [0, 1] };
const text = (v) => (typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v));
const cfg = (inst, id) => U.readKV(cfgFile(inst, id));

// Makes sure a world has every setting BSSU cares about. Nitrox's own defaults would open the router port and make every player who
// comes in through a tunnel an admin (they look like they're on this PC), so those two start off.
function ready(inst, id = world(inst), extra = {}) {
  const now = cfg(inst, id); const add = { ...extra };
  for (const [k, f] of Object.entries(FIELDS)) if (!(k in now) && !(k in add)) add[k] = k === 'AdminPassword' ? crypto.randomBytes(9).toString('hex') : text(f[2]);
  U.writeKV(cfgFile(inst, id), { ...add, MaxConnections: inst.maxPlayers, ServerPort: inst.port });
}
// Nitrox can be told in the registry to keep all saves somewhere else, which would win over the folder BSSU gives it.
const savesElsewhere = () => new Promise((res) => execFile('reg', ['query', 'HKCU\\SOFTWARE\\Nitrox', '/v', 'SavesFolderDir'], { windowsHide: true }, (e, out) => res(e ? null : (String(out).match(/SavesFolderDir\s+REG_SZ\s+(.+)/) || [])[1]?.trim() || null)));

const player = (id) => { const n = String(id || '').trim(); if (!/^[A-Za-z0-9._-]{3,25}$/.test(n)) throw new Error('That is not a Nitrox player name.'); return n; };

const mod = {
  id: 'subnautica', name: 'Subnautica', letter: 'S', color: '#1f9fc4',
  unofficial: true, // shown under "Not official": the server is made by modders
  description: 'Subnautica co-op through the Nitrox mod. Needs Subnautica installed on this PC.',
  howto: 'Everyone needs Subnautica and the free Nitrox mod (nitrox.rux.gg), in the same version as the server. Start the game from Nitrox, choose Multiplayer, add the server with its address and port, then join.',
  sizeNote: 'about 60 MB, plus your own copy of Subnautica',
  defaultPort: 11000, protocol: 'UDP', maxPlayersLimit: 100,
  flavors: [{ id: 'nitrox', name: 'Nitrox', description: 'The Subnautica multiplayer mod.', content: null }],
  versions: async () => [{ id: 'latest', label: 'Newest Nitrox' }],
  defaults: () => ({ maxPlayers: 8, keepBackups: 10 }),
  createFields: [{ key: 'gamemode', label: 'Game mode', type: 'select', options: MODES, optionLabels: MODE_LABELS }],
  applyCreate(inst, o) { needGame(); inst.world = 'My World'; if (MODES.includes(o.gamemode)) inst.startMode = o.gamemode; },
  notice: () => (gameDir() ? null : problem()),
  gameFolder,

  async install(inst, ctx) {
    const dir = needGame(); ctx.log(`Using the Subnautica installed in ${dir}. BSSU only reads from it.`);
    const rel = await U.githubLatest(REPO);
    if (!hasNitrox(rel.tag)) {
      if (!getting.has(rel.tag)) getting.set(rel.tag, getNitrox(rel, ctx).finally(() => getting.delete(rel.tag)));
      await getting.get(rel.tag);
    }
    await U.ensureDotnet(9, (l) => ctx.log(l));
    inst.nitrox = rel.tag; ready(inst, world(inst), inst.startMode ? { GameMode: inst.startMode } : {}); delete inst.startMode;
    ctx.log(`Installed Nitrox ${rel.tag}. Everyone who joins needs Nitrox ${rel.tag} too.`);
  },
  installed: (inst) => hasNitrox(inst.nitrox),
  async launch(inst, ctx) {
    const game = needGame(); const pick = await nitroxPick();
    if (isGame(pick) && path.resolve(pick).toLowerCase() !== path.resolve(game).toLowerCase()) ctx.log(`Nitrox's own options point to another Subnautica folder (${pick}), and Nitrox uses that one first. To use ${game}, choose it in Nitrox's options too.`, 'err');
    const other = await savesElsewhere();
    if (other) throw new Error(`Nitrox on this PC is set to keep all its worlds in ${other}, so this server would open the wrong world. Remove "SavesFolderDir" from HKEY_CURRENT_USER\\SOFTWARE\\Nitrox in the Registry Editor, then start again.`);
    const net = await U.ensureDotnet(9); ready(inst); const c = cfg(inst); const dir = nitrox(inst.nitrox);
    return {
      cmd: path.join(dir, EXE), args: [`--save=${world(inst)}`, `--data-path=${home(inst)}`], cwd: dir,
      env: { DOTNET_ROOT: net.root, NITROX_LAUNCHER_PATH: dir, SUBNAUTICA_INSTALLATION_PATH: game },
      hide: [c.ServerPassword, c.AdminPassword].filter((p) => p && p.length > 3),
      // Nitrox puts its own time on every line, and lists this PC's public address.
      clean: (l) => l.replace(/^\[\d\d:\d\d:\d\d\.\d{3}\] ?/, '').replace(/^(\s*)\S+(?= - Friends on another internet)/, '$1(your public address)'),
    };
  },
  ready: /Server started \(/,
  async stop(inst, ctx) { ctx.send('stop'); },
  async command(inst, cmd, ctx) { ctx.send(cmd.replace(/^\//, '')); },
  quickCommands: [{ label: 'Save', cmd: 'save' }, { label: "Who's on", cmd: 'list' }, { label: 'World info', cmd: 'summary' }, { label: 'Day', cmd: 'time day' }, { label: 'Night', cmd: 'time night' }],
  broadcast: (msg) => `broadcast ${clean(msg)}`,
  help: ['list', 'save', 'summary', 'broadcast <message>', 'kick <player> [reason]', 'op <player> / deop <player>', 'time day / time night', 'pvp on / pvp off', 'changeservergamemode SURVIVAL / FREEDOM / HARDCORE / CREATIVE (changes everyone)', 'help (all commands)', 'stop (save & quit)'],
  playerActions: [{ label: 'Make admin', cmd: 'op {id}' }, { label: 'Remove admin', cmd: 'deop {id}' }],
  async stats(inst, ctx) { const out = { maxPlayers: inst.maxPlayers, version: `Nitrox ${inst.nitrox || ''}`.trim() }; if (ctx.cache.players) out.players = ctx.cache.players.length; return out; },
  async players(inst, ctx) {
    const lines = await ctx.capture('list', /List of players \(\d+\/\d+\)/i, 3000); const at = lines.findIndex((l) => /List of players \(\d+\/\d+\)/i.test(l));
    if (at < 0) return (ctx.cache.players || []).map((n) => ({ name: n, id: n }));
    const count = Number(lines[at].match(/\((\d+)\//)[1]);
    const names = count ? (lines[at + 1] || '').split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9._-]{3,25}$/.test(s)) : [];
    ctx.cache.players = names; return names.map((n) => ({ name: n, id: n }));
  },
  async kick(inst, id, ctx) { ctx.send(`kick ${player(id)}`); },
  async ban() { throw new Error('Nitrox has no bans. Kick the player and change the join password in Settings.'); },
  access: { whitelistWhy: 'Nitrox has no whitelist. Set a join password in Settings.', bansWhy: 'Nitrox has no bans. Kick the player, then change the join password in Settings.' },

  onOptionsChanged(inst) { if (fs.existsSync(cfgFile(inst))) U.writeKV(cfgFile(inst), { MaxConnections: inst.maxPlayers, ServerPort: inst.port }); },
  settings: {
    get(inst) {
      if (!fs.existsSync(cfgFile(inst))) return null; const c = cfg(inst);
      return Object.entries(FIELDS).map(([key, [label, kind, normal]]) => {
        const raw = c[key] ?? text(normal); const f = { key, label, quick: QUICK.includes(key), order: QUICK.includes(key) ? QUICK.indexOf(key) : 50 };
        if (kind === 'bool') return { ...f, type: 'bool', value: /^true$/i.test(raw) };
        if (kind === 'mode') return { ...f, type: 'select', options: MODES, optionLabels: MODE_LABELS, value: raw.toUpperCase() };
        if (kind === 'perm') return { ...f, type: 'select', options: PERMS, optionLabels: ['Normal player', 'Moderator', 'Admin'], value: raw.toUpperCase() };
        if (kind === 'text') return { ...f, type: 'text', value: raw };
        const [min, max] = LIMITS[key] || [0]; return { ...f, type: 'num', value: kind === 'sec' ? Number(raw) / 1000 : Number(raw), min, ...(max ? { max } : {}) };
      });
    },
    set(inst, values) {
      const out = {};
      for (const [k, v] of Object.entries(values)) {
        const f = FIELDS[k]; if (!f) continue; const kind = f[1];
        if (kind === 'bool') out[k] = text(!!v);
        else if (kind === 'mode' || kind === 'perm') { if (!(kind === 'mode' ? MODES : PERMS).includes(v)) throw new Error(`${f[0]}: pick one from the list.`); out[k] = v; }
        else if (kind === 'text') { const t = clean(v).trim(); if (/\s/.test(t)) throw new Error(`${f[0]}: no spaces, please.`); if (k === 'AdminPassword' && !t) throw new Error('The admin password can\'t be empty.'); out[k] = t; }
        else {
          if (v === '') continue; const n = Number(v); const [min, max] = LIMITS[k] || [0];
          if (!Number.isFinite(n) || n < min || (max && n > max)) throw new Error(`${f[0]}: type a number ${max ? `from ${min} to ${max}` : `of ${min} or more`}.`);
          out[k] = String(kind === 'sec' ? Math.round(n * 1000) : /^(Max|ServerPort)/.test(k) ? Math.round(n) : n);
        }
      }
      if (out.MaxConnections) inst.maxPlayers = Number(out.MaxConnections); if (out.ServerPort) inst.port = Number(out.ServerPort);
      U.writeKV(cfgFile(inst), out);
    },
  },

  worlds: {
    createFields: [{ key: 'name', label: 'World name', type: 'text' }, { key: 'gamemode', label: 'Game mode', type: 'select', options: MODES, optionLabels: MODE_LABELS }, { key: 'seed', label: 'Seed (empty = random)', type: 'text' }],
    list(inst) {
      let dirs = []; try { dirs = fs.readdirSync(saves(inst), { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(cfgFile(inst, e.name))); } catch {}
      return dirs.map((e) => ({ id: e.name, name: e.name, active: e.name === world(inst), size: U.dirSize(worldDir(inst, e.name)), modified: fs.statSync(worldDir(inst, e.name)).mtimeMs, pending: !made(inst, e.name) }));
    },
    create(inst, o) {
      const name = worldName(o.name || 'New World'); if (!name) throw new Error('Type a world name with letters or numbers.');
      if (fs.existsSync(worldDir(inst, name))) throw new Error('A world with that name already exists.');
      // Same settings as the world you're on, with its own game mode and seed.
      const { Seed, ...now } = cfg(inst); ready(inst, name, { ...now, Seed: clean(o.seed).trim(), ...(MODES.includes(o.gamemode) ? { GameMode: o.gamemode } : {}) });
      inst.world = name; return { id: name, note: 'The new world is made the next time the server starts.' };
    },
    activate(inst, id) { if (!fs.existsSync(cfgFile(inst, id))) throw new Error('World not found.'); inst.world = path.basename(id); mod.onOptionsChanged(inst); },
    remove(inst, id) { if (path.basename(id) === world(inst)) throw new Error('Switch to another world before deleting this one.'); fs.rmSync(worldDir(inst, id), { recursive: true, force: true }); },
    dir: (inst, id) => worldDir(inst, id),
  },
  backupDir: (inst) => saves(inst),
  content: {
    label: 'Mods', accept: '', sources: () => [], banner: () => "Nitrox doesn't support adding other mods to the server.",
    async search() { return []; }, async install() { throw new Error("Nitrox servers can't load mods."); }, async installFile() { throw new Error("Nitrox servers can't load mods."); },
    untracked: () => [], configFiles: () => [],
  },
};
module.exports = mod;
