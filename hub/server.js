// Brody's Server Setter Upper (BSSU) — one local web panel (http://localhost:8765) for game servers (one file per game in games/).
// Zero dependencies: Node.js built-ins only. See ..\HANDOFF.md for how everything fits together.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const U = require('./lib/util');
const C = require('./lib/content');

const GAMES = { palworld: require('./games/palworld'), minecraft: require('./games/minecraft'), terraria: require('./games/terraria'),
  cs2: require('./games/cs2'), gmod: require('./games/gmod'), tf2: require('./games/tf2'), rust: require('./games/rust'), zomboid: require('./games/zomboid'), hytale: require('./games/hytale'), subnautica: require('./games/subnautica') };
const HUB_FILE = path.join(U.DATA, 'hub.json');
const INST_FILE = path.join(U.DATA, 'instances.json');
const LOG_FILE = path.join(U.DATA, 'hub.log');

// network: 'portforward' (friends use your public IP), 'playit' (playit.gg tunnel, no port forwarding) or 'lan' (home network only)
let hub = { port: 8765, curseforgeKey: '', network: 'portforward', forwardedPorts: [], ...U.readJSON(HUB_FILE, {}) };
const playit = require('./lib/playit');
const noip = require('./lib/noip');
const icons = require('./lib/icons');
const update = require('./lib/update');
U.writeJSON(HUB_FILE, hub);

// ---------------------------------------------------------------- instances
let instances = U.readJSON(INST_FILE, null);
if (!instances) {
  instances = [];
  // Migrate the original Palworld server (set up before the hub existed).
  if (fs.existsSync(path.join(U.SERVERS, 'palworld', 'PalServer.exe'))) {
    const legacy = U.readJSON(path.join(U.DATA, 'config.json'), {});
    instances.push({ id: 'palworld', game: 'palworld', name: 'Palworld', flavor: 'dedicated', version: 'latest', dir: path.join(U.SERVERS, 'palworld'),
      port: legacy.gamePort || 25565, maxPlayers: legacy.maxPlayers || 32, autoStart: legacy.autoStartServer !== false, autoRestart: true, backupOnStart: true, keepBackups: 20,
      launchArgs: legacy.launchArgs || '-useperfthreads -NoAsyncLoadingThread -UseMultithreadForDS', createdAt: Date.now() });
  }
  U.writeJSON(INST_FILE, instances);
}
const saveInstances = () => U.writeJSON(INST_FILE, instances);
const getInst = (id) => { const i = instances.find((x) => x.id === id); if (!i) throw new Error('Server not found'); return i; };
const gameOf = (inst) => GAMES[inst.game];

