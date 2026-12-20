// Garry's Mod: Sandbox and TTT come with the game, the other modes are fetched from the Steam Workshop when they're picked.
// Everything shared with CS2 and TF2 (start, stop, maps, settings) is in lib/source.js.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('../lib/util');
const C = require('../lib/content');
const W = require('../lib/workshop');
const sourceGame = require('../lib/source');

const APP = 4000;
// Workshop addons are unpacked into garrysmod/addons (the server ignores packed .gma files there). A small script tells players' games to fetch the same ones from Steam.
async function installWorkshop(inst, id, ctx, api, extra = {}, seen = new Set()) {
  id = String(id); if (seen.has(id)) return C.find(inst, `workshop-${id}`); seen.add(id);
  const [d] = await W.details([id]); if (!d || Number(d.consumer_app_id) !== APP) throw new Error("That isn't a Garry's Mod Workshop item.");
  const kids = await W.children(id).catch(() => []);
  if (!Number(d.file_size) && kids.length) { // a collection: install everything in it
    ctx.log(`"${d.title}" is a collection of ${kids.length} addons.`); let ok = 0;
    for (const k of kids) { try { await installWorkshop(inst, k, ctx, api, extra, seen); ok++; } catch (e) { ctx.log(`Skipped one addon: ${e.message}`, 'err'); } }
    if (!ok) throw new Error('None of the addons in that collection could be installed.'); return { id: `collection-${id}`, name: d.title };
  }
  const c = W.card(d); ctx.log(`Downloading "${c.name}" from the Steam Workshop...`);
  const file = path.join('garrysmod', 'addons', `bssu_${id}`); fs.rmSync(path.join(inst.dir, file), { recursive: true, force: true });
  const info = await W.withItem(APP, id, ctx.log, (root, files) => { const f = files.find((x) => /\.(gma|bin)$/i.test(x)); if (!f) throw new Error("This item isn't a normal addon."); return sourceGame.unpackGma(path.join(root, f), path.join(inst.dir, file)); });
  const tags = (d.tags || []).map((t) => String(t.tag).toLowerCase()); const kind = info.gamemodes.length ? 'gamemode' : info.maps.length ? 'map' : 'addon';
  const it = C.add(inst, { id: `workshop-${id}`, name: c.name, description: c.description, icon: c.icon, url: c.url, source: 'workshop', kind, files: [file], tags: [kind, ...tags.slice(0, 3)], workshopId: id, gamemodes: info.gamemodes, maps: info.maps, ...extra });
  for (const k of kids) if (!C.find(inst, `workshop-${k}`)) { try { ctx.log('It needs another addon. Getting that too...'); await installWorkshop(inst, k, ctx, api, extra, seen); } catch (e) { ctx.log(`Skipped a needed addon: ${e.message}`, 'err'); } }
  writeDownloads(inst, api); return it;
}
function writeDownloads(inst, api) {
  const ids = C.list(inst).filter((i) => i.workshopId && i.enabled).map((i) => i.workshopId); const f = api.game(inst, 'lua', 'autorun', 'server', 'bssu_workshop.lua');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `-- Written by BSSU: players get these Workshop addons from Steam when they join.\n${ids.map((i) => `resource.AddWorkshop("${i}")`).join('\n')}\n`);
}
const M = (id, name, description, map, extra = {}) => ({ id, name, description, map, players: 16, ...extra });

