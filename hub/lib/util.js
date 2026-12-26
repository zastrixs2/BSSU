// Shared helpers: downloads, archives, processes, SteamCMD, Java.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');           // E:\GameServers
const HUB = path.join(ROOT, 'hub');
const DATA = path.join(HUB, 'data');
const TOOLS = path.join(ROOT, 'tools');
const SERVERS = path.join(ROOT, 'servers');
const BACKUPS = path.join(ROOT, 'backups');
const TMP = path.join(DATA, 'tmp');
const STEAMCMD = path.join(TOOLS, 'steamcmd', 'steamcmd.exe');
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const UA = 'BSSU/1.0 (local server manager)';
for (const d of [DATA, TOOLS, SERVERS, BACKUPS, TMP]) fs.mkdirSync(d, { recursive: true });

const readJSON = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJSON = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
const safeName = (s) => String(s || '').replace(/[^\w.\- ]+/g, '_').trim().slice(0, 80) || 'item';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmpPath = (name = '') => path.join(TMP, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${name ? '-' + safeName(name) : ''}`);

async function fetchJSON(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${new URL(url).host}: ${r.status} ${r.statusText}`);
  return r.json();
}
async function fetchText(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${new URL(url).host}: ${r.status} ${r.statusText}`);
  return r.text();
}
// Download to a file; returns the server-suggested filename.
async function download(url, dest, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, redirect: 'follow' });
  if (!r.ok) throw new Error(`Download failed (${r.status} ${r.statusText}): ${url}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  const reader = r.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; if (!out.write(value)) await new Promise((res) => out.once('drain', res)); }
  await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  const cd = r.headers.get('content-disposition') || '';
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i);
  return m ? decodeURIComponent(m[1]) : decodeURIComponent(path.basename(new URL(r.url).pathname));
}
function extract(archive, dest) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(dest, { recursive: true });
    execFile(TAR, ['-xf', archive, '-C', dest], { windowsHide: true, maxBuffer: 1 << 26 }, (e, _o, err) => (e ? reject(new Error(`Could not extract ${path.basename(archive)}: ${err || e.message}`)) : resolve()));
  });
}
function walk(d, base = d, out = []) {
  if (!fs.existsSync(d)) return out;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p));
  }
  return out;
}
function dirSize(d) {
  let s = 0;
  if (!fs.existsSync(d)) return 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    try { s += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } catch {}
  }
  return s;
}
// Run a process to completion, streaming lines to onLine. Resolves with the exit code.
// Downloaders that are working on a server folder, so deleting that server can stop them.
const jobs = new Set(); const cancelled = new Set();
const worksOn = (j, dir) => j.owner === dir || j.args.includes(dir) || String(j.cwd || '').startsWith(dir);
function cancelRuns(dir) {
  cancelled.add(dir);
  for (const j of jobs) if (worksOn(j, dir)) execFile('taskkill', ['/PID', String(j.p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  return () => cancelled.delete(dir);
}
function run(cmd, args, { owner, ...opts } = {}, onLine = () => {}) {
  return new Promise((resolve, reject) => {
    const job = { owner, args, cwd: opts.cwd }; if ([...cancelled].some((d) => worksOn(job, d))) throw new Error('This server was deleted.');
    const p = job.p = spawn(cmd, args, { windowsHide: true, ...opts }); jobs.add(job); p.once('close', () => jobs.delete(job)); p.once('error', () => jobs.delete(job));
    const pipe = (s) => { let rest = ''; s.on('data', (d) => { const ls = (rest + d.toString()).split(/\r?\n|\r/); rest = ls.pop(); ls.forEach((l) => l.trim() && onLine(l)); }); };
    pipe(p.stdout); pipe(p.stderr);
    p.on('error', reject);
    p.on('exit', (code) => resolve(code));
  });
}

// ---- SteamCMD
async function ensureSteamCmd(log) {
  if (fs.existsSync(STEAMCMD)) return STEAMCMD;
  log('Downloading SteamCMD...');
  const zip = tmpPath('steamcmd.zip');
  await download('https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip', zip);
  await extract(zip, path.dirname(STEAMCMD));
  fs.rmSync(zip, { force: true });
  return STEAMCMD;
}
// SteamCMD can't run twice at once from one folder (two at once fail with 'Failed to load steamconsole.dll'), so downloads take turns.
let steamQueue = Promise.resolve(); let steamBusy = 0;
function steamcmd(args, log) {
  if (steamBusy++) log('Waiting for another Steam download to finish first...');
  const run = steamQueue.then(() => steamcmdNow(args, log)); steamQueue = run.catch(() => {}).finally(() => { steamBusy--; }); return run;
}
async function steamcmdNow(args, log) {
  const exe = await ensureSteamCmd(log);
  // Always an anonymous Steam login (no account needed). SteamCMD requires +force_install_dir BEFORE +login.
  const pre = []; const rest = [];
  for (let i = 0; i < args.length; i++) { if (args[i] === '+force_install_dir') { pre.push(args[i], args[i + 1]); i++; } else rest.push(args[i]); }
  let lowDisk = false;
  const code = await run(exe, [...pre, '+login', 'anonymous', ...rest, '+quit'], { cwd: path.dirname(exe) }, (l) => { if (/state is 0x202|Not enough disk space/i.test(l)) lowDisk = true; log(l, 'steam'); });
  if (lowDisk) throw new Error('Not enough free disk space for this download. Free up some space on this drive (Steam needs roughly twice the game size while downloading) and click Install / Update again.');
  // SteamCMD exits 7 after self-updating on its first run; anything else non-zero is a failure.
  if (code !== 0 && code !== 7) throw new Error(`SteamCMD exited with code ${code}`);
  return code;
}

// ---- Java (for Minecraft). Uses a matching system Java if present, otherwise downloads Temurin into tools/java/<major>.
function javaMajorOf(exe) {
  return new Promise((resolve) => {
    execFile(exe, ['-version'], { windowsHide: true }, (e, out, err) => {
      const m = String(err || out).match(/version "(\d+)(?:\.(\d+))?/);
      if (!m) return resolve(0);
      resolve(m[1] === '1' ? Number(m[2]) : Number(m[1]));
    });
  });
}
async function ensureJava(major, log) {
  const local = path.join(TOOLS, 'java', String(major), 'bin', 'java.exe');
  if (fs.existsSync(local)) return local;
  // Check common system installs.
  const candidates = [];
  for (const base of ['C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java', 'C:\\Program Files\\Microsoft', 'C:\\Program Files\\Zulu']) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base)) { const j = path.join(base, d, 'bin', 'java.exe'); if (fs.existsSync(j)) candidates.push(j); }
  }
  for (const j of candidates) if ((await javaMajorOf(j)) === major) return j;
  log(`Downloading Java ${major} (Eclipse Temurin)...`);
  const assets = await fetchJSON(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?os=windows&architecture=x64&image_type=jre`);
  let pkg = assets[0] && assets[0].binary.package;
  if (!pkg) {
    const jdk = await fetchJSON(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?os=windows&architecture=x64&image_type=jdk`);
    pkg = jdk[0] && jdk[0].binary.package;
  }
  if (!pkg) throw new Error(`No Java ${major} build found for Windows.`);
  const zip = tmpPath(pkg.name);
  await download(pkg.link, zip);
  const stage = tmpPath('java');
  await extract(zip, stage);
  const inner = fs.readdirSync(stage).find((d) => fs.existsSync(path.join(stage, d, 'bin', 'java.exe')));
  if (!inner) throw new Error('Java archive layout not recognised.');
  fs.mkdirSync(path.join(TOOLS, 'java'), { recursive: true });
  fs.renameSync(path.join(stage, inner), path.join(TOOLS, 'java', String(major)));
  fs.rmSync(stage, { recursive: true, force: true }); fs.rmSync(zip, { force: true });
  log(`Java ${major} installed.`);
  return local;
}