// ---------------------------------------------------------------- logging & live events
const runtime = new Map(); // id -> { proc, state, startedAt, log: [], wantStop, restarts: [], cache: {}, listeners: Set, lastCpu }
const rt = (id) => { if (!runtime.has(id)) runtime.set(id, { proc: null, state: 'stopped', startedAt: 0, log: [], wantStop: false, restarts: [], cache: {}, listeners: new Set(), lastCpu: null }); return runtime.get(id); };
const clients = new Set();
function emit(event, data) { const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); }
function log(instId, line, kind = 'out') {
  for (const l of String(line).split(/\r?\n/)) {
    const text = l.replace(/\s+$/, ''); if (!text) continue;
    const e = { inst: instId, t: Date.now(), kind, line: text };
    if (instId) { const r = rt(instId); r.log.push(e); if (r.log.length > 3000) r.log.splice(0, r.log.length - 3000); for (const fn of r.listeners) fn(text); }
    emit('log', e);
    if (kind !== 'out' && kind !== 'steam') try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [${instId || 'hub'}] ${text}\n`); } catch {}
  }
}
const hubLog = (m) => log(null, m, 'panel');
const settingsChanged = (inst) => emit('settings', { inst: inst.id, needsRestart: !!rt(inst.id).needsRestart });
function setState(inst, state) {
  const was = rt(inst.id).state; rt(inst.id).state = state; emit('state', { inst: inst.id, state });
  // Some games need things handed over once they're up (for example a whitelist that lives in a plugin's permissions).
  const g = gameOf(inst); if (state === 'running' && was !== 'running' && g.onReady) Promise.resolve().then(() => g.onReady(inst, ctxFor(inst))).then(() => saveInstances()).catch((e) => log(inst.id, e.message, 'err'));
}

function ctxFor(inst) {
  const r = rt(inst.id);
  return {
    log: (l, kind = 'panel') => log(inst.id, l, kind),
    backup: () => backup(inst, 'auto'),
    send: (line) => { if (!r.proc) throw new Error('Server is not running.'); r.proc.stdin.write(line + '\n', gameOf(inst).stdinEncoding || 'utf8'); },
    cache: r.cache,
    get running() { return r.state === 'running'; },
    get stopping() { return r.state === 'stopped'; },
    // Send a console command and collect output lines until one matches `until` (or timeout).
    capture: (cmd, until, timeout = 3000) => new Promise((resolve) => {
      if (!r.proc) return resolve([]);
      const lines = []; let t;
      const fn = (l) => { lines.push(l); if (until.test(l)) { clearTimeout(t); setTimeout(done, 150); } };
      const done = () => { r.listeners.delete(fn); resolve(lines); };
      r.listeners.add(fn); t = setTimeout(done, timeout);
      r.proc.stdin.write(cmd + '\n', gameOf(inst).stdinEncoding || 'utf8');
    }),
  };
}

// ---------------------------------------------------------------- server processes
const pidFile = (inst) => path.join(U.DATA, 'instances', inst.id, 'pid.json');
// If the hub was killed while a server ran, that server may still be running and holding its port.
// Stop it, but only if the leftover process really is this server (its exe or working folder is in the server's folder).
function killLeftover(inst) {
  return new Promise((resolve) => {
    const old = U.readJSON(pidFile(inst), null);
    const exeNames = inst.game === 'palworld' ? "'PalServer-Win64-Shipping-Cmd'" : gameOf(inst).ownsExe ? "'*'" : "'__none__'";
    const ps = `$d='${inst.dir.replace(/'/g, "''")}'; $ids=@(); ${old ? `$p=Get-CimInstance Win32_Process -Filter "ProcessId=${Number(old.pid)}" -EA SilentlyContinue; if($p -and (($p.ExecutablePath -like "$d\*") -or ($p.CommandLine -like "*$d\*"))){ $ids+=$p.ProcessId };` : ''} Get-Process -Name ${exeNames} -EA SilentlyContinue | ? { $_.Path -like "$d\*" } | % { $ids+=$_.Id }; $ids | select -Unique | % { Stop-Process -Id $_ -Force -EA SilentlyContinue; $_ }`;
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true }, (e, out) => {
      const killed = String(out || '').trim();
      if (killed) log(inst.id, `Stopped a leftover server process (${killed.split(/\s+/).join(', ')}).`, 'panel');
      resolve();
    });
  });
}
// ---- helpers for servers that need a console window of their own (see lib/source.js)
// Passwords and tokens never show up in the console or in hub.log.
const hide = (line, words) => (words || []).reduce((l, w) => l.split(w).join('•••'), line);
function cmdQuote(a) { a = String(a); if (/["%\r\n]/.test(a)) throw new Error(`This can't be used when starting the server: ${a}`); return /^[\w.:\\/+=,-]+$/.test(a) ? a : `"${a}"`; }
// The server is a child of the cmd.exe that gives it its console; stats and clean-up need the server's own process.
async function realPid(proc, exe) {
  const name = path.basename(exe).replace(/'/g, "''");
  for (let i = 0; i < 10 && proc.exitCode === null; i++) {
    const out = await new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${proc.pid}" | ? Name -eq '${name}').ProcessId`], { windowsHide: true }, (e, o) => res(String(o || ''))));
    const pid = parseInt(out, 10); if (pid) return pid; await U.sleep(1000);
  }
  return 0;
}
// Reads new lines from a log file as they're written. Returns a function that reads what's left and stops.
function followFile(file, onLine) {
  let at = 0, rest = Buffer.alloc(0);
  const read = () => {
    let fd; try { fd = fs.openSync(file, 'r'); } catch { return; }
    try {
      const size = fs.fstatSync(fd).size; if (size < at) { at = 0; rest = Buffer.alloc(0); }
      while (at < size) { const b = Buffer.alloc(Math.min(1 << 20, size - at)); const n = fs.readSync(fd, b, 0, b.length, at); if (!n) break; at += n; rest = Buffer.concat([rest, b.subarray(0, n)]); let i; while ((i = rest.indexOf(10)) >= 0) { onLine(rest.toString('utf8', 0, i).replace(/\r$/, '')); rest = rest.subarray(i + 1); } }
    } catch {} finally { fs.closeSync(fd); }
  };
  const t = setInterval(read, 400); return () => { clearInterval(t); read(); if (rest.length) onLine(rest.toString('utf8')); };
}
async function startInst(inst) {
  const r = rt(inst.id);
  if (r.proc || ['starting', 'installing', 'stopping'].includes(r.state)) throw new Error(`${inst.name} is ${r.state}.`);
  const g = gameOf(inst);
  if (!g.installed(inst)) throw new Error(`${inst.name} is not installed yet — click Install / Update.`);
  if (inst.backupOnStart) { try { backup(inst, 'auto'); } catch (e) { log(inst.id, `Backup skipped: ${e.message}`, 'panel'); } }
  const ctx = ctxFor(inst);
  await killLeftover(inst);
  // Steam games: players update automatically and can't join an older server, so get the newest version first (Options can turn this off).
  if (g.update && inst.updateOnStart) {
    r.wantStop = false; setState(inst, 'installing');
    try { log(inst.id, 'Checking Steam for an update...', 'panel'); await g.update(inst, ctx); } catch (e) { log(inst.id, `Couldn't check for an update (${e.message}). Starting the version you have.`, 'err'); } finally { setState(inst, 'stopped'); }
  }
  r.wantStop = false;
  setState(inst, 'starting');   // getting plugins or maps ready can take a while
  let L; try { L = await g.launch(inst, ctx); } catch (e) { setState(inst, 'stopped'); throw e; }
  if (r.wantStop) { setState(inst, 'stopped'); return; }
  saveInstances();
  log(inst.id, `Starting: ${path.basename(L.cmd)} ${hide(L.args.join(' '), L.hide)}`, 'panel');
  r.wantStop = false; r.needsRestart = false; r.cache = {}; r.lastCpu = null;
  setState(inst, 'starting');
  r.startedAt = Date.now();
  const opt = { cwd: L.cwd, env: { ...process.env, ...(L.env || {}) }, windowsHide: true };
  const proc = L.console ? spawn('cmd.exe', ['/d', '/s', '/c', `"${[L.cmd, ...L.args].map(cmdQuote).join(' ')} < CON"`], { ...opt, windowsVerbatimArguments: true }) : spawn(L.cmd, L.args, opt);
  r.proc = proc; r.pid = proc.pid;
  if (proc.pid) U.writeJSON(pidFile(inst), { pid: proc.pid, at: Date.now() });
  if (L.console) realPid(proc, L.cmd).then((pid) => { if (pid && r.proc === proc) { r.pid = pid; r.lastCpu = null; U.writeJSON(pidFile(inst), { pid, at: Date.now() }); } });
  const onLine = (l, kind) => {
    if (L.skip && L.skip(l)) return; if (L.clean) l = L.clean(l);
    if (g.exitLine && r.wantStop && g.exitLine.test(l)) setTimeout(() => { if (proc.exitCode === null && r.proc === proc) proc.kill(); }, 5000);   // saved, but the program hangs
    log(inst.id, hide(l, L.hide), kind); if (r.state === 'starting' && g.ready && g.ready.test(l)) setState(inst, 'running'); };
  const follow = L.tail && followFile(L.tail, (l) => onLine(l, 'out'));
  const pipe = (s, kind) => {
    let rest = '';
    s.on('data', (d) => {
      const lines = (rest + d.toString('utf8')).split(/\r?\n/); rest = lines.pop();
      for (const l of lines) onLine(l, kind);
    });
  };
  pipe(proc.stdout, 'out'); pipe(proc.stderr, 'err');
  proc.on('error', (e) => log(inst.id, `Failed to start: ${e.message}`, 'err'));
  const probe = g.probeReady && setInterval(async () => {
    if (r.proc !== proc || r.state !== 'starting') return clearInterval(probe);
    try { await g.probeReady(inst); setState(inst, 'running'); clearInterval(probe); } catch {}
  }, 3000);
  proc.on('exit', (code) => {
    if (probe) clearInterval(probe);
    if (g.afterExit) try { g.afterExit(inst); } catch (e) { log(inst.id, e.message, 'err'); }
    if (follow) follow();
    if (r.proc === proc) { r.proc = null; r.pid = null; }
    log(inst.id, `Server exited (code ${code}).`, 'panel');
    setState(inst, 'stopped');
    // Exit code 0 is a normal shutdown (for example from inside the game), not a crash: leave it stopped.
    if (!r.wantStop && code !== 0 && inst.autoRestart && Date.now() - r.startedAt > 5000) {
      const now = Date.now(); r.restarts = r.restarts.filter((t) => now - t < 600e3);
      if (r.restarts.length >= 5) return log(inst.id, 'Crashed 5 times in 10 minutes; auto-restart paused.', 'err');
      r.restarts.push(now);
      log(inst.id, 'It crashed. Restarting in 10 seconds (press Stop to cancel; turn this off in Options).', 'panel');
      setTimeout(() => { const i = instances.find((x) => x.id === inst.id); if (i && !rt(i.id).proc && !rt(i.id).wantStop) startInst(i).catch((e) => log(i.id, e.message, 'err')); }, 10000);
    }
  });
}
async function stopInst(inst) {
  const r = rt(inst.id);
  r.wantStop = true; // also cancels a crash restart that is still counting down
  if (!r.proc) { if (r.state !== 'installing') setState(inst, 'stopped'); return; }
  setState(inst, 'stopping');
  log(inst.id, 'Saving and stopping...', 'panel');
  const p = r.proc;
  try { await gameOf(inst).stop(inst, ctxFor(inst)); } catch (e) { log(inst.id, `Graceful stop failed: ${e.message}`, 'err'); }
  await new Promise((res) => {
    const t = setTimeout(() => { if (p.exitCode === null) { log(inst.id, 'Did not stop in time; force stopping.', 'err'); if (gameOf(inst).ownsExe) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {}); else try { p.kill(); } catch {} } res(); }, 60000);
    p.once('exit', () => { clearTimeout(t); res(); });
  });
}
function installInst(inst) {
  const job = runInstall(inst); rt(inst.id).job = job.catch(() => {}); return job;
}
async function runInstall(inst) {
  const r = rt(inst.id);
  if (r.proc) throw new Error('Stop the server before installing/updating.');
  if (r.state === 'installing') throw new Error('Already installing.');
  setState(inst, 'installing');
  const ctx = ctxFor(inst);
  try {
    await gameOf(inst).install(inst, ctx);
    saveInstances();
    log(inst.id, 'Install / update finished.', 'resp');
  } catch (e) { log(inst.id, `Install failed: ${e.message}`, 'err'); throw e; }
  finally { setState(inst, 'stopped'); }
}

// ---------------------------------------------------------------- backups
const backupRoot = (inst) => path.join(U.BACKUPS, inst.id);
function backup(inst, tag = 'manual') {
  const src = gameOf(inst).backupDir(inst);
  if (!src || !fs.existsSync(src)) throw new Error('No world to back up yet.');
  const name = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}_${tag}`;
  fs.cpSync(src, path.join(backupRoot(inst), name), { recursive: true });
  const all = fs.readdirSync(backupRoot(inst)).sort();
  while (all.length > (inst.keepBackups || 20)) fs.rmSync(path.join(backupRoot(inst), all.shift()), { recursive: true, force: true });
  log(inst.id, `Backup created: ${name}`, 'panel');
  return name;
}
function restoreBackup(inst, name) {
  if (rt(inst.id).proc) throw new Error('Stop the server before restoring a backup.');
  const src = path.join(backupRoot(inst), path.basename(name));
  if (!fs.existsSync(src)) throw new Error('Backup not found');
  const dest = gameOf(inst).backupDir(inst);
  if (fs.existsSync(dest)) { backup(inst, 'before-restore'); fs.rmSync(dest, { recursive: true, force: true }); }
  fs.cpSync(src, dest, { recursive: true });
  log(inst.id, `Restored backup ${name}`, 'panel');
}

// ---------------------------------------------------------------- stats
function procStats(pids) {
  return new Promise((resolve) => {
    if (!pids.length) return resolve({});
    execFile('powershell.exe', ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} -EA SilentlyContinue | % { "$($_.Id) $($_.WorkingSet64) $($_.TotalProcessorTime.TotalSeconds)" }`], { windowsHide: true }, (e, out) => {
      const res = {};
      for (const l of String(out || '').trim().split(/\r?\n/)) { const [id, mem, cpu] = l.split(' ').map(Number); if (id) res[id] = { mem, cpu }; }
      resolve(res);
    });
  });
}
// Samples for the Overview graphs: the last hour, one every 5 seconds (15 while no page is open). Kept in memory only.
const HISTORY_MS = 3600e3;
function remember(r, s) {
  const t = Date.now(); r.history = r.history || [];
  if (r.history.length && t - r.history[r.history.length - 1].t < 4500) return;
  r.history.push({ t, cpu: s.cpu ?? null, mem: s.mem ?? null, players: s.players ?? null, fps: s.fps ?? null });
  while (r.history.length && t - r.history[0].t > HISTORY_MS) r.history.shift();
}
async function allStatus() {
  const running = instances.filter((i) => rt(i.id).proc);
  const ps = await procStats(running.map((i) => rt(i.id).pid));
  const out = {};
  await Promise.all(instances.map(async (inst) => {
    const r = rt(inst.id); const g = gameOf(inst);
    const s = { state: r.state, needsRestart: !!r.needsRestart, uptime: r.proc ? Date.now() - r.startedAt : 0, installed: g.installed(inst), port: inst.port, maxPlayers: inst.maxPlayers };
    if (r.proc && ps[r.pid]) {
      const p = ps[r.pid]; s.mem = p.mem;
      if (r.lastCpu) s.cpu = Math.max(0, (p.cpu - r.lastCpu.cpu) / ((Date.now() - r.lastCpu.t) / 1000) / os.cpus().length * 100);
      r.lastCpu = { cpu: p.cpu, t: Date.now() };
    }
    if (r.state === 'running') { try { Object.assign(s, await g.stats(inst, ctxFor(inst))); } catch {} }
    try { s.handMods = g.content && g.content.blocked ? g.content.blocked(inst).length : 0; } catch { s.handMods = 0; } // mods the owner has to download by hand
    s.memBudget = memBudget(inst);
    if (r.proc && s.mem) remember(r, s);
    out[inst.id] = s;
  }));
  out._system = systemStats();
  return out;
}
// How much RAM a server can comfortably use before it's a problem (drives the green/yellow/red meters).
function memBudget(inst) {
  const GB = 1024 ** 3; const g = gameOf(inst); if (g.memBudget) return g.memBudget(inst);
  if (inst.game === 'minecraft') return Math.round((Number(inst.memoryMB) || 4096) * 1024 * 1024 * 1.3); // heap + JVM overhead
  if (inst.game === 'palworld') return 16 * GB; // Pocketpair recommends 16 GB; Palworld memory grows over time
  if (inst.game === 'terraria') return (inst.flavor === 'tmodloader' ? 4 : 2) * GB;
  return 4 * GB;
}
let lastCpuTimes = null;
function systemStats() {
  const cpus = os.cpus();
  const t = cpus.reduce((a, c) => { const tot = Object.values(c.times).reduce((x, y) => x + y, 0); return { idle: a.idle + c.times.idle, total: a.total + tot }; }, { idle: 0, total: 0 });
  let cpu = null;
  if (lastCpuTimes) { const dt = t.total - lastCpuTimes.total; if (dt > 0) cpu = Math.max(0, Math.min(100, (1 - (t.idle - lastCpuTimes.idle) / dt) * 100)); }
  lastCpuTimes = t;
  return { totalMem: os.totalmem(), freeMem: os.freemem(), cpu, cores: cpus.length };
}
let statTick = 0;
setInterval(async () => {
  statTick++;
  if (clients.size) emit('stats', await allStatus());
  else if (statTick % 5 === 0 && instances.some((i) => rt(i.id).proc)) await allStatus();
}, 3000);
// Refresh player lists for console-based games every 30s so the player count stays current.
setInterval(() => { for (const inst of instances) if (rt(inst.id).state === 'running' && inst.game !== 'palworld') gameOf(inst).players(inst, ctxFor(inst)).catch(() => {}); }, 30000);