const { steam2 } = require('../lib/access');
module.exports = sourceGame({
  steamIdForm: steam2,
  id: 'gmod', name: "Garry's Mod", letter: 'G', color: '#3fa7ff', steamIcon: 4000, app: 4020, tokenApp: 4000, tokenNeeded: false, workshopApp: APP,
  description: "Garry's Mod dedicated server with TTT, Prop Hunt, DarkRP, Murder and more ready to pick, plus the whole Steam Workshop.",
  howto: "In Garry's Mod: press ~ to open the console, type connect and the address, then Enter.",
  connect: true,
  dir: 'garrysmod', exe: () => 'srcds_win64.exe', maxPlayersLimit: 128, defaultPlayers: 16, defaultMap: 'gm_construct', runBudgetGB: 4, backup: 'data', sizeNote: 'about 7 GB',
  flavors: [{ id: 'gmod', name: "Garry's Mod", description: 'Official server. Any gamemode, any addon.', content: 'addons' }],
  modes: [
    M('sandbox', 'Sandbox', 'Build anything. The classic.', 'gm_construct', { gm: 'sandbox' }),
    M('ttt', 'Trouble in Terrorist Town', 'Find the traitors before they get everyone.', 'ttt_minecraft_b5', { gm: 'terrortown', items: ['159321088'] }),
    M('prophunt', 'Prop Hunt', 'Hide as an object while the hunters look for you.', 'ph_fancyhouse', { gm: 'prop_hunt', items: ['2176546751', '375116509'] }),
    M('murder', 'Murder', 'One murderer, one gun, everyone else is a suspect.', 'mu_abandoned', { gm: 'murder', items: ['187073946', '262374517'] }),
    M('darkrp', 'DarkRP', 'Roleplay a city with jobs, money and crime.', 'rp_downtown_v4c_v2', { gm: 'darkrp', items: ['248302805', '110286060'], players: 32 }),
    M('deathrun', 'Deathrun', 'Run past the traps while Death sets them off.', 'deathrun_iceworld_v2fix', { gm: 'deathrun', items: ['723130310', '500359219', '215954623'], players: 24 }),
    M('zombies', 'Zombie Survival', 'Hold out, or join the horde.', 'gm_1950s_town', { gm: 'zombiesurvival', items: ['105462463', '430895178'], players: 24 }),
    M('guesswho', 'Guess Who', 'Blend in with the crowd.', 'ttt_minecraft_b5', { gm: 'guesswho', items: ['480998235', '159321088'] }),
    M('hideandseek', 'Hide and Seek', 'Run, hide and tag.', 'ttt_minecraft_b5', { gm: 'hideandseek', items: ['266512527', '159321088'] }),
  ],
  // Gamemodes the user installed from the Workshop can be picked too.
  extraModes: (inst) => { const known = new Set(['base', 'sandbox', 'terrortown', 'prop_hunt', 'murder', 'darkrp', 'deathrun', 'zombiesurvival', 'guesswho', 'hideandseek', 'base_phx']);
    return C.list(inst).filter((i) => i.enabled).flatMap((i) => (i.gamemodes || []).filter((g) => !known.has(g)).map((g) => ({ id: `gm-${g}`, name: i.name, description: 'From the Workshop.', gm: g }))); },
  async applyMode(inst, m, ctx, api) {
    const need = new Set(m.items || []);
    for (const it of C.list(inst)) if (it.byMode && it.workshopId && it.enabled !== need.has(it.workshopId)) C.setEnabled(inst, it.id, need.has(it.workshopId));
    for (const id of need) { const it = C.find(inst, `workshop-${id}`); if (!it) await installWorkshop(inst, id, ctx, api, { byMode: true }); else if (!it.enabled) C.setEnabled(inst, it.id, true); }
    writeDownloads(inst, api);
  },
  contentChanged: (inst, api) => writeDownloads(inst, api),
  installWorkshop,
  async addMap(inst, id, ctx, api) { const it = await installWorkshop(inst, id, ctx, api); const m = (it.maps || [])[0]; if (!m) return { id: it.id, note: `"${it.name}" was installed, but it has no map in it.` }; return { id: m, note: 'Pick "Make active" to play it.' }; },
  plugins: {},
  settings: [
    { key: 'hostname', label: 'Server name', type: 'text', def: (i) => i.name, quick: true },
    { key: 'sv_password', label: 'Join password', type: 'text', def: '', quick: true, help: 'Leave empty to let anyone join.' },
    { key: 'sbox_noclip', label: 'Allow flying (noclip)', type: 'bool', def: false, quick: true, group: 'Sandbox' },
    { key: 'sbox_godmode', label: 'Nobody takes damage', type: 'bool', def: false, quick: true, group: 'Sandbox' },
    { key: 'sbox_playershurtplayers', label: 'Players can hurt each other', type: 'bool', def: true, group: 'Sandbox' },
    ...[['props', 'Props', 200], ['ragdolls', 'Ragdolls', 10], ['vehicles', 'Vehicles', 6], ['effects', 'Effects', 200], ['balloons', 'Balloons', 100], ['npcs', 'NPCs', 10], ['dynamite', 'Dynamite', 10], ['lamps', 'Lamps', 3], ['lights', 'Lights', 5], ['wheels', 'Wheels', 50], ['thrusters', 'Thrusters', 50], ['hoverballs', 'Hoverballs', 50], ['buttons', 'Buttons', 50], ['emitters', 'Emitters', 20], ['sents', 'Entities', 100]]
      .map(([k, n, d]) => ({ key: `sbox_max${k}`, label: `${n} per player`, type: 'num', def: d, min: 0, max: 10000, group: 'Sandbox' })),
    { key: 'ttt_round_limit', label: 'Rounds per map', type: 'num', def: 6, min: 1, max: 100, group: 'Trouble in Terrorist Town', onlyIn: 'terrortown' },
    { key: 'ttt_roundtime_minutes', label: 'Minutes per round', type: 'num', def: 10, min: 1, max: 120, group: 'Trouble in Terrorist Town', onlyIn: 'terrortown' },
    { key: 'ttt_traitor_pct', label: 'Share of traitors (0.25 = 1 in 4)', type: 'num', def: 0.25, min: 0.05, max: 1, group: 'Trouble in Terrorist Town', onlyIn: 'terrortown' },
    { key: 'ttt_minimum_players', label: 'Players needed to start', type: 'num', def: 2, min: 1, max: 64, group: 'Trouble in Terrorist Town', onlyIn: 'terrortown' },
    { key: 'sv_alltalk', label: 'Voice chat', type: 'select', def: '0', options: ['0', '1', '2', '3'], optionLabels: ['Team only, nearby', 'Everyone', 'Team, with 3D sound', 'Everyone, with 3D sound'] },
    { key: 'sv_gravity', label: 'Gravity', type: 'num', def: 600, min: -2000, max: 5000, ok: [300, 800], help: 'Normal is 600.' },
    { key: 'sv_allowcslua', label: "Let players run their own scripts", type: 'bool', def: false, help: 'Off is safer.' },
    { key: 'sv_cheats', label: 'Allow cheat commands', type: 'bool', def: false },
  ],
  cfgFiles: () => ['server.cfg'],
  args: (inst, m) => ['-console', '-game', 'garrysmod', '+gamemode', m.gm],
  workshopMap: (id) => ['map', id], mapFile: /\.bsp$/i, hideMap: /^background/i,
  quickCommands: [{ label: 'Status', cmd: 'status' }, { label: 'Clean up props', cmd: 'gmod_admin_cleanup' }, { label: 'Restart map', cmd: 'changelevel_restart' }],
  help: ['status', 'say <message>', 'changelevel <map>', 'kickid <id> [reason]', 'gmod_admin_cleanup', 'ulx help (with the ULX addon)', 'lua_run <code>'],
  accept: '.gma,.zip,.bsp', contentLabel: 'Addons',
  fileHint: 'Use addons (.gma or .zip) or maps (.bsp).',
  // A zip with lua/, materials/ and so on at the top is one addon folder; a zip with addons/ or garrysmod/ in it is copied over as it is.
  findRoot: (dir, ents) => { const d = ents.filter((e) => e.isDirectory()).map((e) => e.name.toLowerCase()); return !d.includes('addons') && (d.includes('lua') || d.includes('gamemodes') || (d.includes('materials') && !d.includes('maps'))) ? { from: dir, to: path.join('addons', `bssu_${U.safeName(path.basename(dir)).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(-40)}`) } : null; },
  single: (ext) => ({ '.bsp': 'maps' }[ext] || null),
  async describeFile(inst, file, filename) {
    if (!/\.gma$/i.test(filename)) return {};
    const f = path.join('garrysmod', 'addons', `bssu_${U.safeName(filename.replace(/\.gma$/i, '')).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`);
    const info = await sourceGame.unpackGma(file, path.join(inst.dir, f)); return { files: [f], gamemodes: info.gamemodes, maps: info.maps, kind: info.gamemodes.length ? 'gamemode' : info.maps.length ? 'map' : 'addon' };
  },
  workshopSource: { id: 'workshop', name: 'Steam Workshop', description: 'Addons, gamemodes and maps. Paste a link or a collection, or search.', sorts: W.SORTS,
    filters: [{ id: 'tag', name: 'Type', options: [['Gamemode', 'Gamemodes'], ['map', 'Maps'], ['Weapon', 'Weapons'], ['tool', 'Tools'], ['Vehicle', 'Vehicles'], ['NPC', 'NPCs'], ['Model', 'Models'], ['Effects', 'Effects'], ['ServerContent', 'Server content']].map(([id, name]) => ({ id, name })) }] },
  configDirs: ['data', 'cfg'],
  looseDirs: () => [{ dir: 'addons', test: /\.gma$/i }],
});
