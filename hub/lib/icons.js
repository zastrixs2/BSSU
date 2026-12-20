// Real game icons/art, downloaded once from the official sources and cached in data/icons (works offline afterwards).
// Steam games: Steam's public app info (icon + store header). Minecraft: minecraft.net favicon.
// The UI falls back to the coloured letter badge if a file is missing.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('./util');

const DIR = path.join(U.DATA, 'icons');
const SOURCES = {
  palworld: { steam: 1623730 },
  terraria: { steam: 105600 },
  cs2: { steam: 730 }, gmod: { steam: 4000 }, tf2: { steam: 440 }, rust: { steam: 252490 }, zomboid: { steam: 108600 },
  minecraft: { icon: 'https://www.minecraft.net/favicon.ico' },
};

const find = (game, kind) => {
  if (!fs.existsSync(DIR)) return null;
  const f = fs.readdirSync(DIR).find((x) => x.startsWith(`${game}-${kind}.`));
  return f ? path.join(DIR, f) : null;
};

async function ensure() {
  fs.mkdirSync(DIR, { recursive: true });
  const steamIds = Object.entries(SOURCES).filter(([g, s]) => s.steam && !find(g, 'icon'));
  let steamIcons = {};
  if (steamIds.length) {
    try {
      const q = steamIds.map(([, s], i) => `appids%5B${i}%5D=${s.steam}`).join('&');
      const r = await U.fetchJSON(`https://api.steampowered.com/ICommunityService/GetApps/v1/?${q}`);
      for (const a of r.response.apps || []) steamIcons[a.appid] = a.icon;
    } catch {}
  }
  for (const [game, s] of Object.entries(SOURCES)) {
    try {
      if (!find(game, 'icon')) {
        if (s.steam && steamIcons[s.steam]) await U.download(`https://shared.steamstatic.com/community_assets/images/apps/${s.steam}/${steamIcons[s.steam]}.jpg`, path.join(DIR, `${game}-icon.jpg`));
        else if (s.icon) await U.download(s.icon, path.join(DIR, `${game}-icon${path.extname(new URL(s.icon).pathname) || '.png'}`));
      }
      if (s.steam && !find(game, 'header')) await U.download(`https://cdn.cloudflare.steamstatic.com/steam/apps/${s.steam}/header.jpg`, path.join(DIR, `${game}-header.jpg`));
    } catch {}
  }
}

const MIME = { '.jpg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon' };
// Returns {file, type} for /icons/<game>[-header] or null.
function lookup(name) {
  const m = /^([a-z0-9]+)(?:-(header))?$/.exec(name); if (!m) return null;
  const f = find(m[1], m[2] || 'icon');
  return f ? { file: f, type: MIME[path.extname(f)] || 'application/octet-stream' } : null;
}
const available = () => Object.fromEntries(Object.keys(SOURCES).map((g) => [g, { icon: !!find(g, 'icon'), header: !!find(g, 'header') }]));

module.exports = { ensure, lookup, available };