// ---- key=value files (server.properties, serverconfig.txt) preserving comments/order
function readKV(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line || /^\s*[#;]/.test(line)) continue;
    const i = line.indexOf('='); if (i < 0) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1);
  }
  return out;
}
function writeKV(file, updates) {
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const done = new Set();
  const res = lines.map((line) => {
    // also replace commented-out "#key=value" defaults (serverconfig.txt style)
    const m = line.match(/^\s*#?\s*([\w.\-]+)=/);
    if (m && m[1] in updates && !done.has(m[1]) && (!line.trim().startsWith('#') || !(m[1] in readKV(file)))) {
      done.add(m[1]); return `${m[1]}=${updates[m[1]]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(updates)) if (!done.has(k)) res.push(`${k}=${v}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, res.join('\r\n').replace(/(\r\n)+$/, '') + '\r\n');
}

// .NET runtime (tModLoader needs 8, TShock 9). Uses a system install if it has that major version,
// otherwise installs it per-user into tools/dotnet with Microsoft's official dotnet-install script (no admin).
async function ensureDotnet(major, log = () => {}) {
  const local = path.join(TOOLS, 'dotnet');
  const has = (root) => fs.existsSync(path.join(root, 'shared', 'Microsoft.NETCore.App')) && fs.readdirSync(path.join(root, 'shared', 'Microsoft.NETCore.App')).some((v) => v.split('.')[0] === String(major));
  const sys = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'dotnet');
  if (has(sys)) return { exe: path.join(sys, 'dotnet.exe'), root: sys };
  if (has(local)) return { exe: path.join(local, 'dotnet.exe'), root: local };
  log(`Downloading the .NET ${major} runtime (one time, ~30 MB)...`);
  const script = tmpPath('dotnet-install.ps1');
  await download('https://dot.net/v1/dotnet-install.ps1', script);
  await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Runtime', 'dotnet', '-Channel', `${major}.0`, '-InstallDir', local, '-NoPath'], {}, log);
  fs.rmSync(script, { force: true });
  if (!has(local)) throw new Error(`.NET ${major} install failed.`);
  return { exe: path.join(local, 'dotnet.exe'), root: local };
}

// Installs or updates a dedicated server from Steam, then clears Steam's leftover download files so nothing is stored twice.
async function steamApp(app, dir, log, { branch, validate = true } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const args = ['+force_install_dir', dir, '+app_update', String(app), ...(branch ? ['-beta', branch] : []), ...(validate ? ['validate'] : [])];
  let ok = false;
  for (let i = 0; i < 3 && !ok; i++) {
    if (i) log('Steam stopped before it was done. Trying again...');
    let err = null;
    try { await steamcmd(args, (l, k) => { if (/^Success! App/i.test(l.trim())) ok = true; log(l, k); }); } catch (e) { if (/disk space/i.test(e.message)) throw e; err = e; }
    if (!ok && i === 2) throw err || new Error("Steam couldn't finish the download. Check your internet connection and try again.");
  }
  for (const d of ['downloading', 'temp']) fs.rmSync(path.join(dir, 'steamapps', d), { recursive: true, force: true });
}
// Newest release of a GitHub project: { tag, assets: [{ name, url }] }. Falls back to the release page when GitHub's hourly API limit is used up.
async function githubLatest(repo) {
  try {
    const r = await fetchJSON(`https://api.github.com/repos/${repo}/releases/latest`);
    return { tag: r.tag_name, assets: r.assets.map((a) => ({ name: a.name, url: a.browser_download_url, digest: a.digest })) };
  } catch (e) {
    const r = await fetch(`https://github.com/${repo}/releases/latest`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    const tag = (r.url.match(/\/releases\/tag\/([^?#]+)/) || [])[1]; if (!r.ok || !tag) throw new Error(`No download found for ${repo} (${e.message}).`);
    const html = await fetchText(`https://github.com/${repo}/releases/expanded_assets/${tag}`);
    const assets = [...new Set([...html.matchAll(/href="(\/[^"]+\/releases\/download\/[^"]+)"/g)].map((m) => m[1]))].map((p) => ({ name: decodeURIComponent(p.split('/').pop()), url: 'https://github.com' + p }));
    return { tag: decodeURIComponent(tag), assets };
  }
}

module.exports = { steamApp, githubLatest, ensureDotnet, ROOT, HUB, DATA, TOOLS, SERVERS, BACKUPS, TMP, STEAMCMD, UA, readJSON, writeJSON, safeName, sleep, tmpPath, fetchJSON, fetchText,
  download, extract, walk, dirSize, run, cancelRuns, ensureSteamCmd, steamcmd, ensureJava, javaMajorOf, readKV, writeKV };