// ---------------------------------------------------------------- version lists: online first, saved copy when offline
const CACHE_DIR = path.join(U.DATA, 'cache');
const versionCacheFile = (game, flavor) => path.join(CACHE_DIR, `versions-${game}-${U.safeName(flavor || 'default')}.json`);
async function versionsFor(game, flavor) {
  const g = GAMES[game]; if (!g) throw new Error('Unknown game');
  const file = versionCacheFile(game, flavor);
  try {
    const versions = await g.versions(flavor);
    if (!versions.length) throw new Error('empty list');
    U.writeJSON(file, { savedAt: Date.now(), versions });
    return { versions, offline: false, savedAt: Date.now() };
  } catch (e) {
    const saved = U.readJSON(file, null);
    if (saved) return { versions: saved.versions, offline: true, savedAt: saved.savedAt, error: e.message };
    throw new Error(`Can't reach the version list online (${e.message}) and there's no saved copy yet — connect to the internet once.`);
  }
}
// Refresh every game's version lists in the background (at startup and every 6 hours) so the offline copy stays fresh.
async function refreshVersionCache() {
  let ok = 0, fail = 0;
  for (const g of Object.values(GAMES)) for (const f of g.flavors) {
    const r = await versionsFor(g.id, f.id).catch(() => null);
    if (r && !r.offline) ok++; else fail++;
  }
  hubLog(fail && !ok ? 'Offline: using saved version lists.' : `Version lists refreshed (${ok} updated${fail ? `, ${fail} unavailable` : ''}).`);
}
setInterval(refreshVersionCache, 6 * 3600e3);

