// Team Fortress 2: the official modes, or a modded server (Metamod:Source + SourceMod) with community modes ready to pick.
// Everything shared with Garry's Mod and CS2 (start, stop, maps, settings, plugins) is in lib/source.js.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('../lib/util');
const sourceGame = require('../lib/source');

const SM = 'https://sm.alliedmods.net/smdrop/1.12/', MM = 'https://mms.alliedmods.net/mmsdrop/1.12/';
async function framework(inst, ctx, api, atStart) {
  const addons = api.game(inst, 'addons');
  if (fs.existsSync(path.join(addons, 'sourcemod', 'bin')) && fs.existsSync(path.join(addons, 'metamod')) && atStart) return;
  for (const [name, base, latest] of [['Metamod:Source', MM, 'mmsource-latest-windows'], ['SourceMod', SM, 'sourcemod-latest-windows']]) {
    const zip = U.tmpPath('fw.zip'); const stage = U.tmpPath('fw');
    try {
      ctx.log(`Downloading ${name}...`);
      await U.download(base + (await U.fetchText(base + latest)).trim(), zip); await U.extract(zip, stage);
      for (const d of fs.readdirSync(stage)) if (fs.statSync(path.join(stage, d)).isDirectory()) api.place(inst, path.join(stage, d), d);
    } finally { fs.rmSync(zip, { force: true }); fs.rmSync(stage, { recursive: true, force: true }); }
  }
}
// Plugins that come as loose files: compiled plugin, game data, everything else is skipped.
const smFile = (n) => (/\.smx$/i.test(n) ? 'addons/sourcemod/plugins' : /\.txt$/i.test(n) ? 'addons/sourcemod/gamedata' : null);
const stock = (id, name, description, map, prefix, extra = {}) => ({ id, name, description, map, prefix, players: 24, ...extra });

