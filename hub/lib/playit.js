// playit.gg tunnel: lets friends join without port forwarding.
// Flow: claim code -> user approves at playit.gg (link) -> exchange code for a secret -> run playitd with that secret.
// Tunnels themselves (which game/port) are added by the user on the playit.gg dashboard.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const U = require('./util');

const DIR = path.join(U.TOOLS, 'playit');
const CLI = path.join(DIR, 'playit.exe');
const DAEMON = path.join(DIR, 'playitd.exe');
const STATE_DIR = path.join(U.DATA, 'playit');
const SECRET = path.join(STATE_DIR, 'secret.txt');
fs.mkdirSync(STATE_DIR, { recursive: true });

const st = { status: fs.existsSync(SECRET) ? 'stopped' : 'not-setup', claimUrl: null, log: [], proc: null, claimProc: null, error: null };
let onLog = () => {};
function log(line) { const l = String(line).trim(); if (!l) return; st.log.push({ t: Date.now(), line: l }); if (st.log.length > 300) st.log.shift(); onLog(l); }

async function ensureBinaries() {
  if (fs.existsSync(CLI) && fs.existsSync(DAEMON)) return;
  log('Downloading the playit.gg agent...');
  const rel = await U.fetchJSON('https://api.github.com/repos/playit-cloud/playit-agent/releases/latest');
  const get = (name) => (rel.assets.find((a) => a.name === name) || {}).browser_download_url;
  const cli = get('playit-windows-x86_64-signed.exe'); const daemon = get('playitd-windows-x86_64-signed.exe');
  if (!cli || !daemon) throw new Error('Could not find the playit Windows agent in the latest release.');
  fs.mkdirSync(DIR, { recursive: true });
  await U.download(cli, CLI); await U.download(daemon, DAEMON);
  log(`playit agent ${rel.tag_name} downloaded.`);
}
const runCli = (args) => new Promise((resolve, reject) => execFile(CLI, args, { windowsHide: true, timeout: 30000 }, (e, out, err) => (e ? reject(new Error(String(err || e.message).trim())) : resolve(String(out).trim()))));

async function setup() {
  if (st.claimProc) return status();
  await ensureBinaries();
  const code = (await runCli(['claim', 'generate'])).split(/\s+/).pop();
  st.claimUrl = await runCli(['claim', 'url', code, '--name', `BSSU (${require('os').hostname()})`]);
  st.claimUrl = (st.claimUrl.match(/https?:\/\/\S+/) || [st.claimUrl])[0];
  st.status = 'claiming'; st.error = null;
  log(`Open this link and approve the agent on playit.gg: ${st.claimUrl}`);
  // Wait (up to 15 minutes) for the user to approve, then save the secret and start the tunnel.
  const p = spawn(CLI, ['claim', 'exchange', code, '--wait', '900'], { windowsHide: true });
  st.claimProc = p;
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => log(d.toString()));
  p.on('exit', (c) => {
    st.claimProc = null;
    const secret = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || '';
    if (c === 0 && /^[A-Za-z0-9_\-]{20,}$/.test(secret)) {
      fs.writeFileSync(SECRET, secret);
      st.claimUrl = null; log('playit.gg agent approved and saved.');
      start().catch((e) => { st.error = e.message; log(e.message); });
    } else { st.status = 'not-setup'; st.claimUrl = null; st.error = 'Approval timed out or failed — click Set up again.'; log(st.error); }
  });
  return status();
}
async function start() {
  if (st.proc) return status();
  if (!fs.existsSync(SECRET)) throw new Error('Set up playit.gg first.');
  await ensureBinaries();
  const secret = fs.readFileSync(SECRET, 'utf8').trim();
  st.proc = spawn(DAEMON, ['--secret', secret, '--log-path', path.join(STATE_DIR, 'playitd.log')], { windowsHide: true, cwd: STATE_DIR });
  st.status = 'running'; st.error = null;
  log('playit.gg tunnel agent started.');
  const pipe = (s) => s.on('data', (d) => d.toString().split(/\r?\n/).forEach(log));
  pipe(st.proc.stdout); pipe(st.proc.stderr);
  st.proc.on('exit', (c) => { st.proc = null; if (st.status === 'running') { st.status = 'stopped'; log(`playit agent exited (code ${c}).`); } });
  return status();
}
function stop() { if (st.proc) { st.status = 'stopped'; try { st.proc.kill(); } catch {} } return status(); }
function reset() { stop(); if (st.claimProc) try { st.claimProc.kill(); } catch {} fs.rmSync(SECRET, { force: true }); st.status = 'not-setup'; st.claimUrl = null; log('playit.gg agent removed from this PC.'); return status(); }
function status() { return { status: st.status, claimUrl: st.claimUrl, error: st.error, installed: fs.existsSync(CLI), log: st.log.slice(-40) }; }

module.exports = { setup, start, stop, reset, status, setLogger: (fn) => { onLog = fn; }, hasSecret: () => fs.existsSync(SECRET) };