// ---------------------------------------------------------------- instance API helpers
function publicInst(inst) {
  const g = gameOf(inst);
  const flavor = g.flavors.find((f) => f.id === inst.flavor) || {};
  return { ...inst, secret: undefined, gameName: g.name, notice: g.notice ? g.notice(inst) : null, worldsUi: g.worldsUi || null, steamGame: !!g.update, canImport: !!g.modpack, liveContent: !!g.liveContent, extraPorts: g.extraPorts || null, portSpan: g.portSpan || 1, flavorName: flavor.name || inst.flavor, protocol: g.protocol, maxPlayersLimit: g.maxPlayersLimit, state: rt(inst.id).state,
    contentLabel: typeof g.content.label === 'function' ? g.content.label(inst) : g.content.label, quickCommands: g.quickCommands, help: g.help,
    playerActions: g.playerActions || [], canBan: !g.access || !!g.access.bans, playerStats: !!g.playerStats, accept: g.content.accept, worldFields: g.worlds.createFields, installed: g.installed(inst) };
}
// Default port per game: the game's standard port unless the user changed it (Hub settings / installer -> hub.json defaultPorts).
const defPort = (game) => Number((hub.defaultPorts || {})[game]) || GAMES[game].defaultPort;
function nextPort(game, wanted) {
  const g = GAMES[game]; let p = Number(wanted) || defPort(game);
  // Some games use the next port(s) too (g.portSpan), so whole ranges must not overlap.
  const span = g.portSpan || 1; const used = new Set(instances.filter((i) => gameOf(i).protocol === g.protocol || i.game === game).flatMap((i) => Array.from({ length: gameOf(i).portSpan || 1 }, (_, n) => i.port + n)));
  while (Array.from({ length: span }, (_, n) => p + n).some((x) => used.has(x))) p++;
  return p;
}
function createInst(b) {
  const g = GAMES[b.game]; if (!g) throw new Error('Unknown game'); if (b.options && b.options.token && !/^[A-Fa-f0-9]{32}$/.test(b.options.token)) throw new Error("Steam server token: that doesn't look right. It's 32 letters and numbers.");
  const base = U.safeName(b.name || g.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || b.game;
  let id = base; let n = 2; while (instances.some((i) => i.id === id) || fs.existsSync(path.join(U.SERVERS, id))) id = `${base}-${n++}`;
  const inst = { id, game: b.game, name: b.name || g.name, flavor: b.flavor || g.flavors[0].id, version: b.version, dir: path.join(U.SERVERS, id),
    port: nextPort(b.game, b.port), autoStart: !!b.autoStart, autoRestart: true, backupOnStart: true, keepBackups: 20, createdAt: Date.now(), ...g.defaults(b.flavor) };
  if (b.maxPlayers) inst.maxPlayers = Math.min(g.maxPlayersLimit, Number(b.maxPlayers));
  if (b.memoryMB) inst.memoryMB = Number(b.memoryMB);
  if (b.eulaAccepted) inst.eulaAccepted = true;
  if (b.loaderVersion) inst.loaderVersion = b.loaderVersion;
  if (g.applyCreate) g.applyCreate(inst, b.options || {});
  fs.mkdirSync(inst.dir, { recursive: true });
  instances.push(inst); saveInstances();
  log(inst.id, `Created ${g.name} server "${inst.name}" (${inst.flavor} ${inst.version || ''}) on port ${inst.port}.`, 'panel');
  installInst(inst).then(async () => {
    if (!instances.includes(inst)) return; // deleted while it was installing
    if (b.afterInstall) {
      setState(inst, 'installing');
      let res; try { res = await b.afterInstall(inst); } catch (e) { log(inst.id, `Modpack import failed: ${e.message}`, 'err'); } finally { setState(inst, 'stopped'); saveInstances(); }
      if (res && res.blocked && b.startAfterInstall) return log(inst.id, 'Not started yet: some mods still have to be downloaded by hand (see the Mods tab).', 'err');
    }
    if (b.startAfterInstall) return startInst(inst);
  }).catch(() => {});
  return inst;
}

// ---------------------------------------------------------------- modpacks
const PACKS = path.join(U.DATA, 'packs');
async function importPack(game, src, opts) {
  const g = GAMES[game]; if (!g || !g.modpack) throw new Error('This game has no modpack support.');
  const info = await g.modpack.read(src.file, src.filename, hub);
  fs.mkdirSync(PACKS, { recursive: true });
  const kept = path.join(PACKS, `${Date.now()}-${U.safeName(src.filename)}`);
  fs.renameSync(src.file, kept);
  const apply = async (inst) => {
    try { return await g.modpack.apply(inst, kept, src.filename, info, ctxFor(inst), hub); } finally { fs.rmSync(kept, { force: true }); }
  };
  if (opts.target && opts.target !== 'new') {
    const inst = getInst(opts.target);
    log(inst.id, `Importing modpack "${info.name}" (${info.count} items)...`, 'panel');
    apply(inst).catch((e) => log(inst.id, `Modpack import failed: ${e.message}`, 'err'));
    return { info, inst: publicInst(inst) };
  }
  let base;
  if (g.modpack.newServer) base = g.modpack.newServer(info);
  else if (game === 'terraria') { const flavor = info.format === 'plugins' ? 'tshock' : 'tmodloader'; base = { flavor, version: (await versionsFor(game, flavor)).versions[0].id }; }
  else base = { flavor: g.flavors[0].id, version: (await versionsFor(game, g.flavors[0].id)).versions[0].id };
  if (game === 'minecraft' && !opts.eulaAccepted) throw new Error('Tick the box to agree to the Minecraft EULA first.');
  const inst = createInst({ ...opts, game, name: opts.name || info.name, ...base, memoryMB: opts.memoryMB || base.memoryMB, afterInstall: apply });
  log(inst.id, `This server will be set up from modpack "${info.name}" (${info.count} items).`, 'panel');
  return { info, inst: publicInst(inst) };
}

function safeFile(inst, rel) {
  const p = path.resolve(inst.dir, rel || '.');
  if (!p.startsWith(path.resolve(inst.dir))) throw new Error('Path outside the server folder');
  return p;
}
const TEXT_EXT = /\.(txt|properties|json|json5|ya?ml|toml|cfg|conf|ini|vdf|gi|lua|log|md|xml|csv|sk|js|mcmeta|bat|sh|secret)$/i;

// ---------------------------------------------------------------- routes
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

// Changes whenever the page files change; open windows compare it to know when to reload.
route('GET', '/api/ui-version', async () => ({ uiVersion: ['hub.js', 'hub.css', 'index.html'].map((f) => Math.round(fs.statSync(path.join(U.HUB, 'public', f)).mtimeMs)).join('-') }));
route('GET', '/api/hub', async () => ({ ...hub, noip: undefined, icons: icons.available(), curseforgeKey: hub.curseforgeKey ? '••••' + hub.curseforgeKey.slice(-4) : '', hasCurseforgeKey: !!hub.curseforgeKey, host: os.hostname(), root: U.ROOT,
  lanIps: Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address) }));
