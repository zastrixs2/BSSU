// Talks to GitHub with the sign-in Git already has on this PC (Git Credential Manager). The token is never printed or saved.
//   node github.js setup                            -> makes the public repository if needed, fills in hub/update.json and .github/README.md
//   node github.js release <tag> <notes.txt> <files>  -> uploads the files to a hidden draft, then publishes it
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const CFG = path.join(ROOT, 'hub', 'update.json');
const NAME = 'BSSU';
const ABOUT = "Run Palworld, Minecraft, Terraria, CS2, Garry's Mod, TF2, Rust, Project Zomboid, Hytale and Subnautica servers on your own PC. One-click mods, modpacks and game modes.";
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).trim();

let token;
function auth() {
  if (!token) {
    const out = execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
    token = (out.match(/^password=(.+)$/m) || [])[1]; if (!token) throw new Error('Not signed in to GitHub. Run: git credential-manager github login');
  }
  return token.trim();
}
async function gh(method, url, body, type = 'application/json') {
  const raw = Buffer.isBuffer(body);
  const r = await fetch(url.startsWith('http') ? url : 'https://api.github.com' + url, { method, headers: { Authorization: `Bearer ${auth()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'BSSU-release', ...(body ? { 'Content-Type': type } : {}) }, body: body && (raw ? body : JSON.stringify(body)) });
  if (r.status === 404 && method === 'GET') return null;
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`GitHub: ${r.status} ${j.message || ''} ${JSON.stringify(j.errors || '')}`);
  return j;
}
const repoPath = () => { const m = JSON.parse(fs.readFileSync(CFG, 'utf8')).url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\//); if (!m) throw new Error('Run "node github.js setup" first.'); return m[1]; };

async function setup() {
  const me = await gh('GET', '/user'); const full = `${me.login}/${NAME}`;
  let repo = await gh('GET', `/repos/${full}`);
  if (!repo) { repo = await gh('POST', '/user/repos', { name: NAME, description: ABOUT, private: false, has_wiki: false, has_projects: false }); console.log(`Created ${repo.html_url}`); }
  else if (repo.size > 0 && !JSON.parse(fs.readFileSync(CFG, 'utf8')).url) throw new Error(`${repo.html_url} already exists and isn't empty.`);
  if (repo.description !== ABOUT) await gh('PATCH', `/repos/${full}`, { description: ABOUT });
  await gh('PUT', `/repos/${full}/topics`, { names: ['game-server', 'server-manager', 'palworld', 'palworld-server', 'minecraft-server', 'terraria-server', 'cs2-server', 'garrysmod', 'tf2', 'rust-server', 'project-zomboid', 'hytale', 'subnautica', 'modpacks', 'windows'] });
  const cfg = JSON.parse(fs.readFileSync(CFG, 'utf8')); cfg.url = `https://github.com/${full}/releases/latest/download/`; fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2) + '\n');
  const page = path.join(ROOT, '.github', 'README.md'); fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replaceAll('{{REPO}}', full));
  if (!fs.existsSync(path.join(ROOT, '.git'))) git('init', '-q', '-b', 'main');
  // GitHub's private address, so no real email ends up in the public history.
  git('config', 'user.name', me.login); git('config', 'user.email', `${me.id}+${me.login}@users.noreply.github.com`);
  if (!git('remote').split(/\s+/).includes('origin')) git('remote', 'add', 'origin', `https://github.com/${full}.git`);
  console.log(`Ready: ${repo.html_url}`);
}
async function release(tag, notes, files) {
  const full = repoPath();
  const rel = await gh('POST', `/repos/${full}/releases`, { tag_name: tag, target_commitish: git('rev-parse', 'HEAD'), name: `BSSU ${tag}`, body: fs.readFileSync(notes, 'utf8'), draft: true });
  try {
    for (const f of files) await gh('POST', `https://uploads.github.com/repos/${full}/releases/${rel.id}/assets?name=${encodeURIComponent(path.basename(f))}`, fs.readFileSync(f), 'application/octet-stream');
    const done = await gh('PATCH', `/repos/${full}/releases/${rel.id}`, { draft: false, make_latest: 'true' }); console.log(`Published ${done.html_url}`);
  } catch (e) { await gh('DELETE', `/repos/${full}/releases/${rel.id}`).catch(() => {}); throw e; }
}
const [cmd, ...a] = process.argv.slice(2);
(cmd === 'setup' ? setup() : cmd === 'release' ? release(a[0], a[1], a.slice(2)) : Promise.reject(new Error('setup or release?'))).catch((e) => { console.error(e.message); process.exit(1); });
