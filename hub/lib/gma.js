// Garry's Mod addon files (.gma) from the Steam Workshop. Older items arrive LZMA-compressed ("..._legacy.bin"), so there's a small decoder here too.
'use strict';

// Plain LZMA ("LZMA alone": 5 property bytes, 8 size bytes, data). Straight port of the public-domain reference decoder.
function unlzma(src) {
  const d = src[0]; if (d >= 225) throw new Error('Not an LZMA file.');
  const lc = d % 9, lp = ((d / 9) | 0) % 5, pb = (d / 45) | 0; const size = Number(src.readBigUInt64LE(5));
  if (!(size > 0 && size < 2 ** 31)) throw new Error('This addon is too large to unpack.');
  const out = Buffer.allocUnsafe(size); let o = 0, pos = 18;
  const probs = (n) => new Uint16Array(n).fill(1024);
  let code = src.readUInt32BE(14) >>> 0, range = 0xFFFFFFFF;
  const bit = (p, i) => {
    const v = p[i]; const bound = (range >>> 11) * v; let r;
    if (code < bound) { range = bound; p[i] = v + ((2048 - v) >>> 5); r = 0; } else { range = (range - bound) >>> 0; code = (code - bound) >>> 0; p[i] = v - (v >>> 5); r = 1; }
    if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | (src[pos++] | 0)) >>> 0; }
    return r;
  };
  const direct = (n) => { let r = 0; while (n--) { range >>>= 1; let b = 0; if (code >= range) { code = (code - range) >>> 0; b = 1; } if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | (src[pos++] | 0)) >>> 0; } r = (r << 1) | b; } return r >>> 0; };
  const tree = (p, off, n) => { let m = 1; for (let i = 0; i < n; i++) m = (m << 1) | bit(p, off + m); return m - (1 << n); };
  const rtree = (p, off, n) => { let m = 1, s = 0; for (let i = 0; i < n; i++) { const b = bit(p, off + m); m = (m << 1) | b; s |= b << i; } return s; };
  const lenCoder = () => ({ c: probs(2), low: probs(16 * 8), mid: probs(16 * 8), high: probs(256) });
  const readLen = (L, ps) => (bit(L.c, 0) === 0 ? tree(L.low, ps << 3, 3) : bit(L.c, 1) === 0 ? 8 + tree(L.mid, ps << 3, 3) : 16 + tree(L.high, 0, 8));
  const lit = probs(0x300 << (lc + lp)), isMatch = probs(192), isRep = probs(12), g0 = probs(12), g1 = probs(12), g2 = probs(12), rep0Long = probs(192), posSlot = probs(256), posDec = probs(128), align = probs(16);
  const len = lenCoder(), repLen = lenCoder(); let r0 = 0, r1 = 0, r2 = 0, r3 = 0, st = 0; const pMask = (1 << pb) - 1, lMask = (1 << lp) - 1;
  while (o < size) {
    const ps = o & pMask;
    if (bit(isMatch, (st << 4) + ps) === 0) {
      const base = 0x300 * (((o & lMask) << lc) + ((o ? out[o - 1] : 0) >> (8 - lc))); let s = 1;
      if (st >= 7) { let m = out[o - r0 - 1]; do { const mb = (m >> 7) & 1; m <<= 1; const b = bit(lit, base + ((1 + mb) << 8) + s); s = (s << 1) | b; if (mb !== b) break; } while (s < 0x100); }
      while (s < 0x100) s = (s << 1) | bit(lit, base + s);
      out[o++] = s & 0xFF; st = st < 4 ? 0 : st < 10 ? st - 3 : st - 6; continue;
    }
    let n;
    if (bit(isRep, st)) {
      if (bit(g0, st) === 0) { if (bit(rep0Long, (st << 4) + ps) === 0) { st = st < 7 ? 9 : 11; out[o] = out[o - r0 - 1]; o++; continue; } }
      else { let dist; if (bit(g1, st) === 0) dist = r1; else { if (bit(g2, st) === 0) dist = r2; else { dist = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = dist; }
      n = readLen(repLen, ps); st = st < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0; n = readLen(len, ps); st = st < 7 ? 7 : 10;
      const slot = tree(posSlot, Math.min(n, 3) << 6, 6);
      if (slot < 4) r0 = slot;
      else {
        const nb = (slot >> 1) - 1; r0 = ((2 | (slot & 1)) << nb) >>> 0;
        if (slot < 14) r0 += rtree(posDec, r0 - slot, nb); else r0 = (r0 + ((direct(nb - 4) << 4) >>> 0) + rtree(align, 0, 4)) >>> 0;
      }
      if (r0 === 0xFFFFFFFF) break;
    }
    if (r0 >= o) throw new Error('This addon file is damaged.');
    n += 2; while (n-- && o < size) { out[o] = out[o - r0 - 1]; o++; }
  }
  return out;
}

const isGma = (b) => b.length > 8 && b.toString('latin1', 0, 4) === 'GMAD';
const open = (buf) => { const b = isGma(buf) ? buf : unlzma(buf); if (!isGma(b)) throw new Error("This isn't a Garry's Mod addon."); return b; };
// Names of the files inside, without unpacking them.
function list(b) {
  let p = 5 + 16; const str = () => { const e = b.indexOf(0, p); const s = b.toString('utf8', p, e); p = e + 1; return s; };
  if (b[4] > 1) while (str()) { /* required content, unused */ }
  str(); str(); str(); p += 4; const files = [];
  while (b.readUInt32LE(p)) { p += 4; const name = str(); files.push(name); p += 12; }
  return files;
}
// Unpacks an addon into a folder. Programs and names that point outside the folder are left out.
function extract(b, dir) {
  const fs = require('fs'), path = require('path');
  let p = 5 + 16; const str = () => { const e = b.indexOf(0, p); const s = b.toString('utf8', p, e); p = e + 1; return s; };
  if (b[4] > 1) while (str()) { /* required content, unused */ }
  str(); str(); str(); p += 4; const files = [];
  while (b.readUInt32LE(p)) { p += 4; const name = str(); const size = Number(b.readBigInt64LE(p)); p += 12; files.push({ name, size }); }
  p += 4; const root = path.resolve(dir);
  for (const f of files) {
    const at = p; p += f.size; if (f.size < 0 || p > b.length) throw new Error('This addon file is damaged.');
    const dest = path.resolve(root, f.name); if (!dest.startsWith(root + path.sep) || /[:*?"<>|]/.test(f.name) || /\.(exe|dll|bat|cmd|ps1|vbs|com|scr|lnk|js)$/i.test(f.name)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b.subarray(at, p));
  }
  return files.map((f) => f.name);
}
const gamemodes = (files) => [...new Set(files.map((f) => (f.match(/^gamemodes\/([^/]+)\/gamemode\//i) || [])[1]).filter(Boolean))];
const maps = (files) => files.map((f) => (f.match(/^maps\/([^/]+)\.bsp$/i) || [])[1]).filter(Boolean);

module.exports = { open, list, extract, gamemodes, maps, unlzma };