route('POST', '/api/hub', async (b) => {
  if (typeof b.curseforgeKey === 'string' && !b.curseforgeKey.startsWith('••••')) hub.curseforgeKey = b.curseforgeKey.trim();
  if (['portforward', 'playit', 'lan'].includes(b.network)) hub.network = b.network;
  if (b.setupDone) hub.setupDone = true;
  if (['ask', 'never'].includes(b.updatePrompt)) hub.updatePrompt = b.updatePrompt; // 'never' = don't pop up; the corner button still works
  // Appearance: { preset, vars: { '--accent': '#hex', ... }, radius, fontSize, icons: 'real'|'letters' }. null = back to default.
  if (b.theme === null) delete hub.theme;
  else if (b.theme && typeof b.theme === 'object') {
    const vars = {};
    for (const [k, v] of Object.entries(b.theme.vars || {})) if (/^--[a-z0-9-]{1,30}$/.test(k) && /^#[0-9a-fA-F]{3,8}$/.test(v)) vars[k] = v;
    hub.theme = { preset: String(b.theme.preset || 'custom').slice(0, 30), vars, radius: Math.min(24, Math.max(0, Number.isFinite(Number(b.theme.radius)) ? Number(b.theme.radius) : 10)),
      fontSize: Math.min(18, Math.max(12, Number(b.theme.fontSize) || 14)), icons: b.theme.icons === 'letters' ? 'letters' : 'real' };
  }
  if (b.defaultPorts && typeof b.defaultPorts === 'object') for (const [k, v] of Object.entries(b.defaultPorts)) if (GAMES[k] && Number(v) > 0 && Number(v) < 65536) (hub.defaultPorts = hub.defaultPorts || {})[k] = Number(v);
  if (Array.isArray(b.forwardedPorts)) hub.forwardedPorts = b.forwardedPorts.map(Number).filter((p) => p > 0 && p < 65536);
  U.writeJSON(HUB_FILE, hub); return { ok: true };
});
// Restart the hub itself (after an update): start a fresh hub a few seconds after this one exits.
const RESUME_FILE = path.join(U.DATA, 'resume.json');
// Starts a program through WMI so it isn't in this process's job object (a plain detached child gets killed when node exits).
async function launchOutside(cmdline) {
  const outer = `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${cmdline.replace(/'/g, "''")}' }; exit $r.ReturnValue`;
  const code = await new Promise((res) => spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(outer, 'utf16le').toString('base64')], { stdio: 'ignore', windowsHide: true }).on('exit', res).on('error', () => res(1)));
  if (code) throw new Error("Windows couldn't start the next step.");
}
route('GET', '/api/update', async () => { update.check().catch(() => {}); return update.get(); });
route('POST', '/api/update/check', async () => update.check(true));
route('POST', '/api/update/install', async () => { const p = update.install(); await Promise.race([p, U.sleep(300)]); p.catch(() => {}); return update.get(); });
route('POST', '/api/restart-hub', async () => {
  U.writeJSON(RESUME_FILE, { at: Date.now(), ids: instances.filter((i) => ['running', 'starting'].includes(rt(i.id).state)).map((i) => i.id) });
  // Wait for THIS process to exit (servers stop first, can take a minute), then start the new hub.
  const vbs = path.join(U.HUB, 'start-hub.vbs').replace(/'/g, "''");
  const inner = `Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue; Start-Sleep 1; Start-Process wscript.exe -ArgumentList '"${vbs}"'`;
  await launchOutside(`powershell.exe -NoProfile -WindowStyle Hidden -EncodedCommand ${Buffer.from(inner, 'utf16le').toString('base64')}`);
  setTimeout(() => shutdown(), 200); return { ok: true };
});
route('POST', '/api/shutdown', async () => { setTimeout(() => shutdown(), 100); return { ok: true }; });   // used by the installer/uninstaller
// Public IP for the 'Share with friends' box; looked up at most every 10 minutes (?fresh=1 forces it).
let pubIp = { ip: null, at: 0 };
route('GET', '/api/public-ip', async (b, q) => {
  if (!pubIp.ip || q.get('fresh') || Date.now() - pubIp.at > 10 * 60e3) pubIp = { ip: (await U.fetchText('https://api.ipify.org')).trim(), at: Date.now() };
  return pubIp;
});
route('GET', '/api/playit', async () => playit.status());
route('GET', '/api/noip', async () => noip.status());
// Start BSSU when Windows starts (user logon): a shortcut in the user's Startup folder (no admin needed).
// Older installs used a Task Scheduler task called "Game Server Hub"; turning startup on/off replaces/removes it.
const STARTUP_LNK = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', "Brody's Server Setter Upper (background).lnk");
const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";
// Run a PowerShell script without quoting problems (-EncodedCommand = base64 UTF-16LE). Resolves with its output; rejects on error.
async function ps(script) {
  let out = '';
  await U.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ErrorActionPreference='Stop'; ${script}`, 'utf16le').toString('base64')], {}, (l) => { out += l + '\n'; });
  return out;
}
async function legacyTask() { try { return (await ps('if (Get-ScheduledTask -TaskName "Game Server Hub" -ErrorAction SilentlyContinue) { "yes" }')).includes('yes'); } catch { return false; } }
route('GET', '/api/startup', async () => ({ hubAtLogin: fs.existsSync(STARTUP_LNK) || await legacyTask(), servers: instances.map((i) => ({ id: i.id, name: i.name, game: i.game, autoStart: !!i.autoStart })) }));
route('POST', '/api/startup', async (b) => {
  if (typeof b.hubAtLogin === 'boolean') {
    if (await legacyTask()) await ps('Unregister-ScheduledTask -TaskName "Game Server Hub" -Confirm:$false').catch((e) => hubLog(`Couldn't remove the old startup task: ${e.message}`));
    if (b.hubAtLogin) {
      const vbs = path.join(U.HUB, 'start-hub.vbs'); const icon = path.join(U.HUB, 'app', 'BSSU.exe');
      await ps(`$s = (New-Object -ComObject WScript.Shell).CreateShortcut(${psq(STARTUP_LNK)}); $s.TargetPath = 'wscript.exe'; $s.Arguments = ${psq('"' + vbs + '" --boot')}; $s.WorkingDirectory = ${psq(U.HUB)}; $s.IconLocation = ${psq(icon + ',0')}; $s.Description = 'Starts BSSU in the background'; $s.Save()`);
    } else fs.rmSync(STARTUP_LNK, { force: true });
  }
  if (b.servers && typeof b.servers === 'object') { for (const [id, on] of Object.entries(b.servers)) { const i = instances.find((x) => x.id === id); if (i) i.autoStart = !!on; } saveInstances(); }
  return { ok: true, hubAtLogin: fs.existsSync(STARTUP_LNK) };
});
route('POST', '/api/noip', async (b) => {
  const c = hub.noip || {};
  if (typeof b.hostname === 'string') c.hostname = b.hostname.trim().toLowerCase();
  if (typeof b.username === 'string') c.username = b.username.trim();
  if (typeof b.password === 'string' && b.password) c.password = b.password;
  if (typeof b.enabled === 'boolean') c.enabled = b.enabled;
  hub.noip = c; U.writeJSON(HUB_FILE, hub); noip.reset();
  return noip.update(true);
});
route('POST', '/api/noip/update', async () => { noip.reset(); return noip.update(true); });
route('POST', '/api/playit/setup', async () => { hub.network = 'playit'; U.writeJSON(HUB_FILE, hub); return playit.setup(); });
route('POST', '/api/playit/start', async () => playit.start());
route('POST', '/api/playit/stop', async () => playit.stop());
route('POST', '/api/playit/reset', async () => playit.reset());
route('GET', '/api/games', async () => Object.values(GAMES).map((g) => ({ id: g.id, name: g.name, description: g.description, flavors: g.flavors, defaultPort: defPort(g.id), standardPort: g.defaultPort, protocol: g.protocol, maxPlayersLimit: g.maxPlayersLimit, defaults: g.defaults(), letter: g.letter, color: g.color, howto: g.howto, connect: !!g.connect, createFields: g.createFields || [], modpacks: !!g.modpack, sizeNote: g.sizeNote || '', extraPorts: g.extraPorts || null, portSpan: g.portSpan || 1, signIn: g.signIn || '', unofficial: !!g.unofficial, gameFolder: g.gameFolder ? { label: g.gameFolder.label, help: g.gameFolder.help } : null })));
// Where the game itself is installed, for servers that run from the owner's copy of it.
const folderOf = (id) => { const f = (GAMES[id] || {}).gameFolder; if (!f) throw new Error("This game doesn't use a game folder."); return f; };
route('GET', '/api/games/:game/folder', async (b, q, m) => folderOf(m.game).state());
route('POST', '/api/games/:game/folder', async (b, q, m) => { const f = folderOf(m.game); f.set(b.folder); return f.state(); });
let picking = false;
route('POST', '/api/pick-folder', async (b) => {
  if (picking) throw new Error('A folder window is already open. Look behind this one.'); picking = true;
  const ps = `Add-Type -Namespace BSSU -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'; [void][BSSU.Dpi]::SetProcessDPIAware(); Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Application]::EnableVisualStyles(); [Console]::OutputEncoding=[Text.Encoding]::UTF8; $o=New-Object Windows.Forms.Form -Property @{TopMost=$true}; [void]$o.Handle; $d=New-Object Windows.Forms.FolderBrowserDialog; $d.ShowNewFolderButton=$false; $d.Description=$env:BSSU_PICK_TEXT; if($env:BSSU_PICK_FROM){$d.SelectedPath=$env:BSSU_PICK_FROM}; if($d.ShowDialog($o) -eq 'OK'){[Console]::Write($d.SelectedPath)}`;
  try {
    return await new Promise((res, rej) => execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true, timeout: 600000, env: { ...process.env, BSSU_PICK_TEXT: String(b.text || 'Choose a folder').slice(0, 100), BSSU_PICK_FROM: String(b.from || '') } }, (e, out) => (e ? rej(new Error("Couldn't open the folder window. Paste the folder's path instead.")) : res({ folder: String(out).trim() }))));
  } finally { picking = false; }
});
route('GET', '/api/games/:game/versions', async (b, q, m) => versionsFor(m.game, q.get('flavor')));
route('GET', '/api/instances', async () => instances.map(publicInst));
route('GET', '/api/modpacks/:game', async (b, q, m) => { const p = modpackOf(m.game); return { accept: p.accept, formats: p.formats, sources: typeof p.sources === 'function' ? await p.sources(hub) : p.sources, createsServer: p.createsServer }; });
// Every search can be paged, sorted and filtered: ?page=2&sort=downloads&f.category=magic. Answers { items, page, pages, total }.
const searchOpts = (q) => ({ page: Math.max(1, parseInt(q.get('page'), 10) || 1), sort: q.get('sort') || '', filter: Object.fromEntries([...q].filter(([k, v]) => k.startsWith('f.') && v).map(([k, v]) => [k.slice(2), v])) });
const asPage = (r, o) => (Array.isArray(r) ? { items: r, page: 1, pages: 1, total: r.length } : { page: o.page, pages: 1, total: r.items.length, ...r });
const modpackOf = (game) => { const g = GAMES[game]; if (!g || !g.modpack) throw new Error('This game has no modpack support.'); return g.modpack; };
route('GET', '/api/modpacks/:game/search', async (b, q, m) => { const o = searchOpts(q); return asPage(await modpackOf(m.game).search(q.get('source'), q.get('q') || '', hub, o), o); });
route('GET', '/api/modpacks/:game/versions', async (b, q, m) => { const p = GAMES[m.game].modpack; return p && p.versions ? p.versions(q.get('source'), q.get('ref'), hub) : []; });
route('POST', '/api/modpacks/:game/import', async (b, q, m) => {
  const g = GAMES[m.game];
  const target = b.target && b.target !== 'new' ? getInst(b.target) : null;
  const ctx = target ? ctxFor(target) : { log: (l) => hubLog(l) };
  const src = await g.modpack.fetch(b.source, b.ref, hub, ctx, b.packVersion);
  return importPack(m.game, src, b);
});
route('POST', '/api/instances', async (b) => publicInst(createInst(b)));
route('GET', '/api/status', async () => allStatus());
route('GET', '/api/i/:id/history', async (b, q, m) => rt(getInst(m.id).id).history || []);

