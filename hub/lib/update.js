// Updates: looks for a newer BSSU online, downloads it when the user says so, and hands over to the installer (/update).
// hub/update.json holds { url, key }: where releases live, and the public key every release must be signed with.
// The matching private key never leaves the developer's PC, so a file swapped on the download site is refused here.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const U = require('./util');

const CFG = U.readJSON(path.join(U.HUB, 'update.json'), {});
const DIR = path.join(U.DATA, 'update');
const ERR = path.join(U.DATA, 'update-error.txt'); // written by the installer when an update fails
const MAX = 300 * 1024 * 1024;
const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const build = readText(path.join(U.HUB, 'build.txt')); // missing in the developer's own copy, which never updates itself
const verName = (b) => (/^\d{14}$/.test(b) ? `${b.slice(0, 4)}.${b.slice(4, 6)}.${b.slice(6, 8)}.${b.slice(8, 12)}` : 'developer copy');
const number = readText(path.join(U.HUB, 'version.txt')); // 1.0, 1.01 ... set by publish.ps1; the build time still decides what's newer
const canCheck = !!(CFG.url && CFG.key);
const enabled = canCheck && !!build; // the developer's copy can look, but never installs

let hooks = { emit() {}, launch: async () => {}, busy: () => [] };
let manifest = null; let checkedAt = 0; let checking = null;
const state = { enabled, canCheck, latest: '', version: number ? number + (build ? '' : ' (developer copy)') : verName(build), phase: 'idle', percent: 0, error: '', available: null };
const set = (o) => { Object.assign(state, o); hooks.emit('update', state); };
const get = () => state;

function verify(data, sig) {
  const key = crypto.createPublicKey({ key: Buffer.from(CFG.key, 'base64'), format: 'der', type: 'spki' });
  if (!crypto.verify(null, data, key, sig)) throw new Error("This update isn't signed by the maker of BSSU, so it was ignored.");
  const m = JSON.parse(data.toString('utf8'));
  if (!/^\d{14}$/.test(m.build) || !/^[0-9a-f]{64}$/.test(m.sha256) || !(m.size > 0 && m.size < MAX)) throw new Error('The update information is damaged.');
  return m;
}
async function grab(name) {
  const r = await fetch(new URL(name, CFG.url), { headers: { 'User-Agent': U.UA }, cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Couldn't check for updates (${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}
// Looks for a newer version. Quick repeat calls share one request and one answer.
function check(force) {
  if (!canCheck || (!enabled && !force) || state.phase !== 'idle') return Promise.resolve(state);
  if (checking) return checking;
  if (!force && Date.now() - checkedAt < 4 * 60e3) return Promise.resolve(state);
  checking = (async () => {
    const data = await grab('update.json'); const sig = Buffer.from((await grab('update.json.sig')).toString('utf8'), 'base64');
    const m = verify(data, sig); checkedAt = Date.now();
    manifest = enabled && m.build > build ? m : null;
    set({ latest: /^\d{1,3}\.\d{1,2}$/.test(m.version) ? m.version : verName(m.build), available: manifest && { build: m.build, version: /^\d{1,3}\.\d{1,2}$/.test(m.version) ? m.version : verName(m.build), notes: String(m.notes || '').slice(0, 4000), size: m.size } });
    return state;
  })().finally(() => { checking = null; });
  return checking;
}
async function install() {
  if (!manifest) throw new Error('BSSU is already up to date.');
  if (state.phase !== 'idle') throw new Error('The update is already on its way.');
  const busy = hooks.busy(); if (busy.length) throw new Error(`Wait for ${busy.join(', ')} to finish installing first.`);
  const m = manifest; const file = path.join(DIR, 'BSSU-Setup.exe');
  set({ phase: 'downloading', percent: 0, error: '' });
  try {
    fs.rmSync(ERR, { force: true }); fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
    const stop = new AbortController(); let stall = setTimeout(() => stop.abort(), 30000);
    const r = await fetch(new URL('BSSU-Setup.exe', CFG.url), { headers: { 'User-Agent': U.UA }, signal: stop.signal });
    if (!r.ok) throw new Error(`The download failed (${r.status}).`);
    const hash = crypto.createHash('sha256'); const fd = fs.openSync(file, 'w'); let got = 0;
    try {
      for await (const c of r.body) {
        clearTimeout(stall); stall = setTimeout(() => stop.abort(), 30000);
        got += c.length; if (got > m.size) break;
        hash.update(c); fs.writeSync(fd, c);
        const percent = Math.floor(got / m.size * 100); if (percent !== state.percent) set({ percent });
      }
    } finally { clearTimeout(stall); fs.closeSync(fd); }
    if (got !== m.size || hash.digest('hex') !== m.sha256) throw new Error("The download doesn't match what was published, so it wasn't installed. Try again.");
    const late = hooks.busy(); if (late.length) throw new Error(`Wait for ${late.join(', ')} to finish installing first.`);
    set({ phase: 'installing' });
    await hooks.launch(`"${file}" /update "/dir=${U.ROOT}"`);
    // Normally the installer stops this hub now. If it gives up before that, say so.
    const end = Date.now() + 5 * 60e3;
    const watch = setInterval(() => {
      const e = readText(ERR); if (!e && Date.now() < end) return;
      clearInterval(watch); fs.rmSync(ERR, { force: true }); set({ phase: 'idle', percent: 0, error: e || "The update didn't start. Try again." });
    }, 1000);
  } catch (e) {
    fs.rmSync(DIR, { recursive: true, force: true });
    const error = e.name === 'AbortError' ? 'The download stopped. Check your internet and try again.' : e.message;
    set({ phase: 'idle', percent: 0, error }); throw new Error(error);
  }
  return state;
}
function init(h) {
  hooks = { ...hooks, ...h };
  state.error = readText(ERR); try { fs.rmSync(ERR, { force: true }); fs.rmSync(DIR, { recursive: true, force: true }); } catch {}
  if (enabled) { setTimeout(() => check().catch(() => {}), 5000); setInterval(() => check().catch(() => {}), 5 * 60e3); }
}
module.exports = { init, get, check, install, verify };
