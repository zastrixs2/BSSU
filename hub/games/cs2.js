// Counter-Strike 2: Valve's own modes, or a modded server (Metamod:Source + CounterStrikeSharp) with community modes ready to pick.
// Everything shared with Garry's Mod and TF2 (start, stop, maps, settings, plugins) is in lib/source.js.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('../lib/util');
const sourceGame = require('../lib/source');
const steam = require('../lib/steamlib');

// The copy of Counter-Strike 2 that Steam installed on this PC, if any.
const mine = () => steam.find(730, (r) => fs.existsSync(path.join(r, 'game', 'bin', 'win64', 'cs2.exe')));
const STEAM = { id: 'steam', name: 'Use my Counter-Strike 2', description: "No download: runs from the Counter-Strike 2 you play with. Valve's modes and Workshop maps only. Plugins would change your game, so they're off.", content: 'maps' };

const MM = 'https://mms.alliedmods.net/mmsdrop/2.0/';
const MOVE = { sv_cheats: '0', sv_enablebunnyhopping: '1', sv_autobunnyhopping: '1', sv_airaccelerate: '1000', sv_accelerate: '10', sv_staminajumpcost: '0', sv_staminalandcost: '0', sv_staminamax: '0', sv_falldamage_scale: '0', sv_maxvelocity: '4000',
  mp_freezetime: '0', mp_roundtime: '60', mp_roundtime_defuse: '60', mp_roundtime_hostage: '60', mp_ignore_round_win_conditions: '1', mp_respawn_on_death_t: '1', mp_respawn_on_death_ct: '1', mp_solid_teammates: '0', mp_limitteams: '0', mp_autoteambalance: '0', mp_warmuptime: '0', bot_quota: '0' };

async function framework(inst, ctx, api, atStart) {
  const addons = api.game(inst, 'addons');
  const has = fs.existsSync(path.join(addons, 'metamod')) && fs.existsSync(path.join(addons, 'counterstrikesharp', 'api'));
  if (!has || !atStart) {
    const zip = U.tmpPath('fw.zip'); const stage = U.tmpPath('fw');
    try {
      ctx.log('Downloading Metamod:Source...');
      await U.download(MM + (await U.fetchText(MM + 'mmsource-latest-windows')).trim(), zip); await U.extract(zip, stage);
      fs.cpSync(path.join(stage, 'addons'), addons, { recursive: true });
      fs.rmSync(stage, { recursive: true, force: true });
      const r = await U.githubLatest('roflmuffin/CounterStrikeSharp'); const a = r.assets.find((x) => /with-runtime-windows/i.test(x.name));
      if (!a) throw new Error('CounterStrikeSharp has no Windows download right now.');
      ctx.log(`Downloading CounterStrikeSharp ${r.tag}...`);
      await U.download(a.url, zip); await U.extract(zip, stage); api.place(inst, path.join(stage, 'addons'), 'addons');
    } finally { fs.rmSync(zip, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); }
  }
  // Game updates put Valve's gameinfo.gi back, so the line that loads Metamod is checked on every start.
  const gi = api.game(inst, 'gameinfo.gi'); const txt = fs.readFileSync(gi, 'utf8');
  if (!/^\s*Game\s+csgo\/addons\/metamod\s*$/m.test(txt)) {
    const out = txt.replace(/^([ \t]*)Game_LowViolence[^\r\n]*(\r?\n)/m, (m, sp, nl) => `${m}${sp}Game\tcsgo/addons/metamod${nl}`);
    if (out === txt) throw new Error("Couldn't add Metamod to gameinfo.gi. Click Update files and try again.");
    fs.writeFileSync(gi, out);
  }
  if (!fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'vcruntime140_1.dll'))) ctx.log("Plugins need Microsoft's Visual C++ Redistributable, which this PC doesn't have. Install it once from https://aka.ms/vs/17/release/vc_redist.x64.exe", 'err');
}

const D_FLAVORS = [
  { id: 'vanilla', name: 'Standard', description: "Valve's own modes: Competitive, Casual, Wingman, Deathmatch, Arms Race. Workshop maps work too.", content: 'maps' },
  { id: 'modded', name: 'Modded', description: 'Adds plugins and community modes: Retakes, 1v1 Arenas, GunGame, Practice, Surf, Bunnyhop.', content: 'plugins' },
];