route('POST', '/api/i/:id/start', async (b, q, m) => { await startInst(getInst(m.id)); return { ok: true }; });
route('POST', '/api/i/:id/stop', async (b, q, m) => { await stopInst(getInst(m.id)); return { ok: true }; });
route('POST', '/api/i/:id/restart', async (b, q, m) => { const i = getInst(m.id); await stopInst(i); await startInst(i); return { ok: true }; });
route('POST', '/api/i/:id/install', async (b, q, m) => { const i = getInst(m.id); installInst(i).catch(() => {}); return { ok: true }; });
route('POST', '/api/i/:id/command', async (b, q, m) => {
  const i = getInst(m.id); const cmd = String(b.command || '').trim(); if (!cmd) return { ok: true };
  log(i.id, `> ${cmd}`, 'cmd');
  const low = cmd.toLowerCase();
  if (low === 'start') await startInst(i); else if (low === 'restart') { await stopInst(i); await startInst(i); }
  else if (low === 'stop' && i.game !== 'minecraft') await stopInst(i);
  else { if (!rt(i.id).proc) throw new Error('Server is not running.'); await gameOf(i).command(i, cmd, ctxFor(i)); }
  return { ok: true };
});
route('POST', '/api/i/:id/broadcast', async (b, q, m) => { const i = getInst(m.id); const c = gameOf(i).broadcast(String(b.message || '')); log(i.id, `> ${c}`, 'cmd'); await gameOf(i).command(i, c, ctxFor(i)); return { ok: true }; });
route('GET', '/api/i/:id/log', async (b, q, m) => rt(m.id).log.slice(-1500));
route('GET', '/api/i/:id/options', async (b, q, m) => ({ ...getInst(m.id), secret: undefined }));
route('POST', '/api/i/:id/options', async (b, q, m) => {
  const i = getInst(m.id); const g = gameOf(i);
  const allowed = ['name', 'port', 'maxPlayers', 'autoStart', 'autoRestart', 'backupOnStart', 'keepBackups', 'launchArgs', 'memoryMB', 'jvmArgs', 'eulaAccepted', 'shareAddress', 'updateOnStart'];
  for (const k of allowed) if (k in b) i[k] = b[k];
  if ('maxPlayers' in b) i.maxPlayers = Math.max(1, Math.min(g.maxPlayersLimit, Math.round(Number(b.maxPlayers)) || 1));
  if ('port' in b) i.port = Number(b.port) || i.port;
  if (g.onOptionsChanged) g.onOptionsChanged(i);
  saveInstances(); settingsChanged(i); return publicInst(i);
});
route('POST', '/api/i/:id/delete', async (b, q, m) => {
  const i = getInst(m.id); const r = rt(i.id); await stopInst(i);
  instances = instances.filter((x) => x.id !== i.id); saveInstances();
  if (r.state === 'installing') { const done = U.cancelRuns(i.dir); await Promise.race([r.job, U.sleep(30000)]); done(); }
  if (gameOf(i).onDelete) try { gameOf(i).onDelete(i); } catch (e) { hubLog(`Error: ${e.message}`); }
  if (b.deleteFiles) { fs.rmSync(i.dir, { recursive: true, force: true }); fs.rmSync(path.join(U.DATA, 'instances', i.id), { recursive: true, force: true }); fs.rmSync(path.join(U.DATA, 'disabled', i.id), { recursive: true, force: true }); }
  runtime.delete(i.id); hubLog(`Removed server "${i.name}"${b.deleteFiles ? ' and deleted its files' : ''}.`);
  return { ok: true };
});

route('GET', '/api/i/:id/players', async (b, q, m) => { const i = getInst(m.id); if (rt(i.id).state !== 'running') return []; return gameOf(i).players(i, ctxFor(i)); });
const statsOf = (i) => { const p = gameOf(i).playerStats; if (!p) throw new Error("This game doesn't support editing players."); return p; };
const needEditor = (i) => { const p = statsOf(i); if (rt(i.id).state !== 'running') throw new Error("The server isn't running."); if (!p.state(i).on) throw new Error('Turn on stat editing and restart the server first.'); return p; };
route('GET', '/api/i/:id/player-stats', async (b, q, m) => { const i = getInst(m.id); return statsOf(i).state(i); });
route('POST', '/api/i/:id/player-stats/get', async (b, q, m) => { const i = getInst(m.id); return needEditor(i).get(i, b); });
route('POST', '/api/i/:id/player-stats/set', async (b, q, m) => { const i = getInst(m.id); return needEditor(i).set(i, b, b.values || {}, ctxFor(i)); });
route('POST', '/api/i/:id/kick', async (b, q, m) => { const i = getInst(m.id); await gameOf(i).kick(i, b.id, ctxFor(i)); return { ok: true }; });
route('POST', '/api/i/:id/ban', async (b, q, m) => { const i = getInst(m.id); await gameOf(i).ban(i, b.id, ctxFor(i), b.name); return { ok: true }; });
// Whitelist and ban list. A game gives access.whitelist / access.bans (list, add, remove; the whitelist also on/setOn), or a reason it has none.
async function accessOf(i) {
  const a = gameOf(i).access || {}; const ctx = ctxFor(i); const out = {};
  for (const k of ['whitelist', 'bans']) {
    const L = a[k]; if (!L || (L.supported && !L.supported(i))) { out[k] = { supported: false, reason: (typeof a[k + 'Why'] === 'function' ? a[k + 'Why'](i) : a[k + 'Why']) || '' }; continue; }
    let list = [], error = ''; try { list = await L.list(i, ctx); } catch (e) { error = e.message; }
    out[k] = { supported: true, list, error, hint: typeof L.hint === 'function' ? L.hint(i) : L.hint, extra: L.extra || null, setOn: !!L.setOn, note: typeof L.note === 'function' ? L.note(i) : L.note || '', ...(L.on ? { on: await L.on(i) } : {}) };
  }
  return out;
}
route('GET', '/api/i/:id/access', async (b, q, m) => accessOf(getInst(m.id)));
route('POST', '/api/i/:id/access/:list', async (b, q, m) => {
  const i = getInst(m.id); const L = (gameOf(i).access || {})[m.list]; if (!L || !['whitelist', 'bans'].includes(m.list)) throw new Error('This game has no such list.');
  const ctx = ctxFor(i); const what = m.list === 'bans' ? 'ban list' : 'whitelist';
  if (b.action === 'add') { const who = String(b.who || '').trim(); if (!who) throw new Error('Type who to add.'); const r = await L.add(i, who, ctx, b); log(i.id, `Added ${(r && r.name) || who} to the ${what}.`, 'panel'); }
  else if (b.action === 'remove') { await L.remove(i, String(b.id || ''), ctx); log(i.id, `Removed ${b.name || b.id} from the ${what}.`, 'panel'); }
  else if ((b.action === 'on' || b.action === 'off') && L.setOn) { await L.setOn(i, b.action === 'on', ctx); log(i.id, `Whitelist turned ${b.action}.`, 'panel'); }
  else throw new Error('Unknown action.');
  saveInstances(); return accessOf(i);
});

