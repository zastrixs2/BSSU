// Remote console clients used to send commands to servers whose console can't be piped.
//  - send():    Source RCON over TCP (Counter-Strike 2, Garry's Mod, Team Fortress 2, Project Zomboid)
//  - webSend(): Rust's WebSocket RCON
// Both only ever connect to this PC.
'use strict';
const net = require('net');
const crypto = require('crypto');

const makePassword = () => crypto.randomBytes(18).toString('base64url');
const HOST = '127.0.0.1';

function packet(id, type, body) {
  const b = Buffer.from(body, 'utf8'); const p = Buffer.alloc(b.length + 14);
  p.writeInt32LE(b.length + 10, 0); p.writeInt32LE(id, 4); p.writeInt32LE(type, 8); b.copy(p, 12);
  return p;
}
// Runs one command and resolves with everything the server answered.
function send(port, password, command, { timeout = 5000, host = HOST } = {}) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port }); let buf = Buffer.alloc(0); let out = ''; let authed = false; let quiet = null; let finished = false;
    const done = (err) => { if (finished) return; finished = true; clearTimeout(t); clearTimeout(quiet); s.destroy(); if (err) reject(err); else resolve(out.replace(/\0/g, '').trim()); };
    const t = setTimeout(() => done(authed ? null : new Error("The server's remote console didn't answer.")), timeout);
    s.on('connect', () => s.write(packet(1, 3, password)));
    s.on('error', (e) => done(authed ? null : new Error(e.code === 'ECONNREFUSED' ? "The server's remote console isn't ready yet." : e.message)));
    s.on('close', () => done(authed ? null : new Error("The server closed its remote console.")));
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4) {
        const len = buf.readInt32LE(0); if (len < 10 || len > 1 << 20) return done(new Error('Unexpected answer from the remote console.'));
        if (buf.length < len + 4) break;
        const id = buf.readInt32LE(4), type = buf.readInt32LE(8), body = buf.toString('utf8', 12, len + 2); buf = buf.subarray(len + 4);
        if (!authed) {
          if (type !== 2) continue;               // an empty packet comes before the login answer
          if (id === -1) return done(new Error('The remote console refused the password.'));
          authed = true; s.write(packet(2, 2, command)); s.write(packet(3, 0, ''));
          quiet = setTimeout(done, 1500); continue;
        }
        // The answer to the empty marker packet means the output is complete. CS2 sends it too early, so give it a moment when nothing came yet.
        if (id === 3) { if (out) return done(); clearTimeout(quiet); quiet = setTimeout(done, 700); continue; }
        out += body; clearTimeout(quiet); quiet = setTimeout(done, 400);
      }
    });
  });
}

// Rust: ws://127.0.0.1:<port>/<password>, JSON messages. One connection per server is kept open: Rust stops answering when
// every command opens a new one.
let nextId = 1000; const open = new Map();
function webOpen(port, password) {
  const key = `${port}/${password}`; if (open.has(key)) return open.get(key);
  const p = new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${HOST}:${port}/${encodeURIComponent(password)}`); const wait = new Map(); let up = false;
    const gone = () => { if (open.get(key) === p) open.delete(key); for (const f of wait.values()) f(null); wait.clear(); if (!up) reject(new Error("The server's remote console isn't ready yet.")); };
    const t = setTimeout(() => { if (!up) { try { ws.close(); } catch {} gone(); } }, 5000);
    ws.onopen = () => { up = true; clearTimeout(t); resolve({ ws, wait }); };
    ws.onerror = ws.onclose = () => { clearTimeout(t); gone(); };
    ws.onmessage = (m) => { try { const j = JSON.parse(m.data); const f = wait.get(j.Identifier); if (f) { wait.delete(j.Identifier); f(String(j.Message || '').trim()); } } catch {} };
  });
  open.set(key, p); return p;
}
// Commands that print nothing get no answer, so after `timeout` this resolves with '' unless an answer is needed.
async function webSend(port, password, command, { timeout = 4000, need = false } = {}) {
  const { ws, wait } = await webOpen(port, password); const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { wait.delete(id); if (need) reject(new Error("The server's remote console didn't answer.")); else resolve(''); }, timeout);
    wait.set(id, (v) => { clearTimeout(t); if (v === null && need) reject(new Error('The server closed its remote console.')); else resolve(v || ''); });
    ws.send(JSON.stringify({ Identifier: id, Message: command, Name: 'BSSU' }));
  });
}

module.exports = { send, webSend, makePassword };