module.exports = sourceGame({
  id: 'cs2', name: 'Counter-Strike 2', letter: 'CS', color: '#e8a33d', steamIcon: 730, app: 730, tokenApp: 730, tokenNeeded: true, workshopApp: 730, workshopTags: ['Cs2', 'Map'],
  description: "Counter-Strike 2 dedicated server: Valve's own modes, or community modes like Retakes, 1v1 Arenas and Surf.",
  howto: 'In Counter-Strike 2: turn on the developer console in Settings → Game, press ~, type connect and the address, then Enter.',
  connect: true,
  dir: 'game/csgo', cwd: 'game/bin/win64', exe: () => 'game/bin/win64/cs2.exe', maxArg: '-maxplayers', maxPlayersLimit: 64, defaultPlayers: 10, defaultMap: 'de_dust2', runBudgetGB: 6, updateOnStart: true, viaLog: true, logFile: (inst) => (inst.flavor === 'modded' ? 'addons/metamod/console.log' : 'console.log'), sizeNote: 'about 70 GB',
  flavors: () => { const m = mine(); return [...D_FLAVORS, { ...STEAM, ...(m ? { noDownload: true, folder: m.root } : { missing: 'Counter-Strike 2 isn\'t installed in Steam on this PC.' }) }]; },
  borrows: (inst) => inst.flavor === 'steam',
  touches: () => ['game/bin/win64/steam_appid.txt'],
  root: (inst) => (inst.flavor === 'steam' ? (mine() || {}).root || null : null),
  checkCopy() {
    const m = mine(); if (!m) throw new Error("Can't find Counter-Strike 2 on this PC. Install it in Steam, or make a server that downloads its own copy.");
    if (!m.ready) throw new Error('Steam is still downloading or updating Counter-Strike 2. Let it finish, then try again.');
  },
  modFlavor: 'modded', framework,
  modes: [
    { id: 'competitive', name: 'Competitive', description: '5v5 bomb and hostage maps with full matches.', type: [0, 1], map: 'de_dust2', players: 10 },
    { id: 'casual', name: 'Casual', description: 'Relaxed bomb maps for bigger groups.', type: [0, 0], map: 'de_dust2', players: 20 },
    { id: 'wingman', name: 'Wingman', description: '2v2 on one bomb site.', type: [0, 2], map: 'de_overpass', players: 4 },
    { id: 'deathmatch', name: 'Deathmatch', description: 'Instant respawns, most points wins.', type: [1, 2], map: 'de_dust2', players: 16 },
    { id: 'armsrace', name: 'Arms Race', description: 'A new weapon for every kill.', type: [1, 0], map: 'ar_shoots', players: 16 },
    { id: 'retakes', name: 'Retakes', description: 'The bomb is down. One team holds the site, the other takes it back.', modded: true, type: [0, 0], map: 'de_mirage', players: 9, plugins: ['retakes'] },
    { id: 'arenas', name: '1v1 Arenas', description: 'Everyone duels in their own arena. Winners move up.', modded: true, type: [0, 0], map: 'ws:3452445755', players: 16, plugins: ['arenas'] },
    { id: 'gungame', name: 'GunGame', description: 'The classic weapon ladder, with its own rules and sounds.', modded: true, type: [0, 0], map: 'ar_shoots', players: 20, plugins: ['gungame'] },
    { id: 'ffadm', name: 'Custom Deathmatch', description: 'Deathmatch with weapon menus and modes you can edit.', modded: true, type: [1, 2], map: 'de_mirage', players: 20, plugins: ['deathmatch'] },
    { id: 'practice', name: 'Practice & pugs', description: 'Throw practice grenades or play organised matches with ready-up.', modded: true, type: [0, 1], map: 'de_mirage', players: 12, plugins: ['matchzy'] },
    { id: 'surf', name: 'Surf', description: 'Slide along ramps. Movement settings and a surf map are set up.', modded: true, type: [3, 0], map: 'ws:3073875025', players: 24, cvars: { ...MOVE, sv_airaccelerate: '150' } },
    { id: 'bhop', name: 'Bunnyhop', description: 'Hold jump to keep hopping. Movement settings and a bhop map are set up.', modded: true, type: [3, 0], map: 'ws:3088973190', players: 24, cvars: MOVE },
  ],
  plugins: {
    retakes: { name: 'Retakes', repo: 'B3none/cs2-retakes', asset: /^RetakesPlugin-[\d.]+\.zip$/, description: 'Retake the bomb site. Comes with spawns for the main maps.', config: 'RetakesPlugin' },
    arenas: { name: 'K4 Arenas', repo: 'K4ryuu/K4-Arenas', asset: /^K4-Arenas\.zip$/, description: '1v1 duels in separate arenas, with ranks and rounds.', config: 'K4-Arenas' },
    gungame: { name: 'GunGame', repo: 'ssypchenko/cs2-gungame', asset: /\.zip$/, description: 'Weapon ladder with levels, handicaps and warmup.', config: 'gungame' },
    deathmatch: { name: 'Deathmatch', repo: 'NockyCZ/CS2-Deathmatch', asset: /\.zip$/, description: 'Deathmatch with custom modes, weapon menus and spawns.', config: 'Deathmatch' },
    matchzy: { name: 'MatchZy', repo: 'shobhit-pathak/MatchZy', asset: /^MatchZy-[\d.]+\.zip$/, description: 'Practice mode, pugs and full matches with ready-up, pauses and knife rounds.', config: 'MatchZy' },
    instadefuse: { name: 'Instant defuse', repo: 'B3none/cs2-instadefuse', asset: /\.zip$/, description: 'Defuse instantly when nobody is left to stop you. Goes well with Retakes.' },
  },
  settings: [
    { key: 'hostname', label: 'Server name', type: 'text', def: (i) => i.name, quick: true },
    { key: 'sv_password', label: 'Join password', type: 'text', def: '', quick: true, help: 'Leave empty to let anyone join.' },
    { key: 'bot_quota', label: 'Bots', type: 'num', def: 0, min: 0, max: 32, quick: true },
    { key: 'bot_difficulty', label: 'Bot difficulty', type: 'select', def: '2', options: ['0', '1', '2', '3'], optionLabels: ['Easy', 'Normal', 'Hard', 'Expert'], quick: true },
    { key: 'bot_quota_mode', label: 'How bots fill in', type: 'select', def: 'fill', options: ['fill', 'normal', 'match'], optionLabels: ['Leave as people join', 'Always this many', 'This many per player'] },
    { key: 'mp_friendlyfire', label: 'Friendly fire', type: 'bool', def: false },
    { key: 'mp_autoteambalance', label: 'Balance teams automatically', type: 'bool', def: true },
    { key: 'mp_autokick', label: 'Kick idle players and team killers', type: 'bool', def: false },
    { key: 'sv_alltalk', label: 'Everyone hears everyone', type: 'bool', def: false },
    { key: 'sv_cheats', label: 'Allow cheat commands', type: 'bool', def: false, help: 'For practice. Lets everyone use commands like noclip.' },
  ],
  cfgFiles: () => ['server.cfg', ...['competitive', 'casual', 'competitive2v2', 'deathmatch', 'armsrace', 'custom'].map((m) => `gamemode_${m}_server.cfg`)],
  args: (inst, m) => ['-dedicated', '-usercon', '+game_type', String(m.type[0]), '+game_mode', String(m.type[1])],
  // host_workshop_map only works once the server is up, so a normal map loads first and the Workshop map is named for afterwards.
  bootMap: (map) => (map.startsWith('ws:') ? ['+map', 'de_dust2', '+host_workshop_map', map.slice(3)] : ['+map', map]),
  workshopMap: (id) => ['host_workshop_map', id],
  mapFile: /\.vpk$/i, hideMap: /(_vanity|^workshop_preview.*|^graphics_settings|^lobby_.*)\.vpk$/i,
  parseStatus(txt) {
    const L = txt.split(/\r?\n/).map((l) => l.replace(/^\d\d\/\d\d \d\d:\d\d:\d\d (\[\w+\] ?)?/, '')); const players = []; let on = false;
    for (const l of L) {
      if (/^-+players-+/.test(l)) { on = true; continue; } if (/^#end/.test(l)) on = false; if (!on) continue;
      const m = l.match(/^\s*(\d+)\s+(\S+)\s+(\d+)\s+\d+\s+(\w+)\s+.*?'(.*)'\s*$/); if (m && m[2] !== 'BOT' && m[1] !== '65535') players.push({ id: m[1], name: m[5], ping: Number(m[3]), time: m[2] });
    }
    const all = L.join('\n');
    return { players, map: (all.match(/\[1: (\S+) \| main lump/) || [])[1], version: (all.match(/^version\s*:\s*([\d.]+)/m) || [])[1] };
  },
  // The status check BSSU makes every few seconds would otherwise fill the console.
  skipLine: (l) => /^(-{50,}|Encountered accessviolation\.|Wrote minidump to .*)$/.test(l) || /^\S+ \S+ (\[Server\] (source|hostname|spawn|version|steamid|udp\/ip|os\/type|players)\s+:|\[Server\] (loaded spawngroup|-+(spawngroups|players)-+|\s+id\s+time|#end|\s+\d+\s+\S+\s+\d+\s+\d+\s+\w+\s)|\[EngineServiceManager\] (-+ Status|@ Current)|Client:\s+Disconnected$|autokick is disabled for )/.test(l),
  banCmd: (n) => `banid 0 ${n}; kickid ${n}`,
  quickCommands: [{ label: 'Status', cmd: 'status' }, { label: 'Restart round', cmd: 'mp_restartgame 1' }, { label: 'End warmup', cmd: 'mp_warmup_end' }, { label: 'Add bot', cmd: 'bot_add' }, { label: 'Kick bots', cmd: 'bot_kick' }],
  help: ['status', 'say <message>', 'map <name> / host_workshop_map <id>', 'kickid <id>', 'mp_restartgame 1', 'mp_warmup_end', 'bot_add / bot_kick', 'mp_pause_match / mp_unpause_match', 'css_plugins list (modded servers)', 'meta list (modded servers)'],
  // CounterStrikeSharp only writes plugin problems to its own log file, so pass them on to the console for the first minute.
  beforeLaunch(inst, ctx, api) {
    // With plugins, CS2 trips over itself after it has already shut down, and leaves a crash file every time.
    if (inst.flavor === 'steam') return;
    const bin = path.join(inst.dir, 'game', 'bin', 'win64'); for (const f of fs.readdirSync(bin)) if (/\.mdmp$/i.test(f)) fs.rmSync(path.join(bin, f), { force: true });
    if (inst.flavor !== 'modded') return; const dir = api.game(inst, 'addons', 'counterstrikesharp', 'logs');
    const names = () => { try { return fs.readdirSync(dir).filter((f) => /^log-all\d+\.txt$/.test(f)); } catch { return []; } };
    const size = (f) => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } }; const at = new Map(names().map((f) => [f, size(f)])); const said = new Set(); let n = 0;
    const t = setInterval(() => {
      if (++n >= 30) clearInterval(t);
      for (const f of names()) {
        const from = at.get(f) || 0; if (size(f) <= from) continue; let text; try { text = fs.readFileSync(path.join(dir, f)).subarray(from).toString('utf8'); } catch { continue; }
        for (const m of text.matchAll(/Failed to load plugin from .*[\\/]([^\\/\r\n]+)\.dll/g)) if (!said.has(m[1])) { said.add(m[1]); ctx.log(`The plugin "${m[1]}" didn't load. It's probably made for an older version of Counter-Strike 2. Look for an update, or turn it off.`, 'err'); }
      }
    }, 2000); t.unref();
  },
  frameDir: 'addons/counterstrikesharp', dllFolder: true, accept: '.zip,.dll,.vpk',
  contentLabel: (inst) => (inst.flavor === 'modded' ? 'Plugins & maps' : 'Workshop maps'),
  vanillaBanner: 'This is a Standard server, so it can only add Workshop maps. Make a Modded server to use plugins and community modes.',
  fileHint: 'Use CounterStrikeSharp plugins (.zip or .dll).',
  single: (ext, name) => (ext === '.dll' ? `addons/counterstrikesharp/plugins/${name}` : ext === '.vpk' ? 'maps' : null),
  githubQuery: 'topic:counterstrikesharp', githubNote: 'CounterStrikeSharp plugins. These are not checked by BSSU, so read the project page first.',
  workshopSource: { id: 'workshop', name: 'Workshop maps', description: 'Adds a map. Then make it active under Maps.', sorts: require('../lib/workshop').SORTS,
    filters: [{ id: 'tag', name: 'Mode', options: ['Classic', 'Deathmatch', 'Armsrace', 'Wingman', 'Custom'].map((t) => ({ id: t, name: t })) }] },
  configDirs: ['addons/counterstrikesharp/configs/plugins', 'cfg/MatchZy', 'cfg/gungame', 'cfg/cs2-retakes'],
});