route('GET', '/api/i/:id/settings', async (b, q, m) => { const i = getInst(m.id); return require('./lib/settinghelp').describe(i.game, await gameOf(i).settings.get(i)); });
route('POST', '/api/i/:id/settings', async (b, q, m) => { const i = getInst(m.id); gameOf(i).settings.set(i, b); saveInstances(); const r = rt(i.id); r.needsRestart = !!r.proc; log(i.id, `Settings saved: ${Object.keys(b).map((k) => k.replace(/^tweak\./, '')).join(', ')}.${r.proc ? ' Restart the server to apply.' : ''}`, 'panel'); settingsChanged(i); return { ok: true }; });

route('GET', '/api/i/:id/worlds', async (b, q, m) => { const i = getInst(m.id); return gameOf(i).worlds.list(i); });
route('POST', '/api/i/:id/worlds/create', async (b, q, m) => { const i = getInst(m.id); const g = gameOf(i); const r = await g.worlds.create(i, b, ctxFor(i)); saveInstances(); if (g.worldsUi) log(i.id, `Added ${r.id}. ${r.note || ''}`, 'panel'); else log(i.id, `New world "${b.name || r.id}" set as active. ${r.note || ''}`, 'panel'); return r; });
route('POST', '/api/i/:id/worlds/activate', async (b, q, m) => { const i = getInst(m.id); const r = await gameOf(i).worlds.activate(i, b.id, ctxFor(i)); saveInstances(); settingsChanged(i); log(i.id, r && r.live ? `Switching to ${b.id}...` : `Active world set to ${b.id}. Restart the server to load it.`, 'panel'); return { ok: true, live: !!(r && r.live) }; });
route('POST', '/api/i/:id/worlds/rename', async (b, q, m) => { const i = getInst(m.id); const w = gameOf(i).worlds; if (!w.rename) throw new Error('Renaming is not supported for this game.'); w.rename(i, b.id, b.name); return { ok: true }; });
route('POST', '/api/i/:id/worlds/delete', async (b, q, m) => {
  const i = getInst(m.id); const w = gameOf(i).worlds;
  const p = w.dir(i, b.id);
  if (fs.existsSync(p)) { const dest = path.join(backupRoot(i), `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}_deleted-world-${U.safeName(b.id)}`); fs.cpSync(p, fs.statSync(p).isDirectory() ? dest : path.join(dest, path.basename(p)), { recursive: true }); }
  w.remove(i, b.id); saveInstances(); log(i.id, `Deleted world ${b.id} (a copy was kept in Backups).`, 'panel'); return { ok: true };
});

route('GET', '/api/i/:id/backups', async (b, q, m) => { const d = backupRoot(getInst(m.id)); return fs.existsSync(d) ? fs.readdirSync(d).sort().reverse().map((n) => ({ name: n, size: U.dirSize(path.join(d, n)) })) : []; });
route('POST', '/api/i/:id/backup', async (b, q, m) => ({ name: backup(getInst(m.id)) }));
route('POST', '/api/i/:id/backup/restore', async (b, q, m) => { restoreBackup(getInst(m.id), b.name); return { ok: true }; });

route('GET', '/api/i/:id/content', async (b, q, m) => {
  const i = getInst(m.id); const g = gameOf(i);
  return { items: C.list(i).map((c) => ({ ...c, configFiles: g.content.configFiles(i, c) })), untracked: g.content.untracked(i), sources: await g.content.sources(i, hub), banner: g.content.banner(i), blocked: g.content.blocked ? g.content.blocked(i) : [], label: publicInst(i).contentLabel };
});
route('GET', '/api/i/:id/content/blocked', async (b, q, m) => { const i = getInst(m.id); const c = gameOf(i).content; return c && c.blocked ? c.blocked(i) : []; });
route('POST', '/api/i/:id/content/blocked', async (b, q, m) => {
  const i = getInst(m.id); const c = gameOf(i).content; if (!c.findBlocked) return { found: [], left: [] };
  if (b.action === 'dismiss') { c.dismissBlocked(i); return { found: [], left: [] }; }
  return c.findBlocked(i, ctxFor(i));
});
route('GET', '/api/i/:id/content/search', async (b, q, m) => { const i = getInst(m.id); const o = searchOpts(q); return asPage(await gameOf(i).content.search(i, q.get('source'), q.get('q') || '', hub, o), o); });
route('POST', '/api/i/:id/content/install', async (b, q, m) => { const i = getInst(m.id); return gameOf(i).content.install(i, b.source, b.item, ctxFor(i), hub); });
route('POST', '/api/i/:id/content/install-url', async (b, q, m) => {
  const i = getInst(m.id); const tmp = U.tmpPath('dl');
  log(i.id, `Downloading ${b.url}...`, 'panel');
  const filename = await U.download(b.url, tmp);
  try { return await gameOf(i).content.installFile(i, tmp, b.filename || filename, { source: 'link', url: b.url }, ctxFor(i)); } finally { fs.rmSync(tmp, { force: true }); }
});
route('POST', '/api/i/:id/content/toggle', async (b, q, m) => {
  const i = getInst(m.id); const it = C.setEnabled(i, b.id, !!b.enabled); const g = gameOf(i);
  if (g.content.onToggle) g.content.onToggle(i, it, !!b.enabled);
  log(i.id, `${b.enabled ? 'Enabled' : 'Disabled'} "${it.name}". Restart the server to apply.`, 'panel'); return it;
});
route('POST', '/api/i/:id/content/remove', async (b, q, m) => {
  const i = getInst(m.id); const it = C.remove(i, b.id); const g = gameOf(i);
  if (it && g.content.onRemove) g.content.onRemove(i, it);
  saveInstances(); log(i.id, `Removed "${it ? it.name : b.id}".`, 'panel'); return { ok: true };
});

