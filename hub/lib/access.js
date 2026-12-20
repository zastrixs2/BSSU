// Shared bits for whitelists and ban lists: reading Steam IDs in the forms people paste, and Minecraft player IDs.
'use strict';
const crypto = require('crypto');
const U = require('./util');

const BASE = 76561197960265728n;
// Accepts 7656119..., a steamcommunity.com/profiles/ link, STEAM_0:1:123 or [U:1:246]. Returns the 17-digit ID or null.
function steam64(text) {
  const t = String(text || '').trim();
  let m = t.match(/(?:^|profiles\/)(7656\d{13})\b/); if (m) return m[1];
  m = t.match(/^STEAM_[0-5]:([01]):(\d{1,10})$/i); if (m) return String(BASE + BigInt(m[2]) * 2n + BigInt(m[1]));
  m = t.match(/^\[?U:1:(\d{1,10})\]?$/i); if (m) return String(BASE + BigInt(m[1]));
  return null;
}
const steam2 = (id64) => { const n = BigInt(id64) - BASE; return `STEAM_0:${n % 2n}:${n / 2n}`; };   // Garry's Mod style
const steam3 = (id64) => `[U:1:${BigInt(id64) - BASE}]`;                                           // Team Fortress 2 style
const needSteam = (text) => { const id = steam64(text); if (!id) throw new Error('Paste a Steam ID (it starts with 7656 and has 17 digits) or a steamcommunity.com/profiles/ link. A profile with a custom name: open it in Steam, the number is in its link.'); return id; };

// Minecraft: real accounts are looked up at Mojang. Servers in offline mode make the ID from the name, like the game does.
const dashed = (h) => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
async function minecraftId(name, online) {
  const n = String(name || '').trim(); if (!/^[A-Za-z0-9_]{2,16}$/.test(n)) throw new Error('Type a Minecraft player name (letters, numbers and _).');
  if (!online) { const h = crypto.createHash('md5').update('OfflinePlayer:' + n).digest(); h[6] = (h[6] & 0x0f) | 0x30; h[8] = (h[8] & 0x3f) | 0x80; return { uuid: dashed(h.toString('hex')), name: n }; }
  let r; try { r = await U.fetchJSON(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(n)}`); } catch (e) { throw new Error(/404|204|Unexpected end/.test(e.message) ? `There's no Minecraft player called "${n}".` : `Couldn't look up "${n}" at Mojang: ${e.message}`); }
  if (!r || !r.id) throw new Error(`There's no Minecraft player called "${n}".`);
  return { uuid: dashed(r.id), name: r.name };
}

module.exports = { steam64, steam2, steam3, needSteam, minecraftId };

// Some games keep their lists in an SQLite file (TShock, Project Zomboid). BSSU only reads it; changes go through the game's own commands.
let sqlite = null;
function readDb(file, sql, ...args) {
  if (!require('fs').existsSync(file)) return [];
  if (!sqlite) { const w = process.emitWarning; process.emitWarning = (m, ...a) => (/SQLite/i.test(String(m)) ? undefined : w.call(process, m, ...a)); try { sqlite = require('node:sqlite'); } finally { process.emitWarning = w; } }
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  // Big numbers (TShock keeps times as .NET ticks) come back as BigInt; small ones are made plain numbers again.
  try { const st = db.prepare(sql); st.setReadBigInts(true); return st.all(...args).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? (v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : String(v)) : v]))); } catch { return []; } finally { db.close(); }
}
// Changes that need the server running wait here (inst.accessQueue) and are sent the next time it starts.
// Undoing a change that is still waiting just drops it.
const queue = (inst, item) => { const q = inst.accessQueue || []; const had = q.find((x) => x.list === item.list && x.key === item.key); inst.accessQueue = [...q.filter((x) => x !== had), ...(had && !!had.remove !== !!item.remove ? [] : [item])]; };
const queued = (inst, list) => (inst.accessQueue || []).filter((q) => q.list === list);
async function flush(inst, send) { const q = inst.accessQueue || []; inst.accessQueue = []; for (const it of q) { try { await send(it); } catch {} } }
module.exports.readDb = readDb; module.exports.queue = queue; module.exports.queued = queued; module.exports.flush = flush;
