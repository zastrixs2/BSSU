// Shared by the three Valve-engine games (Counter-Strike 2, Garry's Mod, Team Fortress 2).
// A game file gives this a definition (Steam app, folders, game modes, settings, plugins) and gets a full BSSU game module back.
//
// How it runs: these servers refuse a piped keyboard, so they get their own hidden console (L.console), write their output to
// console.log (-condebug, followed through L.tail) and take commands over RCON on 127.0.0.1 with a random password.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const U = require('./util');
const C = require('./content');
const W = require('./workshop');
const R = require('./rcon');
const A = require('./access');

const GSLT = /^[A-Fa-f0-9]{32}$/;
const clean = (v) => String(v ?? '').replace(/["\r\n]/g, '').slice(0, 300);
const bindIp = () => process.env.BSSU_BIND || '0.0.0.0';
const maskToken = (t) => (t ? '••••' + t.slice(-4) : '');

module.exports = function sourceGame(D) {
  // The game files are in the server's own folder, or (D.root) in a copy the user installed with Steam. That copy is never changed
  // beyond one settings file, and deleting the server never touches it.
  const root = (inst) => (D.root && D.root(inst)) || inst.dir;
  const borrowed = (inst) => !!(D.root && D.root(inst) !== undefined && D.borrows && D.borrows(inst));
  const game = (inst, ...p) => path.join(root(inst), ...D.dir.split('/'), ...p);
  const rel = (inst, p) => path.relative(inst.dir, p);
  const modded = (inst) => !D.modFlavor || inst.flavor === D.modFlavor;
  const secrets = (inst) => { inst.secret = inst.secret || {}; if (!inst.secret.rcon) inst.secret.rcon = R.makePassword(); return inst.secret; };
  const modes = (inst) => [...D.modes.filter((m) => !m.modded || modded(inst)), ...(D.extraModes ? D.extraModes(inst) : [])];
  const modeOf = (inst) => modes(inst).find((m) => m.id === inst.mode) || modes(inst)[0];

  // ---- remote console
  async function rcon(inst, cmd, timeout) {
    const pw = secrets(inst).rcon;
    try { return await R.send(inst.port, pw, cmd, { timeout }); } catch (e) {
      // Some setups only listen on the network address, not on 127.0.0.1.
      if (!/isn't ready/.test(e.message)) throw e;
      for (const i of Object.values(os.networkInterfaces()).flat().filter((x) => x && x.family === 'IPv4' && !x.internal)) { try { return await R.send(inst.port, pw, cmd, { timeout, host: i.address }); } catch {} }
      throw e;
    }
  }
  // CS2 on Windows answers in its log instead of over the remote console, so read what was added there after the command.
  const logFile = (inst) => game(inst, D.logFile ? D.logFile(inst) : 'console.log');
  async function ask(inst, cmd, until) {
    if (!D.viaLog) return rcon(inst, cmd);
    const at = fs.existsSync(logFile(inst)) ? fs.statSync(logFile(inst)).size : 0; await rcon(inst, cmd);
    for (let i = 0, txt = ''; i < 20; i++) {
      const fd = fs.openSync(logFile(inst), 'r'); try { const n = fs.fstatSync(fd).size - at; const b = Buffer.alloc(Math.max(0, n)); fs.readSync(fd, b, 0, b.length, at); txt = b.toString('utf8'); } finally { fs.closeSync(fd); }
      if (until.test(txt) || i === 19) return txt; await U.sleep(100);
    }
  }
  const status = async (inst) => { const t = await ask(inst, 'status', /#end/); if (!/^.*(hostname|players)\s*:/m.test(t)) throw new Error("The server didn't answer yet."); return t; };
  const NOISE = /rcon from "[^"]*": command "(status|echo up)"|breakpad|SetMinidumpSteamID|^qhull precision error|Could not PreloadLibrary/i;
  const parseStatus = D.parseStatus || ((txt) => {
    const players = [...txt.matchAll(/^#\s*(\d+)\s+"(.*)"\s+(\S+)\s+([\d:]+)\s+(\d+)\s+\d+\s+(\w+)/gm)].filter((m) => m[3] !== 'BOT').map((m) => ({ id: m[1], name: m[2], steam: m[3], time: m[4], ping: Number(m[5]) }));
    return { players, map: (txt.match(/^map\s*:\s*(\S+)/m) || [])[1], version: (txt.match(/^version\s*:\s*([\d.]+)/m) || [])[1], bots: Number((txt.match(/(\d+) bots/) || [])[1]) || 0 };
  });

  // ---- maps: files that came with the game or an addon, plus Workshop maps the server fetches itself ("ws:<id>")
  function mapFiles(inst) {
    const d = game(inst, 'maps'); if (!fs.existsSync(d)) return [];
    return fs.readdirSync(d).filter((f) => D.mapFile.test(f) && !(D.hideMap && D.hideMap.test(f))).map((f) => f.replace(/\.\w+$/, ''));
  }
  const addonMaps = (inst) => C.list(inst).filter((i) => i.enabled).flatMap((i) => (i.maps || []).map((m) => ({ id: m, name: m, item: i.name })));
  const wsMaps = (inst) => C.list(inst).filter((i) => i.mapId).map((i) => ({ id: `ws:${i.mapId}`, name: i.name, workshop: true, modified: i.installedAt }));
  const allMaps = (inst) => [...wsMaps(inst), ...addonMaps(inst), ...mapFiles(inst).map((m) => ({ id: m, name: m }))];
  const currentMap = (inst) => inst.map || modeOf(inst).map || D.defaultMap;
  const mapCommand = (inst, map) => (map.startsWith('ws:') ? D.workshopMap(map.slice(3)) : ['map', map]);

  // ---- settings kept by BSSU, written to cfg/bssu.cfg on every start
  const value = (inst, f) => { const own = (inst.cvars || {})[f.key]; if (own !== undefined) return own; const m = (modeOf(inst).cvars || {})[f.key]; return m !== undefined ? m : typeof f.def === 'function' ? f.def(inst) : f.def; };
  const asText = (f, v) => (f.type === 'bool' ? (v === true || v === '1' || v === 1 ? '1' : '0') : clean(v));
  const ownCfg = (inst) => `bssu_${inst.id}.cfg`;
  // Files the server itself writes into the game. In a borrowed copy they are saved before the start and put back after it stops.
  const kept = new Map(); // server id -> [{ file, data or null }]
  // Valve's mode settings run after BSSU's file and would undo bots, friendly fire and so on. The game's own per-mode files can't be used
  // (they'd change the user's offline games too), so a borrowed copy gets BSSU's file again once it's up and after every map change.
  const applied = new Map(); // server id -> map the settings were last applied on
  async function reapply(inst, map) { if (!borrowed(inst) || !map || applied.get(inst.id) === map) return; applied.set(inst.id, map); await rcon(inst, `exec ${ownCfg(inst)}`).catch(() => applied.delete(inst.id)); }
  const touched = (inst) => [game(inst, 'cfg', 'boot.vcfg'), logFile(inst), ...(D.touches ? D.touches(inst).map((p) => path.join(root(inst), p)) : [])];
  function keep(inst) { if (kept.has(inst.id)) return; kept.set(inst.id, touched(inst).map((file) => ({ file, data: fs.existsSync(file) ? fs.readFileSync(file) : null }))); }
  function putBack(inst) {
    const list = kept.get(inst.id); if (!list) return; kept.delete(inst.id);
    for (const { file, data } of list) { try { if (data) fs.writeFileSync(file, data); else fs.rmSync(file, { force: true }); } catch {} }
  }
  function writeCfg(inst) {
    const L = ['// Written by BSSU every time the server starts. Change these in BSSU, or put your own lines in server.cfg.'];
    const known = new Set(D.settings.map((f) => f.key));
    for (const [k, v] of Object.entries(modeOf(inst).cvars || {})) if (!known.has(k)) L.push(`${k} "${clean(v)}"`);
    for (const f of D.settings) { const v = value(inst, f); if ((v === '' && f.skipBlank) || (f.onlyIn && modeOf(inst).gm !== f.onlyIn)) continue; L.push(`${f.key} "${asText(f, v)}"`); }
    if (borrowed(inst)) { fs.writeFileSync(game(inst, 'cfg', ownCfg(inst)), L.join('\r\n') + '\r\n'); return; }
    fs.mkdirSync(game(inst, 'cfg'), { recursive: true });
    fs.writeFileSync(game(inst, 'cfg', 'bssu.cfg'), L.join('\r\n') + '\r\n');
    for (const n of D.cfgFiles(inst)) {
      const p = game(inst, 'cfg', n); const old = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
      if (!/^\s*exec bssu(\.cfg)?\s*$/m.test(old)) fs.writeFileSync(p, `${old.trimEnd()}${old.trim() ? '\r\n\r\n' : ''}// BSSU's settings (keep this line)\r\nexec bssu.cfg\r\n`);
    }
  }

  // ---- putting downloaded plugins and addons in the right folder
  const GAME_DIRS = /^(addons|cfg|maps|materials|models|sound|particles|resource|data|panorama|gamemodes)$/i;
  const FRAME_DIRS = /^(plugins|shared|configs|gamedata|extensions|translations|scripting|lang)$/i;
  const JUNK = /^(__MACOSX|\.git|\.github|scripting|linux[\w-]*|osx[\w-]*|maccatalyst[\w-]*|browser[\w-]*)$/i; // source code and other systems' files
  const DROP = /^(readme|license|changelog)(\.\w+)?$|\.(pdb|sp|inc|md|lib|so)$/i;
  // Finds the folder in a download that lines up with the game's own folders, looking at the top level first.
  // The loader wants plugins/<Name>/<Name>.dll, so the folder is named after the plugin's own .dll (not after a library next to it).
  function mainDll(dir) {
    const names = fs.readdirSync(dir); const dlls = names.filter((n) => /\.dll$/i.test(n)).map((n) => n.slice(0, -4)); if (!dlls.length) return '';
    const here = path.basename(dir).toLowerCase(); return dlls.find((n) => n.toLowerCase() === here) || dlls.find((n) => names.includes(`${n}.deps.json`)) || dlls.find((n) => names.includes(`${n}.pdb`)) || dlls[0];
  }
  function findRoots(stage) {
    let level = [stage];
    const look = (dir, next) => {
      const ents = fs.readdirSync(dir, { withFileTypes: true }); const dirs = ents.filter((e) => e.isDirectory() && !JUNK.test(e.name)).map((e) => e.name);
      if (D.findRoot) { const r = D.findRoot(dir, ents); if (r) return r; }
      if (dirs.some((n) => GAME_DIRS.test(n))) return { from: dir, to: '' };
      // A folder with a .dll in it is one plugin, even if it also has "lang" or "configs" inside.
      const main = D.dllFolder && D.frameDir && mainDll(dir); if (main) return { from: dir, to: path.join(D.frameDir, 'plugins', main) };
      if (D.frameDir && dirs.some((n) => FRAME_DIRS.test(n))) return { from: dir, to: D.frameDir };
      next.push(...dirs.map((n) => path.join(dir, n))); return null;
    };
    for (let depth = 0; depth < 5 && level.length; depth++) {
      const next = []; const found = level.map((dir) => look(dir, next)).filter(Boolean);
      // A CS2 bundle can have several plugins side by side. One named "...Api" or "...Shared" is a library for the others, which look for it in "shared".
      if (found.length && D.dllFolder) return found.map((r) => (found.length > 1 && /(Api|Shared|Contracts?)$/i.test(r.to) ? { from: r.from, to: path.join(D.frameDir, 'shared', path.basename(r.to)) } : r));
      if (found.length) return found.slice(0, 1);
      level = next;
    }
    return [];
  }
  // Copies a folder into the game. Returns what was added; a config file that already exists is left as the user set it.
  // Some downloads carry old copies of shared plugins: files that belong to one of those (and not to "self") are left alone.
  function place(inst, from, to, self) {
    const files = []; const shared = new Set(C.list(inst).filter((i) => i.library && i.id !== self).flatMap((i) => i.files));
    for (const f of U.walk(from)) {
      if (shared.has(rel(inst, game(inst, to, f)))) continue;
      if (DROP.test(path.basename(f)) || f.split(path.sep).slice(0, -1).some((x) => JUNK.test(x))) continue;
      const dest = game(inst, to, f); const isConfig = /\.(cfg|json|toml|ini|txt)$/i.test(f) && /(^|[\\/])(cfg|configs)[\\/]/i.test(path.join(to, f));
      if (isConfig && fs.existsSync(dest)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(from, f), dest); files.push(rel(inst, dest));
    }
    return files;
  }
  async function unpackInto(inst, file, filename, self) {
    const name = filename.replace(/\.\w+$/, '').replace(/[-_.]?v?\d+(\.\d+)+.*$/, '') || filename;
    if (/\.(smx|dll|vpk|bsp|gma)$/i.test(filename)) return place1(inst, file, path.basename(filename), name);
    const stage = U.tmpPath('plugin');
    try {
      await U.extract(file, stage);
      const roots = findRoots(stage); if (roots.length) return roots.flatMap((r) => place(inst, r.from, r.to, self));
      const all = U.walk(stage).filter((f) => /\.(smx|dll|bsp|vpk|gma)$/i.test(f)); const out = [];
      if (D.frameDir && all.some((f) => /\.dll$/i.test(f)) && D.dllFolder) { const base = path.join(stage, path.dirname(all.find((f) => /\.dll$/i.test(f)))); return place(inst, base, path.join(D.frameDir, 'plugins', mainDll(base)), self); }
      for (const f of all) out.push(...place1(inst, path.join(stage, f), path.basename(f), name));
      if (!out.length) throw new Error(`Couldn't tell where "${filename}" goes. ${D.fileHint}`);
      return out;
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }
  function place1(inst, file, base, name) {
    const ext = path.extname(base).toLowerCase(); const to = D.single && D.single(ext, path.basename(base, ext));
    if (!to) throw new Error(`"${base}" isn't something this server can load. ${D.fileHint}`);
    const dest = game(inst, to, base); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(file, dest);
    return [rel(inst, dest)];
  }

  // ---- plugins from GitHub (the ones game modes need, and the Browse list)
  const pick = (assets, re) => assets.find((a) => (re ? re.test(a.name) : /\.zip$/i.test(a.name) && !/linux|no-map|source|steamrt|website/i.test(a.name))) || null;
  async function installPlugin(inst, p, ctx, extra = {}) {
    if (!modded(inst)) throw new Error(borrowed(inst) ? `This server runs from your own ${D.name}, so it can't have plugins: they would change your game. Make a Modded server for plugins.` : `Plugins need a "${mod.flavors.find((f) => f.id === D.modFlavor).name}" server.`);
    for (const d of p.needs || []) if (!C.find(inst, `gh-${d}`)) await installPlugin(inst, { key: d, ...D.plugins[d] }, ctx, { ...extra, library: true });
    let files = [], version = '';
    if (p.url) { const u = typeof p.url === 'function' ? await p.url() : p.url; version = u.version; files = await fetchInto(inst, u.url, u.name, p, ctx); } else {
      const r = await U.githubLatest(p.repo); version = r.tag;
      const want = p.assets ? p.assets.map((re) => pick(r.assets, re)) : [pick(r.assets, p.asset)];
      if (want.some((a) => !a)) throw new Error(`${p.name} has no Windows download in its newest release.`);
      for (const a of [...want, ...(p.also || [])]) files.push(...await fetchInto(inst, a.url, a.name, p, ctx));
    }
    return C.add(inst, { id: `gh-${p.key}`, name: p.name, description: p.description, source: 'github', version, url: p.page || `https://github.com/${p.repo}`, icon: p.icon || '', kind: 'plugin', files, tags: ['plugin'], plugin: p.key, configHint: p.config, ...extra });
  }
  async function fetchInto(inst, url, name, p, ctx) {
    const tmp = U.tmpPath('dl'); ctx.log(`Downloading ${p.name}...`);
    try {
      await U.download(url, tmp);
      if (p.to && !/\.zip$/i.test(name)) { const to = p.to(name); if (!to) return []; const dest = game(inst, to, name); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(tmp, dest); return [rel(inst, dest)]; }
      if (p.into) { const stage = U.tmpPath('plugin'); try { await U.extract(tmp, stage); return place(inst, stage, p.into, `gh-${p.key}`); } finally { fs.rmSync(stage, { recursive: true, force: true }); } }
      return await unpackInto(inst, tmp, name, `gh-${p.key}`);
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  // Plugins hook into the game's own code, so a game update often needs newer ones: get them again when Steam's build number changed.
  const buildId = (inst) => { try { return (fs.readFileSync(path.join(root(inst), 'steamapps', `appmanifest_${D.app}.acf`), 'utf8').match(/"buildid"\s+"(\d+)"/) || [])[1] || ''; } catch { return ''; } };
  async function refreshPlugins(inst, ctx) {
    const b = buildId(inst); if (!inst.pluginBuild || !b) inst.pluginBuild = b; if (inst.pluginBuild === b) return;
    ctx.log(`${D.name} was updated, so its plugins are updated too.`); let ok = true;
    try { await D.framework(inst, ctx, api); } catch (e) { ok = false; ctx.log(`Couldn't update the plugin loader: ${e.message}`, 'err'); }
    for (const it of C.list(inst)) {
      const p = D.plugins[it.plugin]; if (!p || !it.enabled) continue;
      try { await installPlugin(inst, { key: it.plugin, ...p }, ctx, { byMode: it.byMode, library: it.library }); } catch (e) { ok = false; ctx.log(`Couldn't update ${it.name}: ${e.message}`, 'err'); }
    }
    if (ok) inst.pluginBuild = b;
  }
  // The current mode's plugins are on, other modes' plugins are off. Anything the user added by hand is left alone.
  async function applyMode(inst, ctx) {
    const m = modeOf(inst); inst.mode = m.id;
    const need = new Set(); const want = (k) => { need.add(k); ((D.plugins[k] || {}).needs || []).forEach(want); }; (m.plugins || []).forEach(want);
    for (const it of C.list(inst)) if (it.byMode && it.plugin && it.enabled !== need.has(it.plugin)) { C.setEnabled(inst, it.id, need.has(it.plugin)); ctx.log(`${need.has(it.plugin) ? 'Turned on' : 'Turned off'} ${it.name} (game mode: ${m.name}).`); }
    for (const k of need) {
      const it = C.find(inst, `gh-${k}`);
      if (!it) await installPlugin(inst, { key: k, ...D.plugins[k] }, ctx, { byMode: true }); else if (!it.enabled) C.setEnabled(inst, it.id, true);
    }
    if (D.applyMode) await D.applyMode(inst, m, ctx, api);
  }

  // ---- Workshop maps (CS2, TF2): the server and the players fetch them from Steam themselves, so nothing is downloaded here
  async function addWsMap(inst, id) {
    const [d] = await W.details([String(id)]); if (!d || Number(d.consumer_app_id) !== D.workshopApp) throw new Error(`That isn't a ${D.name} Workshop item.`);
    const c = W.card(d);
    return C.add(inst, { id: `workshop-${c.id}`, name: c.name, description: c.description, icon: c.icon, url: c.url, source: 'workshop', kind: 'map', files: [], tags: ['map'], mapId: c.id });
  }

  // ---- ban list. BSSU keeps it (inst.bans, by 17-digit Steam ID) and gives it to the server every time it starts, so it works the same
  // for every game and never needs the game's own files. Bans made in the game before (cfg/banned_user.cfg) are listed too.
  const fmt = (id64) => (D.steamIdForm ? D.steamIdForm(id64) : id64);
  const fileBans = (inst) => { if (borrowed(inst)) return []; try { return [...fs.readFileSync(game(inst, 'cfg', 'banned_user.cfg'), 'utf8').matchAll(/banid\s+\d+\s+(\S+)/g)].map((m) => A.steam64(m[1])).filter(Boolean); } catch { return []; } };
  function dropFromFile(inst, id64) {
    const f = game(inst, 'cfg', 'banned_user.cfg'); if (borrowed(inst) || !fs.existsSync(f)) return;
    const keep = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => { const m = l.match(/banid\s+\d+\s+(\S+)/); return !(m && A.steam64(m[1]) === id64); });
    fs.writeFileSync(f, keep.join('\r\n'));
  }
  async function giveBans(inst) { for (const id of Object.keys(inst.bans || {})) await rcon(inst, `banid 0 ${fmt(id)}`).catch(() => {}); }
  const access = {
    whitelistWhy: D.whitelistWhy || `${D.name} has no whitelist. To keep strangers out, set a join password in Settings.`,
    bans: {
      hint: 'Steam ID or steamcommunity.com/profiles/ link',
      note: 'Ban players from the Players list, or paste their Steam ID here. BSSU gives the list to the server every time it starts.',
      list: (inst) => [...new Set([...Object.keys(inst.bans || {}), ...fileBans(inst)])].map((id) => ({ id, name: (inst.bans || {})[id]?.name || id, detail: (inst.bans || {})[id]?.name ? id : '', url: `https://steamcommunity.com/profiles/${id}` })),
      async add(inst, who, ctx, b = {}) {
        const id = A.needSteam(who); inst.bans = { ...(inst.bans || {}), [id]: { name: b.name ? String(b.name).slice(0, 60) : '', at: Date.now() } };
        if (ctx.running) { await rcon(inst, `banid 0 ${fmt(id)}`).catch(() => {}); await rcon(inst, `kickid ${fmt(id)}`).catch(() => {}); }
        return { name: inst.bans[id].name || id };
      },
      async remove(inst, id, ctx) {
        const id64 = A.steam64(id); if (!id64) throw new Error('Unknown player.'); if (inst.bans) delete inst.bans[id64]; dropFromFile(inst, id64);
        if (ctx.running) { await rcon(inst, `removeid ${fmt(id64)}`).catch(() => {}); if (!borrowed(inst)) await rcon(inst, 'writeid').catch(() => {}); }
      },
    },
  };

  const api = { root, borrowed, game, rel, rcon, modeOf, installPlugin, unpackInto, place, modded, currentMap, allMaps };

  const mod = {
    id: D.id, name: D.name, description: D.description, letter: D.letter, color: D.color, steamIcon: D.steamIcon, howto: D.howto,
    defaultPort: D.defaultPort || 27015, protocol: 'UDP', maxPlayersLimit: D.maxPlayersLimit, get flavors() { return typeof D.flavors === 'function' ? D.flavors() : D.flavors; }, ownsExe: true, connect: D.connect, sizeNote: D.sizeNote,
    memBudget: () => D.runBudgetGB * 1024 ** 3,
    versions: async () => [{ id: 'latest', label: 'Newest from Steam' }],
    defaults: (flavor) => ({ maxPlayers: D.defaultPlayers, mode: D.modes[0].id, updateOnStart: !!D.updateOnStart && !(D.borrows && D.borrows({ flavor })) }),
    // Asked in the New server window.
    createFields: [
      { key: 'mode', label: 'Game mode', type: 'select', options: D.modes.map((m) => m.id), optionLabels: D.modes.map((m) => m.name), optionHelp: D.modes.map((m) => m.description), optionFlavor: D.modes.map((m) => (m.modded ? D.modFlavor : null)), optionPlayers: D.modes.map((m) => m.players || null) },
      { key: 'token', label: `Steam server token (${D.tokenNeeded ? 'needed for internet play' : 'optional'})`, type: 'text', help: `Free. Make one for game ID ${D.tokenApp} at steamcommunity.com/dev/managegameservers. You can add it later in Settings.`, link: 'https://steamcommunity.com/dev/managegameservers' },
    ],
    applyCreate(inst, o) { if (modes(inst).some((m) => m.id === o.mode)) inst.mode = o.mode; if (o.token) mod.settings.set(inst, { token: o.token }); },
    notice: (inst) => (D.tokenNeeded && !(inst.secret || {}).token ? `Friends outside your home can't join until you add a free Steam server token. Make one for game ID ${D.tokenApp} at steamcommunity.com/dev/managegameservers, then paste it in Settings.` : null),

    async install(inst, ctx) {
      if (D.borrows && D.borrows(inst)) { D.checkCopy(inst); ctx.log(`Nothing to download: this server uses your ${D.name} in ${root(inst)}.`); await applyMode(inst, ctx); writeCfg(inst); return ctx.log('Ready.'); }
      await U.steamApp(D.app, inst.dir, ctx.log, { branch: D.branch });
      if (D.modFlavor && modded(inst)) { await D.framework(inst, ctx, api); if (inst.pluginBuild) inst.pluginBuild = 'again'; await refreshPlugins(inst, { ...ctx, log: (l, k) => k && ctx.log(l, k) }); }
      await applyMode(inst, ctx); writeCfg(inst);
      ctx.log(`Installed ${D.name}.`);
    },
    update: async (inst, ctx) => { if (D.borrows && D.borrows(inst)) return ctx.log(`Steam keeps your ${D.name} up to date. Open Steam to update it.`); return U.steamApp(D.app, inst.dir, ctx.log, { branch: D.branch, validate: false }); },
    installed: (inst) => fs.existsSync(path.join(root(inst), D.exe(inst))) && fs.existsSync(game(inst, 'cfg')),
    async launch(inst, ctx) {
      if (D.borrows && D.borrows(inst)) D.checkCopy(inst);
      if (D.modFlavor && modded(inst)) { await D.framework(inst, ctx, api, true); await refreshPlugins(inst, ctx); }
      await applyMode(inst, ctx); writeCfg(inst);
      // A map that was removed (or never arrived) would leave the server running with no map at all.
      const want = currentMap(inst); if (!want.startsWith('ws:') && !allMaps(inst).some((x) => x.id === want)) { const other = (addonMaps(inst)[0] || {}).id || D.defaultMap; ctx.log(`The map "${want}" isn't on this server, so it starts on "${other}".`, 'err'); inst.map = other; }
      if (D.beforeLaunch) await D.beforeLaunch(inst, ctx, api);
      const s = secrets(inst); const m = modeOf(inst); const map = currentMap(inst);
      if (borrowed(inst)) keep(inst);
      const log = logFile(inst); fs.rmSync(log, { force: true });
      if (m.slots && inst.maxPlayers < m.slots) { ctx.log(`${m.name} only runs with ${m.slots} player slots, so max players is now ${m.slots}.`); inst.maxPlayers = m.slots; }
      const args = [...D.args(inst, m), '-condebug', '-ip', bindIp(), '-port', String(inst.port), `${D.maxArg || '+maxplayers'}`, String(inst.maxPlayers), '+rcon_password', s.rcon, ...(s.token ? ['+sv_setsteamaccount', s.token] : []), ...(borrowed(inst) ? ['+servercfgfile', ownCfg(inst)] : []),
        ...(D.bootMap ? D.bootMap(map) : ['+' + mapCommand(inst, map)[0], mapCommand(inst, map)[1]]), ...String(inst.launchArgs || '').split(/\s+/).filter(Boolean)];
      return { cmd: path.join(root(inst), D.exe(inst)), args, cwd: path.join(root(inst), D.cwd || '.'), console: true, tail: log, skip: (l) => NOISE.test(l) || !!(D.skipLine && D.skipLine(l)), hide: [s.rcon, s.token].filter(Boolean) };
    },
    async probeReady(inst) { const t = await status(inst); applied.delete(inst.id); await reapply(inst, parseStatus(t).map || '?'); await giveBans(inst); return t; },
    access,
    afterExit: (inst) => putBack(inst),
    onDelete(inst) { if (borrowed(inst)) { putBack(inst); fs.rmSync(game(inst, 'cfg', ownCfg(inst)), { force: true }); } },
    async stop(inst) { await rcon(inst, 'quit', 4000).catch((e) => { if (!/closed|ECONNRESET/i.test(e.message)) throw e; }); },
    async command(inst, cmd, ctx) { if (/^status\b/i.test(cmd)) return ctx.log(await status(inst), 'resp'); const out = await rcon(inst, cmd); if (out) ctx.log(out, 'resp'); },
    quickCommands: D.quickCommands, broadcast: (msg) => `say ${clean(msg)}`, help: D.help,
    async stats(inst, ctx) {
      const c = ctx.cache; if (!c.status || Date.now() - c.statusAt > 14000) { c.statusAt = Date.now(); c.status = parseStatus(await status(inst)); await reapply(inst, c.status.map); }
      return { players: c.status.players.length, maxPlayers: inst.maxPlayers, version: c.status.version, map: c.status.map };
    },
    async players(inst, ctx) { const st = parseStatus(await status(inst)); ctx.cache.status = st; ctx.cache.statusAt = Date.now(); return st.players.map((p) => ({ id: p.id, name: p.name, ping: p.ping, steamId: p.steam })); },
    async kick(inst, id, ctx) { const n = parseInt(id, 10); if (!(n >= 0)) throw new Error('Unknown player.'); await mod.command(inst, `kickid ${n}`, ctx); },
    // Banned from the Players list: with the player's Steam ID it goes on BSSU's ban list, so it lasts. Without one (CS2 doesn't show it), the game's own ban is used.
    async ban(inst, id, ctx, name) {
      const n = parseInt(id, 10); if (!(n >= 0)) throw new Error('Unknown player.');
      let sid = null; try { const p = parseStatus(await status(inst)).players.find((x) => String(x.id) === String(n)); sid = p && A.steam64(p.steam || ''); } catch {}
      if (sid) return access.bans.add(inst, sid, ctx, { name });
      await mod.command(inst, D.banCmd ? D.banCmd(n) : `banid 0 ${n} kick`, ctx); if (!borrowed(inst)) await mod.command(inst, 'writeid', ctx);
    },

    onOptionsChanged() {},
    settings: {
      get(inst) {
        if (!mod.installed(inst)) return null;
        const ms = modes(inst); const maps = allMaps(inst); const cur = currentMap(inst); const ids = maps.map((m) => m.id); if (!ids.includes(cur)) { maps.unshift({ id: cur, name: cur.startsWith('ws:') ? `Workshop map ${cur.slice(3)}` : cur }); ids.unshift(cur); }
        const top = [
          { key: 'mode', label: 'Game mode', type: 'select', value: modeOf(inst).id, options: ms.map((m) => m.id), optionLabels: ms.map((m) => m.name), help: modeOf(inst).description, quick: true, order: 0 },
          { key: 'map', label: 'Map', type: 'select', value: cur, options: ids, optionLabels: maps.map((m) => m.name), help: 'Add more under Maps.', quick: true, order: 1 },
          { key: 'token', label: 'Steam server token', type: 'text', value: maskToken((inst.secret || {}).token), help: `${D.tokenNeeded ? 'Needed for friends to join over the internet. ' : 'Optional. Helps your server show up in the server list. '}Free: make one for game ID ${D.tokenApp} at steamcommunity.com/dev/managegameservers.`, order: 900 },
        ];
        return [...top, ...D.settings.map((f, i) => { const v = value(inst, f); return { key: f.key, label: f.label, help: f.help, type: f.type, options: f.options, optionLabels: f.optionLabels, group: f.group, ok: f.ok, min: f.min, max: f.max, quick: !!f.quick, order: 10 + i, value: f.type === 'bool' ? asText(f, v) === '1' : f.type === 'num' ? Number(v) : String(v ?? '') }; })];
      },
      set(inst, values) {
        const next = { ...(inst.cvars || {}) }; const top = {};
        for (const [k, v] of Object.entries(values)) {
          if (k === 'mode') { if (!modes(inst).some((m) => m.id === v)) throw new Error('Game mode: pick one from the list.'); top.mode = v; continue; }
          if (k === 'map') { const id = clean(v); if (!/^(ws:\d+|[\w\-./ ]+)$/.test(id)) throw new Error('Map: pick one from the list.'); top.map = id; continue; }
          if (k === 'token') { const t = String(v).trim(); if (t.startsWith('••••')) continue; if (t && !GSLT.test(t)) throw new Error("Steam server token: that doesn't look right. It's 32 letters and numbers."); top.token = t; continue; }
          const f = D.settings.find((x) => x.key === k); if (!f) continue;
          if (v === '' && f.type !== 'text') { delete next[k]; continue; }
          if (f.type === 'num') { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${f.label}: type a number.`); if (f.max != null && n > f.max) throw new Error(`${f.label}: the highest it can go is ${f.max}.`); if (f.min != null && n < f.min) throw new Error(`${f.label}: the lowest it can go is ${f.min}.`); next[k] = n; } else if (f.type === 'bool') next[k] = !!v; else next[k] = clean(v);
        }
        if (top.mode && top.mode !== modeOf(inst).id) { inst.mode = top.mode; if (!top.map) delete inst.map; for (const k of Object.keys(modeOf(inst).cvars || {})) if (!(k in values)) delete next[k]; }
        if (top.map) inst.map = top.map;
        if ('token' in top) { secrets(inst).token = top.token || undefined; }
        inst.cvars = next; writeCfg(inst);
      },
    },

    worldsUi: { tab: 'Maps', one: 'map', add: '+ Add a Workshop map', title: 'Add a Workshop map', note: 'The server starts on the <b>active</b> map. If it is running, it switches right away.', hint: 'Find a map on the Steam Workshop and paste its link. Players download it from Steam by themselves when they join.', empty: 'Maps appear here once the server is installed.', ok: 'Add map' },
    worlds: {
      createFields: [{ key: 'link', label: 'Workshop link or ID', type: 'text' }],
      list(inst) { const cur = currentMap(inst); const l = allMaps(inst).map((m) => ({ ...m, active: m.id === cur, fixed: !m.workshop })); if (!l.some((m) => m.active) && mod.installed(inst)) l.unshift({ id: cur, name: cur, active: true, fixed: true }); return l.sort((a, b) => b.active - a.active); },
      async create(inst, o, ctx) {
        const id = (String(o.link || '').match(/(\d{6,})/) || [])[1]; if (!id) throw new Error('Paste a Steam Workshop link or ID.');
        if (D.addMap) return D.addMap(inst, id, ctx, api);
        const it = await addWsMap(inst, id); return { id: `ws:${it.mapId}`, note: 'Pick "Make active" to play it.' };
      },
      async activate(inst, id, ctx) {
        if (!allMaps(inst).some((m) => m.id === id)) throw new Error('That map is not on this server.');
        inst.map = id; if (ctx && ctx.running) { const [c, v] = mapCommand(inst, id); await rcon(inst, `${c === 'map' ? 'changelevel' : c} ${v}`).catch(() => {}); return { live: true }; }
      },
      remove(inst, id) { const it = C.list(inst).find((x) => `ws:${x.mapId}` === id); if (it) C.remove(inst, it.id); },
      dir: (inst, id) => (id.startsWith('ws:') ? path.join(inst.dir, '__workshop__') : game(inst, 'maps', id)),
    },
    backupDir: (inst) => (borrowed(inst) ? inst.dir : game(inst, D.backup || 'cfg')),

    content: {
      label: D.contentLabel,
      accept: D.accept,
      sources: (inst) => [
        ...(D.modFlavor && modded(inst) ? [{ id: 'picks', name: 'Popular plugins', description: 'Checked to work with BSSU. One click to install.' }, { id: 'github', name: 'More on GitHub', description: D.githubNote, sorts: [{ id: 'stars', name: 'Most liked' }, { id: 'updated', name: 'Recently updated' }, { id: 'best', name: 'Best match' }] }] : []),
        ...(D.workshopSource ? [D.workshopSource] : []),
      ],
      banner: (inst) => (D.modFlavor && !modded(inst) ? D.vanillaBanner : null),
      async search(inst, source, q, hub, o = {}) {
        if (source === 'picks') { const ql = q.toLowerCase(); return Object.entries(D.plugins).filter(([, p]) => !p.library && (!ql || (p.name + p.description).toLowerCase().includes(ql))).map(([k, p]) => ({ id: `gh-${k}`, name: p.name, description: p.description, author: p.repo ? p.repo.split('/')[0] : '', url: p.page || `https://github.com/${p.repo}`, plugin: k })); }
        if (source === 'github') {
          const page = Math.max(1, Number(o.page) || 1); const sort = { stars: '&sort=stars', updated: '&sort=updated' }[o.sort] || '';
          const r = await U.fetchJSON(`https://api.github.com/search/repositories?q=${encodeURIComponent(`${q} ${D.githubQuery}`.trim())}${sort}&per_page=30&page=${page}`).catch((e) => { throw new Error(/403|429/.test(e.message) ? 'GitHub allows only a few searches a minute. Wait a minute and try again.' : e.message); });
          return { items: r.items.map((x) => ({ id: `repo-${x.id}`, name: x.name, author: x.owner.login, description: x.description, icon: x.owner.avatar_url, url: x.html_url, stars: x.stargazers_count, repo: x.full_name })), page, total: r.total_count, pages: Math.min(33, Math.ceil(r.total_count / 30)) };
        }
        if (source === 'workshop') return W.search(D.workshopApp, q, { page: o.page, sort: o.sort, tags: [...(D.workshopTags || []), (o.filter || {}).tag] });
        return [];
      },
      async install(inst, source, item, ctx) {
        if (source === 'picks') { const p = D.plugins[item.plugin]; if (!p) throw new Error('Unknown plugin.'); return installPlugin(inst, { key: item.plugin, ...p }, ctx, { byMode: false }); }
        if (source === 'github') { if (!/^[\w.-]+\/[\w.-]+$/.test(item.repo || '')) throw new Error('Unknown project.'); return installPlugin(inst, { key: U.safeName(item.repo.replace('/', '-')).toLowerCase(), name: item.name, description: item.description, repo: item.repo, icon: item.icon }, ctx); }
        if (source === 'workshop') { if (D.installWorkshop) return D.installWorkshop(inst, item.id, ctx, api); const it = await addWsMap(inst, item.id); ctx.log(`Added the map "${it.name}". Make it active under Maps.`); return it; }
        throw new Error('Unknown source');
      },
      async installFile(inst, file, filename, meta, ctx) {
        if (borrowed(inst)) throw new Error(`This server runs from your own ${D.name}, so BSSU doesn't add files to it. Add Workshop maps instead.`);
        if (D.modFlavor && !modded(inst) && !/\.(bsp|vpk)$/i.test(filename)) throw new Error(D.vanillaBanner);
        const name = filename.replace(/\.\w+$/, ''); const id = 'file-' + U.safeName(name).toLowerCase(); if (C.find(inst, id)) C.remove(inst, id);
        const extra = D.describeFile ? await D.describeFile(inst, file, filename) : {};
        const files = extra.files || await unpackInto(inst, extra.file || file, extra.filename || filename); delete extra.files; delete extra.file; delete extra.filename;
        const it = C.add(inst, { id, name, source: meta.source || 'file', url: meta.url || '', kind: 'plugin', files, tags: ['file'], ...extra });
        if (D.contentChanged) D.contentChanged(inst, api); return it;
      },
      untracked: (inst) => (D.looseDirs ? D.looseDirs(inst).flatMap((d) => C.untracked(inst, [rel(inst, game(inst, d.dir))], (n) => d.test.test(n))) : []),
      onToggle(inst, it) { const items = C.list(inst); const x = items.find((i) => i.id === it.id); if (x) { x.byMode = false; C.save(inst, items); } if (D.contentChanged) D.contentChanged(inst, api); },
      onRemove(inst, it) { if (it.mapId && inst.map === `ws:${it.mapId}`) delete inst.map; if ((it.maps || []).includes(inst.map)) delete inst.map; if (D.contentChanged) D.contentChanged(inst, api); },
      configFiles(inst, item) {
        const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''); const keys = [item.name, item.plugin, item.configHint, ...(item.files || []).filter((f) => /\.(dll|smx)$/i.test(f)).map((f) => path.basename(f).replace(/\.\w+$/, ''))].filter(Boolean).map(norm).filter((k) => k.length > 2);
        const out = (item.files || []).filter((f) => /\.(json|toml|cfg|ini|txt)$/i.test(f) && /(cfg|configs?)[\\/]/i.test(f) && !/gamedata|deps\.json|runtimeconfig/i.test(f));
        for (const base of D.configDirs) { const d = game(inst, base); if (!fs.existsSync(d)) continue; for (const f of U.walk(d)) if (/\.(json|toml|cfg|ini|txt)$/i.test(f) && !/example|deps\.json/i.test(f) && keys.some((k) => norm(f).includes(k))) out.push(rel(inst, path.join(d, f))); }
        return [...new Set(out)].slice(0, 40);
      },
    },
  };
  return mod;
};
// Steam's game server token page also accepts tokens for other games, so the app ID is shown next to the field everywhere.
module.exports.unpackGma = (src, dest) => new Promise((resolve, reject) => execFile(process.execPath, ['-e', `const G=require(process.argv[1]),fs=require('fs');const b=G.open(fs.readFileSync(process.argv[2]));const l=G.extract(b,process.argv[3]);console.log(JSON.stringify({gamemodes:G.gamemodes(l),maps:G.maps(l)}))`, path.join(__dirname, 'gma.js'), src, dest], { windowsHide: true, maxBuffer: 1 << 24 }, (e, out, err) => (e ? reject(new Error(String(err).match(/Error: (.+)/)?.[1] || 'Could not unpack this addon.')) : resolve(JSON.parse(out)))));