route('GET', '/api/i/:id/files', async (b, q, m) => {
  const i = getInst(m.id); const p = safeFile(i, q.get('path'));
  if (!fs.existsSync(p)) return { path: q.get('path') || '', entries: [] };
  if (fs.statSync(p).isFile()) {
    const st = fs.statSync(p);
    if (st.size > 2 * 1024 * 1024) throw new Error('File too large to edit here (over 2 MB).');
    if (!TEXT_EXT.test(p) && !/^[^.]+$/.test(path.basename(p))) throw new Error('Only text files can be opened here.');
    return { file: true, path: path.relative(i.dir, p), content: fs.readFileSync(p, 'utf8') };
  }
  const entries = fs.readdirSync(p, { withFileTypes: true }).map((e) => {
    let size = 0; let mtime = 0; try { const st = fs.statSync(path.join(p, e.name)); size = st.size; mtime = st.mtimeMs; } catch {}
    return { name: e.name, dir: e.isDirectory(), size, mtime, text: !e.isDirectory() && TEXT_EXT.test(e.name) };
  }).sort((a, b2) => (b2.dir - a.dir) || a.name.localeCompare(b2.name));
  return { path: path.relative(i.dir, p), entries };
});
// Show the folder in Windows File Explorer. Only ever opens a folder inside the server's own folder, never a file.
route('POST', '/api/i/:id/open-folder', async (b, q, m) => {
  const i = getInst(m.id); let p = safeFile(i, b.path);
  if (!fs.existsSync(p)) throw new Error("That folder doesn't exist yet. Install the server first.");
  if (!fs.statSync(p).isDirectory()) p = path.dirname(p);
  // Opens the parent folder with this one highlighted, so everything around it is visible too.
  spawn('explorer.exe', [`/select,"${p}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {}).unref();
  return { ok: true, path: p };
});
route('POST', '/api/i/:id/files', async (b, q, m) => {
  const i = getInst(m.id); const p = safeFile(i, b.path);
  if (!TEXT_EXT.test(p)) throw new Error('Only text files can be edited here.');
  fs.writeFileSync(p, b.content); log(i.id, `Saved ${b.path}.`, 'panel'); return { ok: true };
});
route('GET', '/api/i/:id/content-file', async (b, q, m) => {
  const i = getInst(m.id); const it = C.find(i, q.get('item'));
  const rel = q.get('file');
  const p = it && it.files.includes(rel) ? C.filePath(i, it, rel) : safeFile(i, rel);
  return { content: fs.readFileSync(p, 'utf8') };
});
route('POST', '/api/i/:id/content-file', async (b, q, m) => {
  const i = getInst(m.id); const it = C.find(i, b.item);
  const p = it && it.files.includes(b.file) ? C.filePath(i, it, b.file) : safeFile(i, b.file);
  fs.writeFileSync(p, b.content); const g = gameOf(i); const live = it && rt(i.id).state === 'running' && g.content.onConfigSaved && await g.content.onConfigSaved(i, it, ctxFor(i));
  log(i.id, `Saved ${b.file}.${live ? ' It is in use now.' : ' Restart the server to apply.'}`, 'panel'); return { ok: true, live: !!live };
});

// ---------------------------------------------------------------- HTTP server
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('Upload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const PUBLIC = path.join(U.HUB, 'public');

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  // Local-only panel: refuse requests addressed to other host names (DNS rebinding) or posted from other sites.
  const host = (req.headers.host || '').split(':')[0];
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) { res.writeHead(403); return res.end('Forbidden'); }
  if (req.method !== 'GET' && req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin)) { res.writeHead(403); return res.end('Forbidden'); }
  try {
    if (u.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      for (const inst of instances) res.write(`event: state\ndata: ${JSON.stringify({ inst: inst.id, state: rt(inst.id).state })}\n\n`);
      clients.add(res); req.on('close', () => clients.delete(res));
      return;
    }
    const pk = u.pathname.match(/^\/api\/modpacks\/([^/]+)\/upload$/);
    if (pk && req.method === 'POST') {
      const filename = path.basename(decodeURIComponent(req.headers['x-filename'] || 'modpack.zip'));
      const tmp = U.tmpPath(filename);
      fs.writeFileSync(tmp, await readBody(req, 4 * 1024 * 1024 * 1024));
      const opts = JSON.parse(decodeURIComponent(req.headers['x-options'] || '%7B%7D'));
      try { return send(res, 200, await importPack(pk[1], { file: tmp, filename }, opts)); } finally { fs.rmSync(tmp, { force: true }); }
    }
    const up = u.pathname.match(/^\/api\/i\/([^/]+)\/content\/upload$/);
    if (up && req.method === 'POST') {
      const i = getInst(up[1]);
      const filename = path.basename(decodeURIComponent(req.headers['x-filename'] || 'upload.bin'));
      const tmp = U.tmpPath(filename);
      fs.writeFileSync(tmp, await readBody(req, 2 * 1024 * 1024 * 1024));
      try { return send(res, 200, await gameOf(i).content.installFile(i, tmp, filename, { source: 'file' }, ctxFor(i))); } finally { fs.rmSync(tmp, { force: true }); }
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = u.pathname.match(r.re); if (!m) continue;
      const body = req.method === 'POST' ? JSON.parse((await readBody(req, 10 * 1024 * 1024)).toString() || '{}') : {};
      return send(res, 200, (await r.fn(body, u.searchParams, m.groups || {})) ?? null);
    }
    const ic = u.pathname.match(/^\/icons\/([a-z0-9-]+)$/);
    if (ic) { const f = icons.lookup(ic[1]); if (!f) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': 'max-age=86400' }); return fs.createReadStream(f.file).pipe(res); }
    const file = path.join(PUBLIC, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
    if (file.startsWith(PUBLIC) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(404); res.end('Not found');
  } catch (e) {
    const id = (u.pathname.match(/^\/api\/i\/([^/]+)/) || [])[1];
    log(id && instances.some((x) => x.id === id) ? id : null, `Error: ${e.message}`, 'err');
    send(res, 400, { error: e.message });
  }
});

server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.error(`Port ${hub.port} is already in use — is the hub already running?`); process.exit(1); } throw e; });
server.listen(hub.port, '127.0.0.1', async () => {
  hubLog(`Brody's Server Setter Upper running at http://localhost:${hub.port}`);
  // Clean leftover temp files.
  try { for (const f of fs.readdirSync(U.TMP)) fs.rmSync(path.join(U.TMP, f), { recursive: true, force: true }); } catch {}
  setTimeout(() => refreshVersionCache().catch(() => {}), 15000);
  playit.setLogger((l) => emit('playit', { line: l }));
  noip.init(() => hub.noip, (l) => hubLog(l)); noip.startLoop();
  icons.ensure().catch(() => {});
  update.init({ emit, launch: launchOutside, busy: () => instances.filter((i) => rt(i.id).state === 'installing').map((i) => i.name) });
  if (hub.network === 'playit' && playit.hasSecret()) playit.start().catch((e) => hubLog(`playit.gg: ${e.message}`));
  // "Start when PC starts" servers only start when BSSU was launched by Windows at login (the Startup shortcut passes --boot).
  // Opening the app, refreshing, or restarting BSSU never auto-starts them; a restart only brings back what was already running.
  const atBoot = process.argv.includes('--boot');
  const resume = U.readJSON(RESUME_FILE, null); fs.rmSync(RESUME_FILE, { force: true });
  const fresh = resume && Date.now() - resume.at < 10 * 60e3;
  const toStart = instances.filter((i) => gameOf(i).installed(i) && ((atBoot && i.autoStart) || (fresh && resume.ids.includes(i.id))));
  hubLog(atBoot ? 'Started with Windows.' : fresh ? 'Restarted — bringing back servers that were running.' : 'Started (servers stay as they are until you start them).');
  for (const inst of toStart) {
    log(inst.id, atBoot && inst.autoStart ? 'Started by BSSU because "Start when PC starts" is on for this server.' : 'Started by BSSU because it was running before BSSU restarted or updated.', 'panel');
    startInst(inst).catch((e) => log(inst.id, `Auto-start failed: ${e.message}`, 'err'));
    await U.sleep(2000);
  }
});

process.on('uncaughtException', (e) => hubLog(`Unexpected error: ${e.stack || e.message}`));
process.on('unhandledRejection', (e) => hubLog(`Unexpected error: ${e && (e.stack || e.message)}`));
const shutdown = async () => { hubLog('Hub shutting down — stopping servers...'); playit.stop(); await Promise.all(instances.map((i) => stopInst(i).catch(() => {}))); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
