// Finds a game the user already installed with Steam (any Steam library folder), so BSSU can run a server from that copy.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

let steamDir; // read from the registry once
function steamPath() {
  if (steamDir !== undefined) return steamDir;
  steamDir = null;
  try { const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); steamDir = (out.match(/SteamPath\s+REG_SZ\s+(.+)/) || [])[1]?.trim() || null; } catch {}
  if (!steamDir) for (const d of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) if (fs.existsSync(d)) { steamDir = d; break; }
  return steamDir;
}
// Steam's .vdf text files: "key" "value" pairs, with backslashes doubled.
const vdfValues = (txt, key) => [...txt.matchAll(new RegExp(`"${key}"\\s+"((?:[^"\\\\]|\\\\.)*)"`, 'g'))].map((m) => m[1].replace(/\\\\/g, '\\'));
function libraries() {
  const s = steamPath(); if (!s) return [];
  let txt = ''; try { txt = fs.readFileSync(path.join(s, 'steamapps', 'libraryfolders.vdf'), 'utf8'); } catch {}
  const seen = new Set(); return [s, ...vdfValues(txt, 'path')].map((p) => path.normalize(p)).filter((p) => !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()));
}

const cache = new Map(); // app id -> { at, result }
// { root, build, ready } for an installed Steam game, or null. ready is false while Steam is still downloading or updating it.
function find(app, check = () => true) {
  const c = cache.get(app); if (c && Date.now() - c.at < 15000) return c.result;
  let result = null;
  for (const lib of libraries()) {
    let acf; try { acf = fs.readFileSync(path.join(lib, 'steamapps', `appmanifest_${app}.acf`), 'utf8'); } catch { continue; }
    const dir = vdfValues(acf, 'installdir')[0]; if (!dir) continue;
    const root = path.join(lib, 'steamapps', 'common', dir); if (!check(root)) continue;
    const flags = Number(vdfValues(acf, 'StateFlags')[0]) || 0;
    result = { root, build: vdfValues(acf, 'buildid')[0] || '', ready: flags === 4 }; break;
  }
  cache.set(app, { at: Date.now(), result }); return result;
}

module.exports = { find, libraries };