const { steam3 } = require('../lib/access');
module.exports = sourceGame({
  steamIdForm: steam3,
  id: 'tf2', name: 'Team Fortress 2', letter: 'TF', color: '#cf6a3a', steamIcon: 440, app: 232250, tokenApp: 440, tokenNeeded: false, workshopApp: 440,
  description: 'Team Fortress 2 dedicated server: every official mode, or community modes like Dodgeball, Deathrun and Prop Hunt.',
  howto: 'In Team Fortress 2: turn on the developer console in Options → Keyboard → Advanced, press ~, type connect and the address, then Enter.',
  connect: true,
  dir: 'tf', exe: (inst) => (inst.flavor === 'modded' ? 'srcds.exe' : 'srcds_win64.exe'), maxPlayersLimit: 100, defaultPlayers: 24, defaultMap: 'ctf_2fort', runBudgetGB: 4, updateOnStart: true, sizeNote: 'about 15 GB',
  flavors: [
    { id: 'vanilla', name: 'Standard', description: 'All official modes: Capture the Flag, Payload, King of the Hill, Mann vs. Machine, Versus Saxton Hale, Zombie Infection and more.', content: 'maps' },
    { id: 'modded', name: 'Modded', description: 'Adds SourceMod plugins, admin commands and community modes: Dodgeball, Deathrun, Prop Hunt, Deathmatch.', content: 'plugins' },
  ],
  modFlavor: 'modded', framework,
  modes: [
    stock('ctf', 'Capture the Flag', 'Steal the other team\'s briefcase. Starts on 2Fort.', 'ctf_2fort', 'ctf_'),
    stock('koth', 'King of the Hill', 'Hold the middle point.', 'koth_viaduct', 'koth_'),
    stock('payload', 'Payload', 'Push the cart, or stop it.', 'pl_upward', 'pl_'),
    stock('payloadrace', 'Payload Race', 'Both teams push a cart.', 'plr_hightower', 'plr_'),
    stock('cp', 'Control Points', 'Take and hold points.', 'cp_dustbowl', 'cp_'),
    stock('mvm', 'Mann vs. Machine', 'Six players against waves of robots.', 'mvm_decoy', 'mvm_', { players: 32, slots: 32 }),
    stock('vsh', 'Versus Saxton Hale', 'Everyone against one giant boss.', 'vsh_distillery', 'vsh_', { players: 32 }),
    stock('zombie', 'Zombie Infection', 'Survive, or join the zombies.', 'zi_murky', 'zi_', { players: 32 }),
    stock('arena', 'Arena', 'One life each round.', 'arena_well', 'arena_', { cvars: { tf_gamemode_arena: '1' } }),
    stock('medieval', 'Medieval', 'Swords, bows and shields only.', 'cp_degrootkeep', 'cp_degrootkeep', { cvars: { tf_medieval: '1' } }),
    stock('passtime', 'PASS Time', 'Score with the ball.', 'pass_brickyard', 'pass_'),
    stock('dodgeball', 'Dodgeball', 'Pyros reflect homing rockets back at each other.', 'ws:776719508', null, { modded: true, plugins: ['dodgeball'] }),
    stock('deathrun', 'Deathrun', 'One player sets off traps, the rest run for it.', 'ws:739303996', null, { modded: true, plugins: ['deathrun'], players: 32 }),
    stock('prophunt', 'Prop Hunt', 'Hide as an object while the other team hunts you.', 'arena_sawmill', 'arena_', { modded: true, plugins: ['prophunt'], cvars: { tf_gamemode_arena: '1' } }),
    stock('dm', 'Deathmatch', 'Fast respawns and random spawn points to practise aim.', 'cp_badlands', null, { modded: true, plugins: ['soap'] }),
  ],
  plugins: {
    econ: { name: 'TF2 Econ Data', repo: 'nosoop/SM-TFEconData', assets: [/\.smx$/, /\.txt$/], to: smFile, library: true, description: 'Needed by other plugins.' },
    attributes: { name: 'TF2 Attributes', repo: 'FlaminSarge/tf2attributes', assets: [/\.smx$/], to: smFile,
      // The project updates this file within hours of a TF2 update, long before its next release.
      also: [{ name: 'tf2.attributes.txt', url: 'https://raw.githubusercontent.com/FlaminSarge/tf2attributes/master/gamedata/tf2.attributes.txt' }], library: true, description: 'Needed by other plugins.' },
    utils: { name: 'TF2 Utils', repo: 'nosoop/SM-TFUtils', assets: [/\.smx$/, /\.txt$/], to: smFile, library: true, description: 'Needed by other plugins.' },
    items: { name: 'TF2 Items', page: 'https://github.com/asherkin/TF2Items', library: true, description: 'Needed by other plugins.', url: async () => {
      const html = await U.fetchText('https://builds.limetech.io/?p=tf2items'); const f = (html.match(/files\/(tf2items-[\w.-]+-windows\.zip)/) || [])[1]; if (!f) throw new Error('TF2 Items has no Windows download right now.');
      return { url: `https://builds.limetech.io/files/${f}`, name: f, version: (f.match(/tf2items-(.+)-windows/) || [])[1] }; } },
    staticprops: { name: 'StaticProps', repo: 'sigsegv-mvm/StaticProps', asset: /\.7z$/, library: true, description: 'Needed by Prop Hunt.' },
    dodgeball: { name: 'Dodgeball', repo: 'Silorak/TF2-Dodgeball-Modified', asset: /\.zip$/, needs: ['attributes'], description: 'Homing rockets to reflect. Speeds and rockets can be edited.', config: 'dodgeball' },
    deathrun: { name: 'Deathrun', repo: 'Mikusch/deathrun', asset: /\.zip$/, needs: ['items', 'econ', 'attributes', 'utils'], description: 'Picks the activator and sets up runners on deathrun maps.', config: 'deathrun' },
    prophunt: { name: 'Prop Hunt', repo: 'Mikusch/PropHunt', asset: /\.zip$/, needs: ['items', 'econ', 'attributes', 'utils', 'staticprops'], description: 'Works on almost any arena map.', config: 'prophunt' },
    soap: { name: 'SOAP Deathmatch', repo: 'sapphonie/SOAP-TF2DM', asset: /\.zip$/, description: 'Fast respawns, health on kill and spawn points for competitive maps.', config: 'soap' },
  },
  settings: [
    { key: 'hostname', label: 'Server name', type: 'text', def: (i) => i.name, quick: true },
    { key: 'sv_password', label: 'Join password', type: 'text', def: '', quick: true, help: 'Leave empty to let anyone join.' },
    { key: 'tf_bot_quota', label: 'Bots', type: 'num', def: 0, min: 0, max: 32, quick: true, help: 'Bots know the official maps. Custom maps may have no paths for them.' },
    { key: 'tf_bot_quota_mode', label: 'How bots fill in', type: 'select', def: 'fill', options: ['fill', 'normal', 'match'], optionLabels: ['Leave as people join', 'Always this many', 'This many per player'] },
    { key: 'tf_bot_difficulty', label: 'Bot difficulty', type: 'select', def: '1', options: ['0', '1', '2', '3'], optionLabels: ['Easy', 'Normal', 'Hard', 'Expert'] },
    { key: 'mp_timelimit', label: 'Minutes per map', type: 'num', def: 30, min: 0, max: 600, quick: true, help: '0 means no limit.' },
    { key: 'mp_winlimit', label: 'Wins to change map', type: 'num', def: 0, min: 0, max: 100, help: '0 means no limit.' },
    { key: 'mp_autoteambalance', label: 'Balance teams automatically', type: 'bool', def: true },
    { key: 'mp_disable_respawn_times', label: 'Instant respawn', type: 'bool', def: false, quick: true },
    { key: 'tf_weapon_criticals', label: 'Random critical hits', type: 'bool', def: true, quick: true },
    { key: 'tf_use_fixed_weaponspreads', label: 'Fixed shotgun spread', type: 'bool', def: false },
    { key: 'mp_friendlyfire', label: 'Friendly fire', type: 'bool', def: false },
    { key: 'sv_alltalk', label: 'Everyone hears everyone', type: 'bool', def: false },
    { key: 'sv_gravity', label: 'Gravity', type: 'num', def: 800, min: -2000, max: 5000, ok: [400, 800], help: 'Normal is 800.' },
    { key: 'sv_cheats', label: 'Allow cheat commands', type: 'bool', def: false },
  ],
  cfgFiles: () => ['server.cfg'],
  // When a map ends, stay in the chosen mode instead of wandering through every map in the game.
  async beforeLaunch(inst, ctx, api) {
    const m = api.modeOf(inst); const maps = m.prefix ? api.allMaps(inst).map((x) => x.id).filter((x) => x.startsWith(m.prefix)) : []; const cur = api.currentMap(inst); const id = cur.startsWith('ws:') ? `workshop/${cur.slice(3)}` : cur;
    fs.writeFileSync(api.game(inst, 'cfg', 'bssu_maps.txt'), [...new Set([id, ...maps])].join('\r\n') + '\r\n');
    fs.appendFileSync(api.game(inst, 'cfg', 'bssu.cfg'), 'mapcyclefile "bssu_maps.txt"\r\n');
  },
  args: () => ['-console', '-game', 'tf'],
  workshopMap: (id) => ['map', `workshop/${id}`],
  mapFile: /\.bsp$/i, hideMap: /^(background01|itemtest|workshop)\b/i,
  quickCommands: [{ label: 'Status', cmd: 'status' }, { label: 'Restart round', cmd: 'mp_restartgame 1' }, { label: 'Scramble teams', cmd: 'mp_scrambleteams' }, { label: 'Kick bots', cmd: 'tf_bot_kick all' }],
  help: ['status', 'say <message>', 'changelevel <map>', 'kickid <id>', 'mp_restartgame 1', 'mp_scrambleteams', 'tf_bot_add / tf_bot_kick all', 'sm plugins list (modded servers)', 'sm_slay / sm_kick / sm_ban (modded servers)'],
  frameDir: 'addons/sourcemod', accept: '.zip,.7z,.smx,.bsp',
  contentLabel: (inst) => (inst.flavor === 'modded' ? 'Plugins & maps' : 'Workshop maps'),
  vanillaBanner: 'This is a Standard server, so it can only add Workshop maps. Make a Modded server to use plugins and community modes.',
  fileHint: 'Use SourceMod plugins (.smx or .zip) or maps (.bsp).',
  single: (ext) => ({ '.smx': 'addons/sourcemod/plugins', '.bsp': 'maps' }[ext] || null),
  githubQuery: 'tf2 topic:sourcemod', githubNote: 'SourceMod plugins for TF2. These are not checked by BSSU, so read the project page first.',
  workshopSource: { id: 'workshop', name: 'Workshop maps', description: 'Adds a map. Then make it active under Maps.', sorts: require('../lib/workshop').SORTS },
  configDirs: ['addons/sourcemod/configs', 'cfg/sourcemod'],
  looseDirs: () => [{ dir: 'addons/sourcemod/plugins', test: /^(?!(admin|anti|ban|base|client|fun|next|player|reserved|sound)).*\.smx$/i }],
});
