// Minecraft Java server module: Vanilla, Paper, Purpur, Fabric, Forge, NeoForge.
// Mods/plugins from Modrinth, CurseForge (API key), Hangar (Paper) and SpigotMC (Spiget).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const U = require('../lib/util');
const C = require('../lib/content');

const MODDED = new Set(['fabric', 'forge', 'neoforge']);
const PLUGIN = new Set(['paper', 'purpur']);
const contentDir = (inst) => (MODDED.has(inst.flavor) ? 'mods' : PLUGIN.has(inst.flavor) ? 'plugins' : null);
const propsFile = (inst) => path.join(inst.dir, 'server.properties');

// ---------------------------------------------------------------- versions
let mojangCache = null;
async function mojang() {
  if (!mojangCache || Date.now() - mojangCache.t > 3600e3) mojangCache = { t: Date.now(), m: await U.fetchJSON('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json') };
  return mojangCache.m;
}
async function javaFor(mc) {
  try {
    const v = (await mojang()).versions.find((x) => x.id === mc);
    if (v) { const j = await U.fetchJSON(v.url); if (j.javaVersion) return j.javaVersion.majorVersion; }
  } catch {}
  // Fallback by version family.
  const m = mc.match(/^1\.(\d+)(?:\.(\d+))?/);
  if (!m) return 25;
  const minor = Number(m[1]), patch = Number(m[2] || 0);
  if (minor >= 21 || (minor === 20 && patch >= 5)) return 21;
  if (minor >= 18) return 17;
  if (minor === 17) return 16;
  return 8;
}
function neoToMc(v) {
  const p = v.replace(/-.*$/, '').split('.');
  if (Number(p[0]) >= 26) { const mc = p.slice(0, -1); while (mc.length > 2 && mc[mc.length - 1] === '0') mc.pop(); return mc.join('.'); }
  return `1.${p[0]}${p[1] !== '0' ? '.' + p[1] : ''}`;
}
async function neoVersions() {
  const xml = await U.fetchText('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml');
  return [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
}
async function forgePromos() { return (await U.fetchJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos; }
const cmpVer = (a, b) => { const pa = a.split(/[.\-]/).map(Number), pb = b.split(/[.\-]/).map(Number); for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; } return 0; };

async function versions(flavor) {
  let list = [];
  if (flavor === 'vanilla') list = (await mojang()).versions.filter((v) => v.type === 'release').map((v) => v.id);
  if (flavor === 'paper') { const p = await U.fetchJSON('https://fill.papermc.io/v3/projects/paper'); list = Object.values(p.versions).flat().filter((v) => !/-/.test(v)); }
  if (flavor === 'purpur') list = (await U.fetchJSON('https://api.purpurmc.org/v2/purpur')).versions.slice().reverse();
  if (flavor === 'fabric') list = (await U.fetchJSON('https://meta.fabricmc.net/v2/versions/game')).filter((v) => v.stable).map((v) => v.version);
  if (flavor === 'forge') list = [...new Set(Object.keys(await forgePromos()).map((k) => k.replace(/-(latest|recommended)$/, '')))].sort(cmpVer).reverse();
  if (flavor === 'neoforge') list = [...new Set((await neoVersions()).map(neoToMc))].sort(cmpVer).reverse();
  return list.map((v) => ({ id: v, label: v }));
}

// ---------------------------------------------------------------- install
async function install(inst, ctx) {
  const mc = inst.version; const dir = inst.dir;
  fs.mkdirSync(dir, { recursive: true });
  const java = await U.ensureJava(await javaFor(mc), ctx.log);
  inst.java = java;
  const jar = path.join(dir, 'server.jar');
  const dl = async (url, label) => { ctx.log(`Downloading ${label}...`); await U.download(url, jar); };
  if (inst.flavor === 'vanilla') {
    const v = (await mojang()).versions.find((x) => x.id === mc); if (!v) throw new Error(`Unknown version ${mc}`);
    const j = await U.fetchJSON(v.url); await dl(j.downloads.server.url, `Minecraft ${mc} server`);
    inst.launch = { jar: 'server.jar' };
  } else if (inst.flavor === 'paper') {
    const b = await U.fetchJSON(`https://fill.papermc.io/v3/projects/paper/versions/${mc}/builds/latest`);
    await dl(b.downloads['server:default'].url, `Paper ${mc} build ${b.id}`); inst.build = b.id; inst.launch = { jar: 'server.jar' };
  } else if (inst.flavor === 'purpur') {
    await dl(`https://api.purpurmc.org/v2/purpur/${mc}/latest/download`, `Purpur ${mc}`); inst.launch = { jar: 'server.jar' };
  } else if (inst.flavor === 'fabric') {
    const loaders = await U.fetchJSON(`https://meta.fabricmc.net/v2/versions/loader/${mc}`);
    // A modpack may pin an exact loader version (inst.loaderVersion); otherwise use the latest stable.
    const loader = (inst.loaderVersion && loaders.find((l) => l.loader.version === inst.loaderVersion)) || loaders.find((l) => l.loader.stable) || loaders[0];
    const installer = (await U.fetchJSON('https://meta.fabricmc.net/v2/versions/installer')).find((i) => i.stable);
    await dl(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${loader.loader.version}/${installer.version}/server/jar`, `Fabric loader ${loader.loader.version} for ${mc}`);
    inst.build = loader.loader.version; inst.launch = { jar: 'server.jar' };
  } else if (inst.flavor === 'forge' || inst.flavor === 'neoforge') {
    let ver, url;
    if (inst.flavor === 'forge') {
      const promos = await forgePromos(); const f = inst.loaderVersion || promos[`${mc}-recommended`] || promos[`${mc}-latest`];
      if (!f) throw new Error(`No Forge build for ${mc}`);
      ver = `${mc}-${f}`; url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${ver}/forge-${ver}-installer.jar`;
    } else {
      const all = (await neoVersions()).filter((v) => neoToMc(v) === mc);
      const stable = all.filter((v) => !/beta|alpha/.test(v)); ver = inst.loaderVersion || (stable.length ? stable : all).sort(cmpVer).pop();
      if (!ver) throw new Error(`No NeoForge build for ${mc}`);
      url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${ver}/neoforge-${ver}-installer.jar`;
    }
    const installer = path.join(dir, 'installer.jar');
    ctx.log(`Downloading ${inst.flavor} ${ver} installer...`);
    await U.download(url, installer);
    ctx.log('Running the installer (this downloads libraries, can take a few minutes)...');
    const code = await U.run(java, ['-jar', 'installer.jar', '--installServer'], { cwd: dir }, (l) => ctx.log(l, 'steam'));
    fs.rmSync(installer, { force: true }); fs.rmSync(installer + '.log', { force: true });
    if (code !== 0) throw new Error(`${inst.flavor} installer failed (exit ${code}).`);
    const argsFile = U.walk(path.join(dir, 'libraries')).find((f) => /win_args\.txt$/.test(f) && f.includes(ver));
    if (argsFile) inst.launch = { argsFile: path.join('libraries', argsFile) };
    else {
      const j = fs.readdirSync(dir).find((f) => /^(forge|neoforge)-.*\.jar$/.test(f) && !/installer/.test(f));
      if (!j) throw new Error('Could not find how to launch the installed server.');
      inst.launch = { jar: j };
    }
    inst.build = ver;
  } else throw new Error(`Unknown server type ${inst.flavor}`);
  if (!fs.existsSync(propsFile(inst))) U.writeKV(propsFile(inst), { 'server-port': inst.port, 'max-players': inst.maxPlayers, motd: inst.name, 'query.port': inst.port });
  if (contentDir(inst)) fs.mkdirSync(path.join(dir, contentDir(inst)), { recursive: true });
  ctx.log(`Installed ${inst.flavor} ${mc}.`);
}

// ---------------------------------------------------------------- settings
const QUICK = ['motd', 'max-players', 'gamemode', 'difficulty', 'pvp', 'hardcore', 'online-mode', 'white-list', 'allow-flight', 'view-distance', 'simulation-distance', 'spawn-protection', 'level-seed', 'server-port'];
const SELECTS = { gamemode: ['survival', 'creative', 'adventure', 'spectator'], difficulty: ['peaceful', 'easy', 'normal', 'hard'], 'level-type': ['minecraft\\:normal', 'minecraft\\:flat', 'minecraft\\:large_biomes', 'minecraft\\:amplified'] };
const LABELS = { motd: 'Server message (MOTD)', 'max-players': 'Max players', 'online-mode': 'Online mode (require real accounts)', 'white-list': 'Whitelist only', pvp: 'PvP', 'level-seed': 'World seed (new worlds)' };

// ---------------------------------------------------------------- content sources
const LOADER = { fabric: 'fabric', forge: 'forge', neoforge: 'neoforge', paper: 'paper', purpur: 'purpur' };
const CF_LOADER = { forge: 1, fabric: 4, neoforge: 6 };
// Sort and filter choices for each site. Every search gets o = { page, sort, filter } and answers { items, page, pages, total }.
const PER = 30;
const opt = (list) => list.map((x) => (Array.isArray(x) ? { id: String(x[0]), name: x[1] } : { id: x, name: x[0].toUpperCase() + x.slice(1).replace(/-/g, ' ') }));
const paged = (items, o, total, cap = Infinity) => ({ items, page: o.page || 1, total, pages: Math.max(1, Math.ceil(Math.min(total, cap) / PER)) });
const MR_SORTS = opt([['downloads', 'Most downloads'], ['relevance', 'Best match'], ['follows', 'Most followed'], ['newest', 'Newest'], ['updated', 'Recently updated']]);
const MR_MODS = opt(['adventure', 'cursed', 'decoration', 'economy', 'equipment', 'food', 'game-mechanics', 'library', 'magic', 'management', 'minigame', 'mobs', 'optimization', 'social', 'storage', 'technology', 'transportation', 'utility', 'worldgen']);
const MR_PACKS = opt(['adventure', 'challenging', 'combat', 'kitchen-sink', 'lightweight', 'magic', 'multiplayer', 'optimization', 'quests', 'technology']);
const PACK_LOADER = opt([['fabric', 'Fabric'], ['forge', 'Forge'], ['neoforge', 'NeoForge']]);
const CF_SORTS = opt([[2, 'Most popular'], [6, 'Most downloads'], [1, 'Featured'], [3, 'Recently updated'], [11, 'Newest'], [4, 'Name']]);
const HANGAR_SORTS = opt([['-downloads', 'Most downloads'], ['-recent_downloads', 'Popular lately'], ['-stars', 'Most liked'], ['-newest', 'Newest'], ['-updated', 'Recently updated']]);
const HANGAR_CATS = opt([['admin_tools', 'Admin tools'], ['chat', 'Chat'], ['dev_tools', 'Developer tools'], ['economy', 'Economy'], ['gameplay', 'Gameplay'], ['games', 'Games'], ['protection', 'Protection'], ['role_playing', 'Role playing'], ['world_management', 'World management'], ['misc', 'Misc']]);
const SPIGET_SORTS = opt([['-downloads', 'Most downloads'], ['-rating.average', 'Best rated'], ['-releaseDate', 'Newest'], ['-updateDate', 'Recently updated']]);
const SPIGET_CATS = opt([[14, 'Chat'], [15, 'Tools and utilities'], [16, 'Misc'], [17, 'Fun'], [18, 'World management'], [22, 'Mechanics'], [23, 'Economy'], [24, 'Game mode'], [26, 'Libraries']]);
const sortOf = (list, o, q) => (list.some((s) => s.id === o.sort) ? o.sort : q && list === MR_SORTS ? 'relevance' : list[0].id);
// Minecraft versions for the modpack filter, newest first.
let mcList = { at: 0, list: [] };
async function mcVersions() {
  if (Date.now() - mcList.at > 6 * 3600e3) { const v = await U.fetchJSON('https://api.modrinth.com/v2/tag/game_version'); mcList = { at: Date.now(), list: v.filter((x) => x.version_type === 'release').map((x) => x.version) }; }
  return mcList.list;
}
async function modrinthFind(facets, q, o, card) {
  const r = await U.fetchJSON(`https://api.modrinth.com/v2/search?limit=${PER}&offset=${((o.page || 1) - 1) * PER}&index=${sortOf(MR_SORTS, o, q)}&query=${encodeURIComponent(q || '')}&facets=${encodeURIComponent(JSON.stringify(facets))}`);
  return paged(r.hits.map(card), o, r.total_hits, 10000);
}
async function modrinthSearch(inst, q, o) {
  const mod = MODDED.has(inst.flavor); const cat = (o.filter || {}).category;
  const cats = mod ? [`categories:${LOADER[inst.flavor]}`] : ['categories:paper', 'categories:spigot', 'categories:bukkit', 'categories:purpur'];
  const facets = [[`project_type:${mod ? 'mod' : 'plugin'}`], cats, [`versions:${inst.version}`]];
  if (mod) facets.push(['server_side:required', 'server_side:optional']);
  if (MR_MODS.some((c) => c.id === cat)) facets.push([`categories:${cat}`]);
  return modrinthFind(facets, q, o, (h) => ({ id: h.project_id, name: h.title, author: h.author, description: h.description, icon: h.icon_url, downloads: h.downloads, url: `https://modrinth.com/${h.project_type}/${h.slug}` }));
}
async function modrinthInstall(inst, projectId, ctx, seen = new Set()) {
  if (seen.has(projectId)) return null; seen.add(projectId);
  const loaders = MODDED.has(inst.flavor) ? [LOADER[inst.flavor]] : ['paper', 'spigot', 'bukkit', 'purpur'];
  const vers = await U.fetchJSON(`https://api.modrinth.com/v2/project/${projectId}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}&game_versions=${encodeURIComponent(JSON.stringify([inst.version]))}`);
  if (!vers.length) throw new Error(`No version of this project for ${inst.flavor} ${inst.version}.`);
  const v = vers.find((x) => x.version_type === 'release') || vers[0];
  const project = await U.fetchJSON(`https://api.modrinth.com/v2/project/${projectId}`);
  const file = v.files.find((f) => f.primary) || v.files[0];
  const item = await saveJar(inst, { id: `modrinth-${projectId}`, name: project.title, source: 'modrinth', version: v.version_number, icon: project.icon_url, url: `https://modrinth.com/${project.project_type}/${project.slug}`, description: project.description }, file.url, file.filename, ctx);
  for (const d of v.dependencies || []) {
    if (d.dependency_type !== 'required' || !d.project_id || C.find(inst, `modrinth-${d.project_id}`)) continue;
    try { ctx.log(`Installing required dependency...`); await modrinthInstall(inst, d.project_id, ctx, seen); } catch (e) { ctx.log(`Dependency skipped: ${e.message}`, 'err'); }
  }
  return item;
}
// ---- CurseForge (official API, the user's own key)
async function cfApi(p, key, body, full) {
  if (!key) throw new Error('CurseForge needs your free API key. Add it in Hub settings.');
  const r = await fetch(`https://api.curseforge.com/v1${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-api-key': key, Accept: 'application/json', 'User-Agent': U.UA, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  if (r.status === 401 || r.status === 403) throw new Error("CurseForge didn't accept the API key. Check it in Hub settings.");
  if (!r.ok) throw new Error(`CurseForge: ${r.status} ${r.statusText}`);
  const j = await r.json(); return full ? j : j.data;
}
// Some authors turn off downloads outside CurseForge (downloadUrl is null). Respect that: list the file so the user can get it from
// its CurseForge page, then pick it up from their Downloads folder.
const blockedFile = (inst) => path.join(U.DATA, 'instances', inst.id, 'blocked.json');
function blockedList(inst) {
  const all = U.readJSON(blockedFile(inst), []); const dir = contentDir(inst) || 'mods';
  const left = all.filter((b) => !fs.existsSync(path.join(inst.dir, dir, b.fileName)));
  if (left.length !== all.length) U.writeJSON(blockedFile(inst), left);
  return left;
}
function addBlocked(inst, f, md, source) {
  const page = md.links && md.links.websiteUrl; const sha1 = ((f.hashes || []).find((h) => h.algo === 1) || {}).value;
  U.writeJSON(blockedFile(inst), [...blockedList(inst).filter((b) => b.modId !== f.modId), { modId: f.modId, fileId: f.id, fileName: path.basename(f.fileName), size: f.fileLength, sha1, name: md.name || f.fileName, version: f.displayName, source,
    icon: md.logo && md.logo.thumbnailUrl, description: md.summary, url: page, download: page ? `${page}/download/${f.id}` : 'https://www.curseforge.com/minecraft' }]);
}
function downloadsDir() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', '{374DE290-123F-4565-9164-39C4925E467B}'], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/REG_\w+\s+(.+)/); if (m) return m[1].trim().replace(/%([^%]+)%/g, (x, v) => process.env[v] || x);
  } catch {}
  return path.join(os.homedir(), 'Downloads');
}
function findBlocked(inst, ctx, from = downloadsDir()) {
  const dir = contentDir(inst); const found = []; let jars = [];
  try { jars = fs.readdirSync(from).filter((n) => /\.jar$/i.test(n)).map((n) => ({ n, p: path.join(from, n) })).map((x) => ({ ...x, size: fs.statSync(x.p).size })); } catch {}
  for (const b of blockedList(inst)) {
    // Same size and fingerprint as CurseForge lists, so a renamed copy still counts and a wrong file doesn't.
    const hit = jars.find((j) => (b.sha1 ? j.size === b.size && crypto.createHash('sha1').update(fs.readFileSync(j.p)).digest('hex') === b.sha1.toLowerCase() : j.n === b.fileName));
    if (!hit) continue;
    // Moved, not copied, so the file doesn't take up space twice. Another drive can't take a plain move: copy, then delete the download.
    const rel = path.join(dir, b.fileName); const to = path.join(inst.dir, rel); fs.mkdirSync(path.join(inst.dir, dir), { recursive: true });
    try { fs.renameSync(hit.p, to); } catch { fs.copyFileSync(hit.p, to); try { fs.rmSync(hit.p, { force: true }); } catch { ctx.log(`Couldn't delete ${hit.n} from your Downloads folder (it may be open somewhere). You can delete it yourself.`, 'err'); } }
    jars = jars.filter((j) => j !== hit);
    // Clicking Download twice leaves "name (1).jar": delete copies that are the exact same file too.
    if (b.sha1) for (const j of jars.filter((x) => x.size === b.size)) {
      try { if (crypto.createHash('sha1').update(fs.readFileSync(j.p)).digest('hex') === b.sha1.toLowerCase()) { fs.rmSync(j.p, { force: true }); jars = jars.filter((x) => x !== j); } } catch {}
    }
    C.add(inst, { id: `curseforge-${b.modId}`, name: b.name, source: b.source, version: b.version, icon: b.icon, url: b.url, description: b.description, kind: MODDED.has(inst.flavor) ? 'mod' : 'plugin', files: [rel], tags: [b.source] });
    found.push(b.name); ctx.log(`Added "${b.name}" from your Downloads folder.`);
  }
  return { found, left: blockedList(inst) };
}
// CurseForge's own category list for mods (6), Bukkit plugins (5) or modpacks (4471). Kept for a day.
const cfCats = {};
async function cfCategories(classId, key, gameId = 432) {
  if (!cfCats[classId] || Date.now() - cfCats[classId].at > 864e5) { const l = await cfApi(`/categories?gameId=${gameId}&classId=${classId}`, key); cfCats[classId] = { at: Date.now(), list: l.filter((c) => !c.isClass).map((c) => ({ id: String(c.id), name: c.name })).sort((a, b) => a.name.localeCompare(b.name)) }; }
  return cfCats[classId].list;
}
async function cfFind(params, key, q, o) {
  const p = new URLSearchParams({ gameId: 432, searchFilter: q || '', sortField: sortOf(CF_SORTS, o), sortOrder: o.sort === '4' ? 'asc' : 'desc', pageSize: PER, index: ((o.page || 1) - 1) * PER, ...params });
  if (/^\d+$/.test((o.filter || {}).category || '')) p.set('categoryId', o.filter.category);
  const r = await cfApi(`/mods/search?${p}`, key, undefined, true);
  return paged(r.data.map((m) => ({ id: String(m.id), name: m.name, author: ((m.authors || [])[0] || {}).name, description: m.summary, icon: m.logo && m.logo.thumbnailUrl, downloads: m.downloadCount, url: m.links.websiteUrl })), o, (r.pagination || {}).totalCount || r.data.length, 10000);
}
function cfSearch(inst, q, key, o) {
  const mod = MODDED.has(inst.flavor);
  return cfFind({ classId: mod ? 6 : 5, gameVersion: inst.version, ...(mod ? { modLoaderType: CF_LOADER[inst.flavor] } : {}) }, key, q, o);
}
async function cfInstall(inst, modId, ctx, key, seen = new Set()) {
  if (seen.has(modId)) return null; seen.add(modId);
  const mod = MODDED.has(inst.flavor);
  const params = new URLSearchParams({ gameVersion: inst.version, pageSize: 20 });
  if (mod) params.set('modLoaderType', CF_LOADER[inst.flavor]);
  const [m, files] = await Promise.all([cfApi(`/mods/${modId}`, key), cfApi(`/mods/${modId}/files?${params}`, key)]);
  const f = files.find((x) => x.releaseType === 1) || files[0];
  if (!f) throw new Error(`No file of this project for ${inst.flavor} ${inst.version}.`);
  if (!f.downloadUrl) { addBlocked(inst, f, m, 'curseforge'); throw new Error(`${m.name}'s author only allows downloads from CurseForge's own site. It's listed at the top of this tab with a link.`); }
  const item = await saveJar(inst, { id: `curseforge-${modId}`, name: m.name, source: 'curseforge', version: f.displayName, icon: m.logo && m.logo.thumbnailUrl, url: m.links.websiteUrl, description: m.summary }, f.downloadUrl, f.fileName, ctx);
  for (const d of f.dependencies || []) {
    if (d.relationType !== 3 || C.find(inst, `curseforge-${d.modId}`)) continue;
    try { await cfInstall(inst, String(d.modId), ctx, key, seen); } catch (e) { ctx.log(`Dependency skipped: ${e.message}`, 'err'); }
  }
  return item;
}
async function hangarSearch(inst, q, o) {
  const p = new URLSearchParams({ limit: 25, offset: ((o.page || 1) - 1) * 25, platform: 'PAPER', sort: sortOf(HANGAR_SORTS, o) }); if (q) p.set('query', q);
  if (HANGAR_CATS.some((c) => c.id === (o.filter || {}).category)) p.set('category', o.filter.category);
  const r = await U.fetchJSON(`https://hangar.papermc.io/api/v1/projects?${p}`);
  return { items: r.result.map((p) => ({ id: `${p.namespace.owner}/${p.namespace.slug}`, name: p.name, author: p.namespace.owner, description: p.description, icon: p.avatarUrl, downloads: p.stats.downloads, url: `https://hangar.papermc.io/${p.namespace.owner}/${p.namespace.slug}` })), page: o.page || 1, total: r.pagination.count, pages: Math.max(1, Math.ceil(r.pagination.count / 25)) };
}
async function hangarInstall(inst, id, ctx) {
  const slug = id.split('/').pop();
  const vers = await U.fetchJSON(`https://hangar.papermc.io/api/v1/projects/${encodeURIComponent(slug)}/versions?limit=25&platform=PAPER`);
  const v = vers.result.find((x) => (x.platformDependencies.PAPER || []).some((pv) => pv === inst.version || inst.version.startsWith(pv.replace(/\.x$/, '')))) || vers.result[0];
  if (!v) throw new Error('No Paper version available.');
  const d = v.downloads.PAPER;
  if (!d.downloadUrl) throw new Error(`This plugin is only available from an external site: ${d.externalUrl}`);
  const p = await U.fetchJSON(`https://hangar.papermc.io/api/v1/projects/${encodeURIComponent(slug)}`);
  return saveJar(inst, { id: `hangar-${slug.toLowerCase()}`, name: p.name, source: 'hangar', version: v.name, icon: p.avatarUrl, url: `https://hangar.papermc.io/${id}`, description: p.description }, d.downloadUrl, d.fileInfo.name, ctx);
}
async function spigetSearch(inst, q, o) {
  const fields = 'id,name,tag,icon,downloads,external,premium,testedVersions,author'; const cat = SPIGET_CATS.find((c) => c.id === (o.filter || {}).category);
  const base = q ? `search/resources/${encodeURIComponent(q)}` : cat ? `categories/${cat.id}/resources` : 'resources/free';
  const r = await fetch(`https://api.spiget.org/v2/${base}?size=${PER}&page=${o.page || 1}&sort=${sortOf(SPIGET_SORTS, o)}&fields=${fields}`, { headers: { 'User-Agent': U.UA }, signal: AbortSignal.timeout(30000) });
  if (r.status === 404) return paged([], o, 0); if (!r.ok) throw new Error(`SpigotMC: ${r.status} ${r.statusText}`);
  const pages = Math.max(1, Number(r.headers.get('x-page-count')) || 1);
  const items = (await r.json()).filter((x) => !x.premium).map((x) => ({ id: String(x.id), name: x.name, description: x.tag, downloads: x.downloads,
    icon: x.icon && x.icon.data ? `data:image/png;base64,${x.icon.data}` : '', url: `https://www.spigotmc.org/resources/${x.id}/`, note: x.external ? 'External download — may not install' : '' }));
  return { items, page: o.page || 1, pages, total: null };
}
async function spigetInstall(inst, id, ctx) {
  const r = await U.fetchJSON(`https://api.spiget.org/v2/resources/${id}`);
  if (r.premium) throw new Error('Premium plugin — buy it on SpigotMC and upload the jar.');
  if (r.external) throw new Error(`This plugin is hosted on another site: ${r.file && r.file.externalUrl}. Download it there and drop the jar in.`);
  return saveJar(inst, { id: `spigot-${id}`, name: r.name, source: 'spigot', version: '', icon: r.icon && r.icon.data ? `data:image/png;base64,${r.icon.data}` : '', url: `https://www.spigotmc.org/resources/${id}/`, description: r.tag },
    `https://api.spiget.org/v2/resources/${id}/download`, `${U.safeName(r.name).replace(/\s+/g, '')}.jar`, ctx);
}
async function saveJar(inst, meta, url, filename, ctx) {
  const dir = contentDir(inst);
  if (!dir) throw new Error('Vanilla servers cannot load mods or plugins. Create a Paper/Purpur (plugins) or Fabric/Forge/NeoForge (mods) server.');
  if (C.find(inst, meta.id)) C.remove(inst, meta.id);
  const rel = path.join(dir, path.basename(filename).replace(/[<>:"|?*]/g, '_'));
  ctx.log(`Downloading ${meta.name}...`);
  await U.download(url, path.join(inst.dir, rel));
  const item = C.add(inst, { ...meta, kind: MODDED.has(inst.flavor) ? 'mod' : 'plugin', files: [rel], tags: [meta.source] });
  ctx.log(`Installed "${meta.name}".`);
  return item;
}

// ---------------------------------------------------------------- modpacks (.mrpack = Modrinth, .zip = CurseForge)
function copyOverrides(stage, inst) {
  let n = 0;
  for (const dir of ['overrides', 'server-overrides']) {
    const src = path.join(stage, dir); if (!fs.existsSync(src)) continue;
    fs.cpSync(src, inst.dir, { recursive: true, force: true }); n += U.walk(src).length;
  }
  return n;
}
async function readPack(file, filename, hub) {
  const stage = U.tmpPath('pack');
  await U.extract(file, stage);
  try {
    const mr = path.join(stage, 'modrinth.index.json');
    if (fs.existsSync(mr)) {
      const idx = U.readJSON(mr, {}); const d = idx.dependencies || {};
      if (d['quilt-loader']) throw new Error('This pack uses Quilt, which the hub does not support yet. Look for a Fabric version of the pack.');
      const flavor = d['fabric-loader'] ? 'fabric' : d.neoforge ? 'neoforge' : d.forge ? 'forge' : 'vanilla';
      const files = (idx.files || []).filter((f) => !(f.env && f.env.server === 'unsupported'));
      return { format: 'mrpack', name: idx.name || filename.replace(/\.\w+$/, ''), packVersion: idx.versionId, flavor, version: d.minecraft,
        loaderVersion: d['fabric-loader'] || d.neoforge || d.forge || null, count: files.length, skippedClientOnly: (idx.files || []).length - files.length };
    }
    const cf = path.join(stage, 'manifest.json');
    if (fs.existsSync(cf)) {
      const m = U.readJSON(cf, {});
      if (!m.minecraft) throw new Error('manifest.json is not a CurseForge Minecraft modpack.');
      if (hub && !hub.curseforgeKey) throw new Error('CurseForge modpacks need your free CurseForge API key to download the mods. Add it in Hub settings, then import the pack again.');
      const primary = (m.minecraft.modLoaders || []).find((l) => l.primary) || (m.minecraft.modLoaders || [])[0] || { id: 'vanilla' };
      const [loader, ...lv] = primary.id.split('-');
      if (loader === 'quilt') throw new Error('This pack uses Quilt, which the hub does not support yet.');
      return { format: 'curseforge', name: m.name || filename.replace(/\.\w+$/, ''), packVersion: m.version, flavor: ['forge', 'fabric', 'neoforge'].includes(loader) ? loader : 'vanilla',
        version: m.minecraft.version, loaderVersion: lv.join('-') || null, count: (m.files || []).filter((f) => f.required !== false).length };
    }
    throw new Error('Not a Minecraft modpack: expected a Modrinth .mrpack or a CurseForge modpack .zip (with manifest.json).');
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}
async function applyPack(inst, file, info, ctx, hub) {
  if (!MODDED.has(inst.flavor)) throw new Error('Modpacks need a Fabric, Forge or NeoForge server.');
  if (info.flavor !== inst.flavor || info.version !== inst.version) ctx.log(`Warning: this pack is for ${info.flavor} ${info.version}, but the server is ${inst.flavor} ${inst.version}. Mods may not load.`, 'err');
  const stage = U.tmpPath('pack'); await U.extract(file, stage);
  let ok = 0; const failed = []; let blocked = 0;
  try {
    if (info.format === 'mrpack') {
      const idx = U.readJSON(path.join(stage, 'modrinth.index.json'), {});
      const files = (idx.files || []).filter((f) => !(f.env && f.env.server === 'unsupported'));
      // Look up which Modrinth project each file belongs to, so mods show with their real names and icons.
      let byHash = {}, projects = {};
      try {
        const hashes = files.map((f) => f.hashes && f.hashes.sha1).filter(Boolean);
        byHash = await (await fetch('https://api.modrinth.com/v2/version_files', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': U.UA }, body: JSON.stringify({ hashes, algorithm: 'sha1' }) })).json();
        const ids = [...new Set(Object.values(byHash).map((v) => v.project_id))];
        for (let i = 0; i < ids.length; i += 100) for (const p of await U.fetchJSON(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(ids.slice(i, i + 100)))}`)) projects[p.id] = p;
      } catch {}
      for (const [n, f] of files.entries()) {
        const rel = path.normalize(f.path);
        if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
        ctx.log(`[${n + 1}/${files.length}] ${path.basename(rel)}`, 'steam');
        try {
          await U.download(f.downloads[0], path.join(inst.dir, rel));
          const v = byHash[f.hashes && f.hashes.sha1]; const p = v && projects[v.project_id];
          if (/^mods[\\/]/i.test(rel)) C.add(inst, { id: p ? `modrinth-${p.id}` : `pack-${U.safeName(path.basename(rel)).toLowerCase()}`, name: p ? p.title : path.basename(rel, '.jar'), source: 'modpack', version: v ? v.version_number : '',
            icon: p ? p.icon_url : '', url: p ? `https://modrinth.com/mod/${p.slug}` : '', description: p ? p.description : `From modpack ${info.name}`, kind: 'mod', files: [rel], tags: ['modpack'] });
          ok++;
        } catch (e) { failed.push(path.basename(rel)); ctx.log(`Failed: ${path.basename(rel)} (${e.message})`, 'err'); }
      }
    } else {
      const m = U.readJSON(path.join(stage, 'manifest.json'), {});
      const ids = (m.files || []).filter((f) => f.required !== false).map((f) => f.fileID);
      const files = []; const mods = {};
      for (let i = 0; i < ids.length; i += 50) files.push(...await cfApi('/mods/files', hub.curseforgeKey, { fileIds: ids.slice(i, i + 50) }));
      const modIds = [...new Set(files.map((f) => f.modId))];
      for (let i = 0; i < modIds.length; i += 50) for (const md of await cfApi('/mods', hub.curseforgeKey, { modIds: modIds.slice(i, i + 50) })) mods[md.id] = md;
      for (const [n, f] of files.entries()) {
        const md = mods[f.modId] || {};
        // Skip resource packs/shaders (classId 6 = mods) and client-only files.
        if (md.classId && md.classId !== 6) continue;
        if ((f.gameVersions || []).includes('Client') && !(f.gameVersions || []).includes('Server')) { ctx.log(`Skipping client-only ${f.fileName}`, 'steam'); continue; }
        if (!f.downloadUrl) { addBlocked(inst, f, md, 'modpack'); blocked++; ctx.log(`${md.name || f.fileName} has to be downloaded by hand (its author only allows CurseForge's own site).`, 'err'); continue; }
        const rel = path.join('mods', path.basename(f.fileName));
        ctx.log(`[${n + 1}/${files.length}] ${f.fileName}`, 'steam');
        try {
          await U.download(f.downloadUrl, path.join(inst.dir, rel));
          C.add(inst, { id: `curseforge-${f.modId}`, name: md.name || f.fileName, source: 'modpack', version: f.displayName, icon: md.logo && md.logo.thumbnailUrl, url: md.links && md.links.websiteUrl, description: md.summary || `From modpack ${info.name}`, kind: 'mod', files: [rel], tags: ['modpack'] });
          ok++;
        } catch (e) { failed.push(f.fileName); ctx.log(`Failed: ${f.fileName} (${e.message})`, 'err'); }
      }
    }
    const ov = copyOverrides(stage, inst);
    ctx.log(`Modpack "${info.name}": ${ok} mods installed${failed.length ? `, ${failed.length} failed` : ''}, ${ov} config/override files copied.`, failed.length ? 'err' : 'resp');
    if (blocked) ctx.log(`${blocked} mod${blocked > 1 ? 's' : ''} left to download by hand: open the Mods tab, use the links there, then click "Check my Downloads folder".`, 'err');
    return { installed: ok, failed, blocked };
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}
async function packSearch(source, q, hub, o = {}) {
  const F = o.filter || {}; const loader = PACK_LOADER.some((l) => l.id === F.loader) ? F.loader : null; const ver = /^[\w.]+$/.test(F.version || '') ? F.version : null;
  if (source === 'modrinth') {
    const facets = [['project_type:modpack'], loader ? [`categories:${loader}`] : ['categories:fabric', 'categories:forge', 'categories:neoforge']];
    if (ver) facets.push([`versions:${ver}`]); if (MR_PACKS.some((c) => c.id === F.category)) facets.push([`categories:${F.category}`]);
    return modrinthFind(facets, q, o, (h) => ({ id: h.project_id, name: h.title, author: h.author, description: h.description, icon: h.icon_url, downloads: h.downloads, url: `https://modrinth.com/modpack/${h.slug}`, note: `Minecraft ${(h.versions || []).slice(-1)[0] || ''}` }));
  }
  if (source === 'curseforge') {
    if (!hub.curseforgeKey) throw new Error('Add your CurseForge API key in Hub settings to browse CurseForge modpacks.');
    return cfFind({ classId: 4471, ...(ver ? { gameVersion: ver } : {}), ...(loader ? { modLoaderType: CF_LOADER[loader] } : {}) }, hub.curseforgeKey, q, o);
  }
  return [];
}
async function packSources(hub) {
  const list = await mcVersions().catch(() => []); const version = { id: 'version', name: 'Minecraft version', options: opt(list.map((v) => [v, v])) }; const loader = { id: 'loader', name: 'Loader', options: PACK_LOADER };
  const cats = hub.curseforgeKey ? await cfCategories(4471, hub.curseforgeKey).catch(() => []) : [];
  return [{ id: 'modrinth', name: 'Modrinth', kind: 'search', sorts: MR_SORTS, filters: [version, loader, { id: 'category', name: 'Category', options: MR_PACKS }] },
    { id: 'curseforge', name: 'CurseForge', kind: 'search', needsKey: !hub.curseforgeKey, sorts: CF_SORTS, filters: [version, loader, ...(cats.length ? [{ id: 'category', name: 'Category', options: cats }] : [])] }];
}
// Every version of a pack this hub can run, newest first: { id, name, mc, loader, type, date }
const PACK_LOADERS = ['fabric', 'forge', 'neoforge'];
async function packVersions(source, ref, hub) {
  let out = [];
  if (source === 'modrinth') {
    out = (await U.fetchJSON(`https://api.modrinth.com/v2/project/${encodeURIComponent(ref)}/version`)).map((v) => ({ id: v.id, name: v.version_number, mc: (v.game_versions || []).slice(-1)[0], loader: (v.loaders || []).find((l) => PACK_LOADERS.includes(l)), type: v.version_type, date: v.date_published }));
    out = out.filter((v) => v.loader);
  } else if (source === 'curseforge') {
    for (let index = 0; index < 200; index += 50) {
      const page = await cfApi(`/mods/${encodeURIComponent(ref)}/files?pageSize=50&index=${index}`, hub.curseforgeKey);
      out.push(...page.map((f) => { const gv = (f.gameVersions || []).map((x) => x.toLowerCase()); return { id: String(f.id), name: f.displayName || f.fileName, mc: gv.find((x) => /^\d+\.\d+/.test(x)), loader: PACK_LOADERS.find((l) => gv.includes(l)) || (gv.includes('quilt') ? 'quilt' : ''), type: { 1: 'release', 2: 'beta', 3: 'alpha' }[f.releaseType], date: f.fileDate }; }));
      if (page.length < 50) break;
    }
    out = out.filter((v) => v.loader !== 'quilt');
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
async function packFetch(source, ref, hub, ctx, version) {
  const file = U.tmpPath('pack');
  if (source === 'modrinth') {
    const vers = await U.fetchJSON(`https://api.modrinth.com/v2/project/${encodeURIComponent(ref)}/version`);
    const v = version ? vers.find((x) => x.id === version) : vers.find((x) => x.version_type === 'release') || vers[0]; if (!v) throw new Error(version ? "That version of the modpack isn't available any more." : 'This modpack has no versions.');
    const f = v.files.find((x) => x.primary) || v.files[0];
    ctx.log(`Downloading modpack ${f.filename}...`);
    await U.download(f.url, file); return { file, filename: f.filename };
  }
  if (source === 'curseforge') {
    const files = version ? [await cfApi(`/mods/${encodeURIComponent(ref)}/files/${encodeURIComponent(version)}`, hub.curseforgeKey)] : await cfApi(`/mods/${encodeURIComponent(ref)}/files?pageSize=10`, hub.curseforgeKey);
    const f = version ? files[0] : files.find((x) => x.releaseType === 1) || files[0]; if (!f) throw new Error('This modpack has no files.');
    ctx.log(`Downloading modpack ${f.fileName}...`);
    if (!f.downloadUrl) throw new Error("This pack's author only allows downloads from CurseForge's own site. Download the pack there, then use Import modpack and drop the file in.");
    await U.download(f.downloadUrl, file);
    return { file, filename: f.fileName };
  }
  throw new Error('Unknown modpack source');
}

// ---------------------------------------------------------------- worlds
const props = (inst) => U.readKV(propsFile(inst));
const isWorld = (d) => fs.existsSync(path.join(d, 'level.dat'));

// ---------------------------------------------------------------- whitelist and bans
// The server keeps them in whitelist.json and banned-players.json. While it runs, its own commands change them (it rewrites the files);
// while it's stopped, BSSU edits the files, looking the player up at Mojang like the server would.
const A = require('../lib/access');
const jsonList = (inst, f) => { try { const v = JSON.parse(fs.readFileSync(path.join(inst.dir, f), 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveList = (inst, f, l) => fs.writeFileSync(path.join(inst.dir, f), JSON.stringify(l, null, 2));
const online = (inst) => String(props(inst)['online-mode'] ?? 'true') !== 'false';
const mcName = (n) => { const t = String(n || '').trim(); if (!/^[A-Za-z0-9_]{2,16}$/.test(t)) throw new Error('Type a Minecraft player name (letters, numbers and _).'); return t; };
// After a command the server writes the file a moment later; wait for the change so the list shown is up to date.
async function settle(inst, f, test) { for (let i = 0; i < 20; i++) { if (test(jsonList(inst, f))) return; await U.sleep(150); } }
const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const mcAccess = {
  whitelist: {
    hint: 'Minecraft player name',
    note: 'Only players on this list can join while it is on. Server operators can always join.',
    on: (inst) => String(props(inst)['white-list']) === 'true',
    async setOn(inst, on, ctx) {
      if (ctx.running) ctx.send(on ? 'whitelist on' : 'whitelist off');
      // enforce-whitelist kicks players who are already on and not on the list.
      U.writeKV(propsFile(inst), { 'white-list': on ? 'true' : 'false', 'enforce-whitelist': on ? 'true' : 'false' });
    },
    list: (inst) => jsonList(inst, 'whitelist.json').map((p) => ({ id: p.name, name: p.name })),
    async add(inst, who, ctx) {
      const n = mcName(who); if (jsonList(inst, 'whitelist.json').some((p) => sameName(p.name, n))) return { name: n };
      if (ctx.running) { ctx.send(`whitelist add ${n}`); await settle(inst, 'whitelist.json', (l) => l.some((p) => sameName(p.name, n))); return { name: n }; }
      const p = await A.minecraftId(n, online(inst)); saveList(inst, 'whitelist.json', [...jsonList(inst, 'whitelist.json'), p]); return p;
    },
    async remove(inst, id, ctx) {
      if (ctx.running) { ctx.send(`whitelist remove ${mcName(id)}`); return settle(inst, 'whitelist.json', (l) => !l.some((p) => sameName(p.name, id))); }
      saveList(inst, 'whitelist.json', jsonList(inst, 'whitelist.json').filter((p) => !sameName(p.name, id)));
    },
  },
  bans: {
    hint: 'Minecraft player name',
    list: (inst) => jsonList(inst, 'banned-players.json').map((p) => ({ id: p.name, name: p.name, detail: [p.reason && p.reason !== 'Banned by an operator.' ? p.reason : '', p.created ? 'since ' + p.created.slice(0, 10) : ''].filter(Boolean).join(' · ') })),
    async add(inst, who, ctx) {
      const n = mcName(who); if (jsonList(inst, 'banned-players.json').some((p) => sameName(p.name, n))) return { name: n };
      if (ctx.running) { ctx.send(`ban ${n}`); await settle(inst, 'banned-players.json', (l) => l.some((p) => sameName(p.name, n))); return { name: n }; }
      const p = await A.minecraftId(n, online(inst)); const now = new Date().toISOString().replace('T', ' ').replace(/\..*/, ' +0000');
      saveList(inst, 'banned-players.json', [...jsonList(inst, 'banned-players.json'), { ...p, created: now, source: 'BSSU', expires: 'forever', reason: 'Banned by an operator.' }]); return p;
    },
    async remove(inst, id, ctx) {
      if (ctx.running) { ctx.send(`pardon ${mcName(id)}`); return settle(inst, 'banned-players.json', (l) => !l.some((p) => sameName(p.name, id))); }
      saveList(inst, 'banned-players.json', jsonList(inst, 'banned-players.json').filter((p) => !sameName(p.name, id)));
    },
  },
};

module.exports = {
  id: 'minecraft',
  name: 'Minecraft',
  description: 'Minecraft Java Edition server: Vanilla, Paper, Purpur, Fabric, Forge or NeoForge.',
  defaultPort: 25565, protocol: 'TCP', maxPlayersLimit: 1000,
  flavors: [
    { id: 'paper', name: 'Paper', description: 'Fast, supports Bukkit/Spigot/Paper plugins. Best for most servers.', content: 'plugins' },
    { id: 'purpur', name: 'Purpur', description: 'Paper fork with extra config options. Plugins.', content: 'plugins' },
    { id: 'fabric', name: 'Fabric', description: 'Lightweight mod loader. Mods from Modrinth/CurseForge.', content: 'mods' },
    { id: 'neoforge', name: 'NeoForge', description: 'Modern Forge fork for big modpacks. Mods.', content: 'mods' },
    { id: 'forge', name: 'Forge', description: 'Classic mod loader. Mods.', content: 'mods' },
    { id: 'vanilla', name: 'Vanilla', description: 'Official Mojang server, no mods or plugins.', content: null },
  ],
  versions,
  defaults: () => ({ maxPlayers: 20, memoryMB: 4096, jvmArgs: '', eulaAccepted: false }),
  install,
  installed: (inst) => !!inst.launch && fs.existsSync(path.join(inst.dir, inst.launch.jar || inst.launch.argsFile)),
  async launch(inst, ctx) {
    if (!inst.eulaAccepted) throw new Error('Accept the Minecraft EULA in this server\'s Options before starting.');
    fs.writeFileSync(path.join(inst.dir, 'eula.txt'), '# Accepted in BSSU (https://aka.ms/MinecraftEULA)\r\neula=true\r\n');
    if (!inst.java || !fs.existsSync(inst.java)) inst.java = await U.ensureJava(await javaFor(inst.version), ctx.log);
    U.writeKV(propsFile(inst), { 'server-port': inst.port, 'max-players': inst.maxPlayers });
    const mem = Math.max(512, Number(inst.memoryMB) || 4096);
    const args = [`-Xms${Math.min(mem, 1024)}M`, `-Xmx${mem}M`, ...String(inst.jvmArgs || '').split(/\s+/).filter(Boolean)];
    if (inst.launch.argsFile) args.push(`@${inst.launch.argsFile}`); else args.push('-jar', inst.launch.jar);
    args.push('nogui');
    return { cmd: inst.java, args, cwd: inst.dir };
  },
  ready: /Done \([\d.,]+s\)!/,
  async stop(inst, ctx) { ctx.send('stop'); },
  async command(inst, cmd, ctx) { ctx.send(cmd.replace(/^\//, '')); },
  quickCommands: [{ label: 'Save', cmd: 'save-all' }, { label: 'List players', cmd: 'list' }, { label: 'Day', cmd: 'time set day' }, { label: 'Clear weather', cmd: 'weather clear' }],
  broadcast: (msg) => `say ${msg}`,
  help: ['list', 'say <message>', 'op <player>', 'deop <player>', 'kick <player> [reason]', 'ban <player>', 'pardon <player>', 'whitelist add|remove <player>', 'gamemode <mode> <player>', 'time set day|night', 'weather clear', 'save-all', 'stop'],
  async stats(inst, ctx) {
    const p = props(inst);
    const out = { maxPlayers: Number(p['max-players']) || inst.maxPlayers, version: `${inst.flavor} ${inst.version}` };
    const pl = ctx.cache.players; if (pl) out.players = pl.length;
    return out;
  },
  async players(inst, ctx) {
    const lines = await ctx.capture('list', /players online/i, 3000);
    const line = lines.find((l) => /players online/i.test(l)) || '';
    const names = (line.split(/online:?/i)[1] || '').split(',').map((s) => s.trim()).filter(Boolean);
    ctx.cache.players = names;
    return names.map((n) => ({ name: n, id: n }));
  },
  async kick(inst, id, ctx) { ctx.send(`kick ${id}`); },
  async ban(inst, id, ctx) { ctx.send(`ban ${id}`); },
  playerActions: [{ label: 'Op', cmd: 'op {id}' }, { label: 'Deop', cmd: 'deop {id}' }],
  access: mcAccess,

  // Options and the Settings tab show the same port and player limit.
  onOptionsChanged(inst) { if (fs.existsSync(propsFile(inst))) U.writeKV(propsFile(inst), { 'server-port': inst.port, 'max-players': inst.maxPlayers }); },
  settings: {
    get(inst) {
      const p = props(inst);
      if (!Object.keys(p).length) return null;
      return Object.entries(p).map(([k, v]) => {
        let type = 'text', value = v;
        if (v === 'true' || v === 'false') { type = 'bool'; value = v === 'true'; }
        else if (SELECTS[k]) type = 'select';
        else if (/^-?\d+$/.test(v) && !/seed/.test(k)) { type = 'num'; value = Number(v); }
        return { key: k, label: LABELS[k] || k.replace(/[.\-]/g, ' ').replace(/^./, (c) => c.toUpperCase()), type, value, options: SELECTS[k], quick: QUICK.includes(k), order: QUICK.indexOf(k) };
      });
    },
    set(inst, values) {
      const out = {};
      for (const [k, v] of Object.entries(values)) out[k] = typeof v === 'boolean' ? String(v) : String(v);
      if (out['max-players']) inst.maxPlayers = Number(out['max-players']) || inst.maxPlayers;
      if (out['server-port']) inst.port = Number(out['server-port']) || inst.port;
      U.writeKV(propsFile(inst), out);
    },
  },

  worlds: {
    createFields: [
      { key: 'name', label: 'World name', type: 'text' },
      { key: 'seed', label: 'Seed (optional)', type: 'text' },
      { key: 'type', label: 'World type', type: 'select', options: ['normal', 'flat', 'large_biomes', 'amplified'] },
    ],
    list(inst) {
      const active = props(inst)['level-name'] || 'world';
      const dirs = fs.existsSync(inst.dir) ? fs.readdirSync(inst.dir).filter((d) => isWorld(path.join(inst.dir, d))) : [];
      if (!dirs.includes(active)) dirs.push(active);
      return dirs.map((d) => {
        const p = path.join(inst.dir, d); const exists = isWorld(p);
        return { id: d, name: d, active: d === active, size: exists ? U.dirSize(p) : 0, modified: exists ? fs.statSync(path.join(p, 'level.dat')).mtimeMs : null, pending: !exists };
      });
    },
    create(inst, opts) {
      const name = U.safeName(opts.name || `world-${Date.now()}`).replace(/\s+/g, '_');
      if (isWorld(path.join(inst.dir, name))) throw new Error('A world with that name already exists.');
      U.writeKV(propsFile(inst), { 'level-name': name, 'level-seed': opts.seed || '', 'level-type': `minecraft\\:${opts.type || 'normal'}` });
      return { id: name, note: 'The new world is generated the next time the server starts.' };
    },
    activate(inst, id) { U.writeKV(propsFile(inst), { 'level-name': id }); },
    remove(inst, id) {
      if (id === (props(inst)['level-name'] || 'world')) throw new Error('Switch to another world before deleting this one.');
      const p = path.join(inst.dir, id); if (!isWorld(p)) throw new Error('Not a world folder.');
      fs.rmSync(p, { recursive: true, force: true });
    },
    dir: (inst, id) => path.join(inst.dir, id),
  },
  backupDir: (inst) => path.join(inst.dir, props(inst)['level-name'] || 'world'),

  modpack: {
    accept: '.mrpack,.zip',
    formats: 'Modrinth modpacks (.mrpack) or CurseForge modpacks (.zip with manifest.json). A new server gets the pack\'s exact loader and Minecraft version.',
    sources: packSources,
    createsServer: true,
    search: (source, q, hub, o) => packSearch(source, q, hub, o),
    versions: (source, ref, hub) => packVersions(source, ref, hub),
    fetch: (source, ref, hub, ctx, version) => packFetch(source, ref, hub, ctx, version),
    read: (file, filename, hub) => readPack(file, filename, hub),
    newServer: (info) => ({ flavor: info.flavor, version: info.version, loaderVersion: info.loaderVersion, memoryMB: 6144 }),
    apply: (inst, file, filename, info, ctx, hub) => applyPack(inst, file, info, ctx, hub),
  },

  content: {
    label: (inst) => (MODDED.has(inst.flavor) ? 'Mods' : PLUGIN.has(inst.flavor) ? 'Plugins' : 'Mods & plugins'),
    async sources(inst, hub) {
      if (!contentDir(inst)) return [];
      const cats = hub.curseforgeKey ? await cfCategories(MODDED.has(inst.flavor) ? 6 : 5, hub.curseforgeKey).catch(() => []) : []; const by = (options) => [{ id: 'category', name: 'Category', options }];
      const s = [{ id: 'modrinth', name: 'Modrinth', description: `${MODDED.has(inst.flavor) ? 'Mods' : 'Plugins'} for ${inst.flavor} ${inst.version}, with dependencies.`, sorts: MR_SORTS, filters: by(MR_MODS) },
        { id: 'curseforge', name: 'CurseForge', description: MODDED.has(inst.flavor) ? 'Mods (needs a free API key in Hub settings).' : 'Bukkit plugins (dev.bukkit.org; needs a free API key in Hub settings).', needsKey: !hub.curseforgeKey, sorts: CF_SORTS, filters: cats.length ? by(cats) : [] }];
      if (PLUGIN.has(inst.flavor)) s.push({ id: 'hangar', name: 'Hangar', description: 'PaperMC\'s official plugin site.', sorts: HANGAR_SORTS, filters: by(HANGAR_CATS) }, { id: 'spigot', name: 'SpigotMC', description: 'Spigot/Bukkit plugins (free, direct downloads only).', sorts: SPIGET_SORTS, filters: by(SPIGET_CATS).map((f) => ({ ...f, notWithSearch: true })) });
      return s;
    },
    banner(inst) { return contentDir(inst) ? null : 'This is a Vanilla server, which cannot run mods or plugins. Create a Paper/Purpur server for plugins, or Fabric/Forge/NeoForge for mods.'; },
    blocked: (inst) => blockedList(inst),
    findBlocked: (inst, ctx, from) => findBlocked(inst, ctx, from),
    dismissBlocked: (inst) => fs.rmSync(blockedFile(inst), { force: true }),
    async search(inst, source, q, hub, o = {}) {
      if (source === 'modrinth') return modrinthSearch(inst, q, o);
      if (source === 'curseforge') { if (!hub.curseforgeKey) throw new Error('Add your CurseForge API key in Hub settings (free from console.curseforge.com).'); return cfSearch(inst, q, hub.curseforgeKey, o); }
      if (source === 'hangar') return hangarSearch(inst, q, o);
      if (source === 'spigot') return spigetSearch(inst, q, o);
      return [];
    },
    async install(inst, source, item, ctx, hub) {
      if (source === 'modrinth') return modrinthInstall(inst, item.id, ctx);
      if (source === 'curseforge') return cfInstall(inst, item.id, ctx, hub.curseforgeKey);
      if (source === 'hangar') return hangarInstall(inst, item.id, ctx);
      if (source === 'spigot') return spigetInstall(inst, item.id, ctx);
      throw new Error('Unknown source');
    },
    async installFile(inst, file, filename, meta, ctx) {
      const dir = contentDir(inst); if (!dir) throw new Error('Vanilla servers cannot load mods or plugins.');
      if (!/\.jar$/i.test(filename)) throw new Error('Minecraft mods and plugins are .jar files.');
      const rel = path.join(dir, path.basename(filename));
      fs.copyFileSync(file, path.join(inst.dir, rel));
      const name = filename.replace(/\.jar$/i, '');
      return C.add(inst, { id: 'file-' + U.safeName(name).toLowerCase(), name, source: meta.source || 'file', url: meta.url || '', kind: MODDED.has(inst.flavor) ? 'mod' : 'plugin', files: [rel], tags: [meta.source || 'file'] });
    },
    accept: '.jar',
    untracked(inst) { const d = contentDir(inst); return d ? C.untracked(inst, [d], (n) => /\.jar$/i.test(n)) : []; },
    configFiles(inst, item) {
      // Look for config files/folders whose name matches the mod/plugin.
      const key = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const short = key.slice(0, Math.max(4, Math.min(key.length, 8)));
      const out = [];
      for (const base of ['config', 'plugins', 'defaultconfigs']) {
        const d = path.join(inst.dir, base); if (!fs.existsSync(d)) continue;
        for (const f of U.walk(d)) {
          const norm = f.toLowerCase().replace(/[^a-z0-9/\\]/g, '');
          if (/\.(ya?ml|json5?|toml|properties|cfg|conf|txt|ini)$/i.test(f) && (norm.includes(key) || norm.split(/[\\/]/)[0].startsWith(short))) out.push(path.join(base, f));
        }
      }
      return out.slice(0, 50);
    },
  },
};
module.exports.curseforge = { api: cfApi, find: cfFind, sorts: CF_SORTS };   // also used by Hytale
