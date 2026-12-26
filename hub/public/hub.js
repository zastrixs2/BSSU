// Brody's Server Setter Upper (BSSU) UI. Plain JS, hash routing:  #/  ->  #/g/<game>  ->  #/s/<server>/<tab>
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const S = { games: [], instances: [], status: {}, hub: {}, route: {}, logs: {} };
const gameInfo = (id) => S.games.find((g) => g.id === id) || { id, name: id, defaults: {} };
// Real game icon when it's been downloaded (and the theme doesn't ask for letters); coloured letter badge otherwise.
const gicon = (g, big) => {
  const real = S.hub && S.hub.icons && S.hub.icons[g] && S.hub.icons[g].icon && !(S.hub.theme && S.hub.theme.icons === 'letters');
  const letter = esc(gameInfo(g).letter || '?'); const c = `background:var(--${g})`;
  return real ? `<span class="gicon img ${g}${big ? ' big' : ''}"><img src="/icons/${g}?v=${((S.hub && S.hub.icons && S.hub.icons[g]) || {}).v || 0}" alt="" onerror="const p=this.parentNode;p.classList.remove('img');p.style='${c}';p.textContent='${letter}'"></span>`
    : `<span class="gicon${big ? ' big' : ''}" style="${c}">${letter}</span>`;
};

// ---------------------------------------------------------------- themes
const THEME_KEYS = [['--accent', 'Accent'], ['--bg', 'Background'], ['--panel', 'Sidebar & cards'], ['--panel2', 'Inputs & hover'], ['--panel3', 'Raised'], ['--line', 'Borders'],
  ['--text', 'Text'], ['--muted', 'Dim text'], ['--good', 'Good / running'], ['--warn', 'Warning'], ['--bad', 'Error']]; // each game's colour is added in loadAll
const BASE = { '--accent': '#4fb3ff', '--bg': '#0e1115', '--panel': '#161a20', '--panel2': '#1d222a', '--panel3': '#242a33', '--line': '#2a313b', '--text': '#e7eaef', '--muted': '#8b95a3',
  '--good': '#3ecf8e', '--warn': '#f5b649', '--bad': '#ff5d5d' };
const PRESETS = {
  default: { name: 'Default dark', vars: {} },
  midnight: { name: 'Midnight', vars: { '--accent': '#7c9cff', '--bg': '#0b1020', '--panel': '#121a2e', '--panel2': '#18223a', '--panel3': '#1f2b47', '--line': '#26324f', '--text': '#e6ecff', '--muted': '#8a96b8' } },
  oled: { name: 'OLED black', vars: { '--bg': '#000000', '--panel': '#0a0a0a', '--panel2': '#151515', '--panel3': '#1d1d1d', '--line': '#262626', '--text': '#f2f2f2', '--muted': '#8a8a8a' } },
  forest: { name: 'Forest', vars: { '--accent': '#5dd39e', '--bg': '#0c130f', '--panel': '#131d17', '--panel2': '#1a261f', '--panel3': '#213028', '--line': '#2a3a31', '--text': '#e5efe8', '--muted': '#8ca394' } },
  sunset: { name: 'Sunset', vars: { '--accent': '#ff8a5c', '--bg': '#150f14', '--panel': '#1e161d', '--panel2': '#271c26', '--panel3': '#30232f', '--line': '#3a2b38', '--text': '#f3e9ef', '--muted': '#a9909f' } },
  grape: { name: 'Grape', vars: { '--accent': '#b18cff', '--bg': '#110d1a', '--panel': '#181225', '--panel2': '#20182f', '--panel3': '#281f3a', '--line': '#312645', '--text': '#ece6f7', '--muted': '#9b8fb3' } },
  light: { name: 'Light', vars: { '--accent': '#1f6feb', '--bg': '#f3f5f8', '--panel': '#ffffff', '--panel2': '#eceff4', '--panel3': '#e2e7ee', '--line': '#d3d9e1', '--text': '#1a1f27', '--muted': '#5d6878',
    '--good': '#1a9f63', '--warn': '#c98a12', '--bad': '#d93c3c' } },
};
const themeVars = (th) => ({ ...BASE, ...((PRESETS[th && th.preset] || {}).vars || {}), ...((th && th.vars) || {}) });
function lum(hex) { const h = hex.replace('#', ''); const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6); const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
function applyTheme(th, persist) {
  const v = themeVars(th); const root = document.documentElement;
  for (const [k, val] of Object.entries(v)) root.style.setProperty(k, val);
  root.style.setProperty('--r', `${(th && th.radius) ?? 10}px`);
  document.body.style.fontSize = `${(th && th.fontSize) || 14}px`;
  const light = lum(v['--bg']) > 0.5;
  root.style.colorScheme = light ? 'light' : 'dark'; root.classList.toggle('light', light);
  // Desktop app: colour the window's title bar to match (see OnPageMessage in launcher/GameServerHub.cs).
  try { if (window.chrome && chrome.webview) chrome.webview.postMessage(`titlebar:${v['--panel'].slice(0, 7)}:${v['--text'].slice(0, 7)}`); } catch {}
  try { const c = getComputedStyle(document.documentElement); const hex = (n) => c.getPropertyValue(n).trim().slice(0, 7); if (window.chrome && chrome.webview) chrome.webview.postMessage(`splash:${hex('--bg')}:${hex('--text')}:${hex('--accent')}`); } catch {}
  if (persist) try { localStorage.setItem('gsh-theme', JSON.stringify(th || null)); } catch {}
}
try { applyTheme(JSON.parse(localStorage.getItem('gsh-theme') || 'null')); } catch {}

// An open window sits above the rest of the page, so messages go inside it while one is open.
function toast(msg, err) { if (!msg) return; const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err'; const box = $('#toast'); const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body; if (box.parentNode !== host) host.append(box); box.append(d); setTimeout(() => d.remove(), err ? 8000 : 3500); }
async function api(path, body) {
  const r = await fetch(path, body !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const act = (fn, ok) => async (...a) => { try { const r = await fn(...a); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); return r; } catch (e) { toast(e.message, true); } };
const fmtBytes = (b) => (b == null ? '–' : b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b >= 1e3 ? (b / 1e3).toFixed(0) + ' KB' : b + ' B');
const fmtDur = (ms) => { if (!ms) return '–'; const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; };
const fmtNum = (n) => (n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
const fmtDate = (t) => (t ? new Date(t).toLocaleString() : '');
const inst = (id) => S.instances.find((i) => i.id === id);
const stateOf = (id) => (S.status[id] && S.status[id].state) || (inst(id) || {}).state || 'stopped';
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- data + live events
async function loadAll() {
  [S.games, S.instances, S.hub] = await Promise.all([api('/api/games'), api('/api/instances'), api('/api/hub')]);
  S.status = await api('/api/status');
  for (const g of S.games) { const k = `--${g.id}`; if (!BASE[k]) THEME_KEYS.push([k, `${g.name} colour`]); BASE[k] = g.color || '#8b95a3'; }
  applyTheme(S.hub.theme, true);
}
// The app window can stay open for days. If BSSU's page files changed since this page loaded, reload so it never runs old code.
// Waits while a dialog is open or a text box is in use, so nothing typed is lost.
async function checkUiVersion() {
  try {
    const { uiVersion } = await api('/api/ui-version');
    if (!S.uiVersion) { S.uiVersion = uiVersion; return; }
    const a = document.activeElement;
    const busy = $('dialog[open]') || (a && a.matches('input:not([type=checkbox]), textarea, select') && a.id !== 'cmdI') || (a && a.id === 'cmdI' && a.value);
    if (uiVersion !== S.uiVersion && !busy) location.reload();
  } catch {}
}
window.addEventListener('focus', checkUiVersion);
function connect() {
  const es = new EventSource('/api/events');
  es.onopen = () => {
    $('#conn').textContent = 'Connected';
    if (UPD.phase === 'installing') return location.reload(); // BSSU is back after an update
    if (S.route && S.route.view === 'server') syncForm(S.route.id).catch(() => {});
    checkUiVersion(); api('/api/update').then(drawUpdate).catch(() => {});
  };
  es.addEventListener('update', (ev) => drawUpdate(JSON.parse(ev.data)));
  es.onerror = () => { $('#conn').textContent = 'Hub offline — retrying…'; };
  es.addEventListener('state', (ev) => {
    const d = JSON.parse(ev.data);
    S.status[d.inst] = { ...(S.status[d.inst] || {}), state: d.state, ...(d.state === 'starting' ? { needsRestart: false } : {}) };
    const i = inst(d.inst); if (i) i.state = d.state;
    renderTree(); updateLive();
    if (['stopped', 'running'].includes(d.state) && S.route.view === 'server' && S.route.id === d.inst) refreshInstances();
  });
  // Settings were saved somewhere (this page, another window, Options): show the new values here too.
  es.addEventListener('settings', (ev) => { const d = JSON.parse(ev.data); S.status[d.inst] = { ...(S.status[d.inst] || {}), needsRestart: d.needsRestart }; syncForm(d.inst).catch(() => {}); drawSetNote(); });
  es.addEventListener('stats', (ev) => { S.status = JSON.parse(ev.data); renderTree(); updateLive(); checkHandMods(); });
  es.addEventListener('log', (ev) => {
    const e = JSON.parse(ev.data); if (!e.inst) return;
    (S.logs[e.inst] = S.logs[e.inst] || []).push(e);
    if (S.logs[e.inst].length > 3000) S.logs[e.inst].splice(0, 500);
    if (S.route.view === 'server' && S.route.id === e.inst) appendLog(e);
  });
}
async function refreshInstances() { S.instances = await api('/api/instances'); renderTree(); drawNotice(); }
// What the owner still has to do for this server, such as signing in (on Overview and Console).
function drawNotice() { const n = $('#notice'); if (!n || S.route.view !== 'server') return; const t = ['overview', 'console'].includes(S.route.tab) && (inst(S.route.id) || {}).notice; n.innerHTML = t ? `<div class="banner">${linkify(t)}</div>` : ''; }

// ---------------------------------------------------------------- updates
let UPD = {};
const updBusy = () => ['downloading', 'installing'].includes(UPD.phase);
// Shows the prompt by itself once per new version, but never on top of another window or while someone is typing. The sidebar button stays.
function drawUpdate(u) {
  UPD = u; const b = $('#updLink'); $('#verTxt').textContent = /^\d/.test(u.version) ? `BSSU ${u.version}` : 'BSSU (developer copy)';
  b.classList.toggle('primary', !!u.available || updBusy()); b.hidden = !u.canCheck;
  b.onclick = u.available ? openUpdate : checkUpdate;
  b.textContent = u.phase === 'downloading' ? `Downloading ${u.percent}%` : u.phase === 'installing' ? 'Updating…' : u.available ? 'Update available' : 'Check for updates';
  if ($('#dlg').open && $('#updBody')) return fillUpdate();
  const a = document.activeElement; const typing = a && a.matches('input:not([type=checkbox]), textarea, select');
  if (u.available && !updBusy() && S.hub.updatePrompt !== 'never' && S.hub.setupDone && !typing && !$('dialog[open]') && sessionStorage.updLater !== u.available.build) openUpdate();
}
const checkUpdate = act(async () => {
  $('#updLink').textContent = 'Checking…'; let u = UPD;
  try { u = await api('/api/update/check', {}); } finally { drawUpdate(u); }
  if (u.available) openUpdate();
  else toast(u.enabled ? `BSSU is up to date (${u.version}).` : `Newest version on GitHub: ${u.latest}. This is the developer copy, so it doesn't update itself.`);
});
function openUpdate() {
  if (!UPD.available) return;
  $('#dlgBody').innerHTML = '<div class="dlghead"><h2 style="margin:0">BSSU update</h2></div><div class="dlgbody" id="updBody"></div><div class="dlgfoot" id="updFoot"></div>';
  fillUpdate(); if (!$('#dlg').open) $('#dlg').showModal();
}
function fillUpdate() {
  const u = UPD; const dlg = $('#dlg'); if (!u.available) return dlg.close();
  const live = S.instances.filter((i) => ['running', 'starting'].includes(stateOf(i.id)));
  $('#updBody').innerHTML = `<div class="row between"><b>Version ${esc(u.available.version)}</b><span class="muted small">You have ${esc(u.version)} · ${fmtBytes(u.available.size)}</span></div>
    ${u.available.notes ? `<div style="white-space:pre-wrap;margin:12px 0;line-height:1.6">${esc(u.available.notes)}</div>` : ''}
    ${updBusy() ? `<div class="meter" style="margin:14px 0 8px"><i style="width:${u.phase === 'installing' ? 100 : u.percent}%"></i></div><div class="muted">${u.phase === 'installing' ? 'Installing. BSSU closes and opens again by itself.' : `Downloading ${u.percent}%`}</div>`
    : `${live.length ? `<div class="banner">${live.map((i) => esc(i.name)).join(', ')} ${live.length > 1 ? 'are' : 'is'} running. Updating saves and stops ${live.length > 1 ? 'them' : 'it'}, then starts ${live.length > 1 ? 'them' : 'it'} again. Players are disconnected for a few minutes.</div>` : ''}<div class="muted small">Your servers, worlds and settings stay as they are.</div>`}
    ${u.error ? `<div class="banner" style="margin-top:10px">${esc(u.error)}</div>` : ''}`;
  $('#updFoot').innerHTML = updBusy() ? '' : `${S.hub.updatePrompt === 'never' ? '' : '<button class="btn" id="updNever" title="Stop asking about updates">Never</button>'}<button class="btn" id="updNo">Later</button><button class="btn primary" id="updYes">${live.length ? `Stop server${live.length > 1 ? 's' : ''} & update` : 'Update now'}</button>`;
  if (updBusy()) return;
  $('#updNo').onclick = () => { sessionStorage.updLater = u.available.build; dlg.close(); };
  if ($('#updNever')) $('#updNever').onclick = act(async () => { await api('/api/hub', { updatePrompt: 'never' }); S.hub.updatePrompt = 'never'; dlg.close(); }, "BSSU won't ask again. You can still update from the bottom right.");
  $('#updYes').onclick = act(async () => { $('#updYes').disabled = true; drawUpdate(await api('/api/update/install', {})); });
}

// ---------------------------------------------------------------- sidebar
function renderTree() {
  const r = S.route;
  const branch = (g) => {
    const servers = S.instances.filter((i) => i.game === g.id);
    return `<div class="tgame"><a href="#/g/${g.id}" class="${r.view === 'game' && r.id === g.id ? 'active' : ''}">${gicon(g.id)} ${esc(g.name)}</a>
      ${servers.map((s) => `<a class="tsrv ${r.view === 'server' && r.id === s.id ? 'active' : ''}" data-srv="${s.id}" href="#/s/${s.id}/overview"><span class="dot ${stateOf(s.id)}"></span><span class="nm">${esc(s.name)}</span></a>`).join('')}
      <a class="tadd" href="#/g/${g.id}" data-new="${g.id}">+ New server</a></div>`;
  };
  const extra = S.games.filter((g) => g.unofficial);
  $('#tree').innerHTML = S.games.filter((g) => !g.unofficial).map(branch).join('') + (extra.length ? `<div class="tsection">Not official</div>${extra.map(branch).join('')}` : '');
  $$('[data-new]').forEach((a) => a.onclick = (e) => { e.preventDefault(); openWizard(a.dataset.new); });
}

// ---------------------------------------------------------------- routing
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'g') return { view: 'game', id: p[1] };
  if (p[0] === 's') return { view: 'server', id: p[1], tab: p[2] || 'overview' };
  if (p[0] === 'settings') return { view: 'settings' };
  return { view: 'home' };
}
async function render() {
  S.route = parseRoute();
  renderTree();
  const r = S.route;
  if (r.view === 'game') return renderGame(r.id);
  if (r.view === 'server') return renderServer(r.id, r.tab);
  if (r.view === 'settings') return renderHubSettings();
  if (!S.hub.setupDone) return renderWelcome();
  return renderHome();
}
window.addEventListener('hashchange', render);

// ---------------------------------------------------------------- home: pick a game
function renderHome() {
  const gameCard = (g) => {
      const servers = S.instances.filter((i) => i.game === g.id);
      const running = servers.filter((s) => stateOf(s.id) === 'running').length;
      const art = S.hub.icons && S.hub.icons[g.id] && S.hub.icons[g.id].header;
      return `<div class="card gamecard${art ? ' hasart' : ''}" data-go="#/g/${g.id}">${art ? `<div class="gameart" style="background-image:url(/icons/${g.id}-header)"></div>` : ''}${gicon(g.id, true)}
        <div style="flex:1"><h2 style="margin:0 0 4px">${esc(g.name)}</h2><div class="muted small">${esc(g.description)}</div>
        <div class="row" style="margin-top:10px"><span class="tag">${servers.length} server${servers.length === 1 ? '' : 's'}</span>${running ? `<span class="tag on">${running} running</span>` : ''}</div></div></div>`;
  };
  const extra = S.games.filter((g) => g.unofficial);
  main.innerHTML = `
    <h1>Your game servers</h1>
    <p class="muted" style="margin:6px 0 20px">Pick a game to see its servers, or create a new one in a couple of clicks.</p>
    <div class="cards">${S.games.filter((g) => !g.unofficial).map(gameCard).join('')}</div>
    ${extra.length ? `<h2 style="margin:28px 0 4px">Not official</h2><p class="muted small" style="margin:0 0 12px">These servers are made by modders, not by the game's makers.</p><div class="cards">${extra.map(gameCard).join('')}</div>` : ''}
    <h2 style="margin-top:28px">All servers</h2>
    ${S.instances.length ? serverCards(S.instances) : '<div class="card empty">No servers yet. Pick a game above to create one.</div>'}`;
  bindCommon();
}
function serverCards(list) {
  return `<div class="cards">${list.map((s) => {
    const st = S.status[s.id] || {};
    return `<div class="card srvcard" data-srv="${s.id}" data-go="#/s/${s.id}/overview">
      <div class="row between"><div class="row">${gicon(s.game)}<div><b>${esc(s.name)}</b><div class="muted small">${esc(s.flavorName)} ${esc(s.version && s.version !== 'latest' ? s.version : '')} · port ${s.port}</div></div></div>
      <span class="big-status"><span class="dot ${stateOf(s.id)}" data-live-dot="${s.id}"></span><span data-live-state="${s.id}">${cap(stateOf(s.id))}</span></span></div>
      <div class="meter" data-cardmeter="${s.id}" style="margin-top:12px"><i></i></div><div class="health" data-cardhealth="${s.id}"></div>
      <div class="row between" style="margin-top:10px">
        <span class="muted small" data-live-players="${s.id}">${st.players != null ? `${st.players} / ${st.maxPlayers} players` : ''}</span>
        <div class="ctrl">${controlButtons(s, true)}</div>
      </div></div>`;
  }).join('')}</div>`;
}
function controlButtons(s, small) {
  const st = stateOf(s.id); const sm = small ? ' sm' : '';
  if (st === 'installing') return `<span class="tag warn">Installing…</span>`;
  if (!s.installed && st === 'stopped') return `<button class="btn primary${sm}" data-act="install" data-id="${s.id}">Install</button>`;
  return `<button class="btn good${sm}" data-act="start" data-id="${s.id}" ${st !== 'stopped' ? 'disabled' : ''}>Start</button>
    <button class="btn${sm}" data-act="restart" data-id="${s.id}" ${st !== 'running' ? 'disabled' : ''}>Restart</button>
    <button class="btn danger${sm}" data-act="stop" data-id="${s.id}" ${!['running', 'starting'].includes(st) ? 'disabled' : ''}>Stop</button>`;
}
// ---------------------------------------------------------------- share with friends: the address to paste
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  toast('Copied!');
}
const lanIp = () => [...(S.hub.lanIps || [])].sort((a, b) => (/^192\.168\./.test(b) - /^192\.168\./.test(a)) || (/^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(b) - /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)))[0] || '127.0.0.1';
// Every port friends need for a server: most games use one, some also use the next one.
const portsOf = (s) => [s.port, ...(s.extraPorts || []).map((x) => s.port + x.offset)];
const portText = (s) => `${s.protocol} ${portsOf(s).join(' and ')}`;
// Works out the best address for friends: custom (e.g. playit) > No-IP hostname > public IP; plus the home-network one.
async function joinInfo(s) {
  const net = S.hub.network || 'portforward';
  let internet = null, how = '';
  if (s.shareAddress) { internet = s.shareAddress; how = 'custom address'; }
  else if (net === 'portforward') {
    if (S.hub.noipHost) { internet = `${S.hub.noipHost}:${s.port}`; how = 'No-IP hostname'; }
    else { try { S.hub.publicIp = S.hub.publicIp || (await api('/api/public-ip')).ip; internet = `${S.hub.publicIp}:${s.port}`; how = 'your public IP'; } catch { how = 'offline'; } }
  }
  return { internet, how, net, lan: `${lanIp()}:${s.port}` };
}
async function serverPassword(s) {
  try { const list = await api(`/api/i/${s.id}/settings`); const p = (list || []).find((x) => /^(Server|sv_)?password$/i.test(x.key)); return p && p.value ? String(p.value) : ''; } catch { return ''; }
}
async function inviteText(s, j) {
  const g = gameInfo(s.game);
  const addr = j.internet || j.lan; const pw = await serverPassword(s);
  const [host, port] = [addr.slice(0, addr.lastIndexOf(':')), addr.slice(addr.lastIndexOf(':') + 1)];
  return [`Join my ${g.name} server "${s.name}"!`, ['terraria', 'zomboid'].includes(s.game) ? `IP: ${host}\nPort: ${port}` : g.connect ? `${s.game === 'rust' ? 'client.connect' : 'connect'} ${addr}` : `Address: ${addr}`, pw ? `Password: ${pw}` : '', g.howto || ''].filter(Boolean).join('\n');
}
async function drawShare(s, box) {
  if (!box) return;
  const j = await joinInfo(s);
  if (!box.isConnected) return;   // the user moved to another page while the IP was being looked up
  const row = (label, val, note) => `<div class="sharerow"><div class="lbl">${label}${note ? `<span class="muted small"> · ${esc(note)}</span>` : ''}</div>
    <div class="row"><code class="addr">${esc(val)}</code><button class="btn sm primary" data-copy="${esc(val)}">Copy</button></div></div>`;
  let main;
  if (j.internet) main = row('Friends over the internet', j.internet, j.how);
  else if (j.net === 'playit') main = `<div class="sharerow"><div class="lbl">Friends over the internet <span class="muted small">· playit.gg</span></div><div class="muted small">Paste the address playit.gg gave you for this server below, and it will show here ready to copy. (<a href="https://playit.gg/account/tunnels" target="_blank">find it on playit.gg</a>)</div></div>`;
  else if (j.net === 'lan') main = `<div class="sharerow"><div class="muted small">Internet play is off (home network only). <a href="#/settings">Change in Hub settings</a></div></div>`;
  else main = `<div class="sharerow"><div class="muted small">Couldn't look up your public IP (offline?). <a href="#" id="shRetry">Try again</a></div></div>`;
  const fwdWarn = j.net === 'portforward' && !s.shareAddress && !(S.hub.forwardedPorts || []).includes(Number(s.port))
    ? `<div class="muted small" style="margin-top:6px">⚠ Port ${s.port} (${s.protocol}) isn't in your forwarded ports list. Friends outside your home can only join if ${portText(s)} ${portsOf(s).length > 1 ? 'are' : 'is'} forwarded on your router. <a href="#/settings">Network settings</a></div>` : '';
  box.innerHTML = `<div class="row between"><h3 style="margin:0">Share with friends</h3><button class="btn primary" id="shInvite">Copy invite message</button></div>
    ${main}${fwdWarn}
    ${row('Same Wi-Fi / home network', j.lan)}
    <details style="margin-top:8px"><summary class="muted small">Use a different address (playit.gg, a domain…)</summary>
      <div class="row" style="margin-top:8px"><input id="shCustom" placeholder="e.g. something.gl.joinmc.link or myserver.ddns.net:${s.port}" value="${esc(s.shareAddress || '')}" style="flex:1"><button class="btn" id="shSave">Save</button></div></details>`;
  $$('[data-copy]', box).forEach((b) => b.onclick = () => copyText(b.dataset.copy));
  $('#shInvite', box).onclick = act(async () => copyText(await inviteText(s, j)));
  $('#shSave', box).onclick = act(async () => { await api(`/api/i/${s.id}/options`, { shareAddress: $('#shCustom', box).value.trim() }); await refreshInstances(); s.shareAddress = $('#shCustom', box).value.trim(); drawShare(s, box); }, 'Saved');
  const rt = $('#shRetry', box); if (rt) rt.onclick = (e) => { e.preventDefault(); S.hub.publicIp = null; drawShare(s, box); };
}

// ---------------------------------------------------------------- right-click menu
// BSSU's own question window (the browser's would be titled "localhost:8765 says"). The first line of text is the title.
// Answers true, 'alt' (the extra button) or null; with o.input, the typed text or null. Esc and Cancel are null.
function ask(text, o = {}) {
  const old = $('#askDlg'); if (old) old.close();
  const [title, ...rest] = text.split('\n\n'); const d = document.createElement('dialog'); d.id = 'askDlg';
  d.innerHTML = `<form method="dialog"><div class="dlghead"><h2 style="margin:0">${esc(title)}</h2></div>
    ${rest.length || o.input !== undefined ? `<div class="dlgbody">${rest.map((p) => `<p>${esc(p)}</p>`).join('')}${o.input !== undefined ? `<input id="askIn" value="${esc(o.input)}" autocomplete="off" style="width:100%">` : ''}</div>` : ''}
    <div class="dlgfoot"><button type="button" class="btn" id="askNo">Cancel</button>${o.alt ? `<button type="button" class="btn" id="askAlt">${esc(o.alt)}</button>` : ''}<button class="btn ${o.danger ? 'danger' : 'primary'}" id="askYes">${esc(o.yes || 'OK')}</button></div></form>`;
  document.body.append(d);
  return new Promise((done) => {
    let answer = null; const end = (v) => { answer = v; d.close(); };
    d.onclose = () => { d.remove(); done(answer); };
    $('form', d).onsubmit = (e) => { e.preventDefault(); end(o.input !== undefined ? $('#askIn', d).value : true); };
    $('#askNo', d).onclick = () => end(null); if (o.alt) $('#askAlt', d).onclick = () => end('alt');
    d.showModal(); if (o.input !== undefined) $('#askIn', d).select(); else $(o.danger ? '#askNo' : '#askYes', d).focus();
  });
}
// ---- mods the owner has to download by hand (some CurseForge authors block other apps from downloading)
// A window pops up as soon as a server has some. "Later" hides it until the list changes.
const handKey = (id) => `bssu.handmods.${id}`;
let handBusy = false;
async function checkHandMods() {
  if (handBusy || $('dialog[open]')) return;
  for (const s of S.instances) {
    const n = (S.status[s.id] || {}).handMods || 0;
    if (!n) { localStorage.removeItem(handKey(s.id)); continue; }
    handBusy = true;
    try {
      const list = await api(`/api/i/${s.id}/content/blocked`);
      const sig = list.map((b) => b.fileId || b.fileName).sort().join(',');
      if (list.length && localStorage.getItem(handKey(s.id)) !== sig && !$('dialog[open]')) { await handModsDialog(s, list); return; }
    } catch {} finally { handBusy = false; }
  }
}
function handModsDialog(s, list) {
  const d = document.createElement('dialog'); d.id = 'handDlg'; d.className = 'handdlg'; document.body.append(d);
  const draw = (note = '') => {
    d.innerHTML = `<div class="dlghead"><h2 style="margin:0">${list.length} mod${list.length > 1 ? 's' : ''} to download yourself</h2><button class="btn sm" id="hdX" title="Later">✕</button></div>
      <div class="dlgbody">
        <p><b>${esc(s.name)}</b> needs ${list.length > 1 ? 'these mods' : 'this mod'}, but ${list.length > 1 ? 'their authors only allow' : 'its author only allows'} downloads from CurseForge's own website, so BSSU can't get ${list.length > 1 ? 'them' : 'it'} for you.</p>
        <ol class="handsteps"><li>Click <b>Download</b> next to each mod. CurseForge opens and the file downloads after a few seconds.</li><li>Leave the files in your <b>Downloads</b> folder.</li><li>Come back and click <b>Check my Downloads folder</b>. BSSU finds them and puts them in the server.</li></ol>
        <div class="handlist">${list.map((b) => `<div class="handrow"><div><b>${esc(b.name)}</b><div class="muted small">${esc(b.fileName)}</div></div><a class="btn sm" href="${esc(b.download)}" target="_blank">Download</a></div>`).join('')}</div>
        ${note ? `<p class="small" style="color:var(--warn);margin-bottom:0">${esc(note)}</p>` : ''}
        <p class="muted small" style="margin-bottom:0">The server may not start, or players may not be able to join, until these are added. You can also find this list on the server's Mods tab.</p>
      </div>
      <div class="dlgfoot"><button class="btn" id="hdSkip">Skip these</button><span style="flex:1"></span><button class="btn" id="hdLater">Later</button><button class="btn primary" id="hdFind">Check my Downloads folder</button></div>`;
    const later = () => { localStorage.setItem(handKey(s.id), list.map((b) => b.fileId || b.fileName).sort().join(',')); d.close(); };
    $('#hdX', d).onclick = $('#hdLater', d).onclick = later;
    d.oncancel = (e) => { e.preventDefault(); later(); };
    $('#hdFind', d).onclick = async () => {
      const btn = $('#hdFind', d); btn.disabled = true; btn.textContent = 'Looking…';
      try {
        const r = await api(`/api/i/${s.id}/content/blocked`, { action: 'find' }); list = r.left;
        if (!list.length) { d.close(); toast(`All ${r.found.length ? 'the mods are' : 'mods are'} in place. ${stateOf(s.id) === 'running' ? 'Restart the server to use them.' : 'The server is ready to start.'}`); return; }
        draw(r.found.length ? `Added ${r.found.length}. ${list.length} still to go.` : "None of them are in your Downloads folder yet. Wait for the downloads to finish, then try again.");
      } catch (e) { draw(e.message); }
    };
    $('#hdSkip', d).onclick = async () => {
      if (!await ask("Skip these mods?\n\nThe server may not start without them, and players may not be able to join.", { yes: 'Skip them' })) { if (!d.open) d.showModal(); return; }
      await api(`/api/i/${s.id}/content/blocked`, { action: 'dismiss' }).catch(() => {}); d.close();
    };
  };
  draw();
  return new Promise((done) => { d.onclose = () => { d.remove(); if (S.route.view === 'server' && S.route.id === s.id) render(); done(); }; d.showModal(); });
}
// Servers (sidebar, cards, server page header) get a menu with Start/Stop/Restart/Open/Rename/Delete.
// Text boxes, and right-clicks directly on selected text, keep the normal Copy/Paste menu; elsewhere the app menu replaces the browser one.
async function deleteServer(s) {
  const pick = await ask(`Delete ${s.name}?\n\nIt will be stopped and removed from BSSU.\n\nYou can keep its files (worlds, mods, settings) on this PC, or delete them too. Deleted files can't be brought back.`, { yes: 'Delete everything', alt: 'Remove, keep files', danger: true });
  if (!pick) return false; const files = pick === true;
  if (['running', 'starting'].includes(stateOf(s.id))) { toast('Stopping the server first…'); await api(`/api/i/${s.id}/stop`, {}); }
  await api(`/api/i/${s.id}/delete`, { deleteFiles: files });
  await refreshInstances();
  if (S.route.view === 'server' && S.route.id === s.id) location.hash = `#/g/${s.game}`; else render();
  toast(`Deleted "${s.name}"${files ? ' and its files' : ' (files kept)'}.`);
  return true;
}
function showMenu(x, y, items) {
  closeMenu();
  const m = document.createElement('div'); m.className = 'ctxmenu'; m.id = 'ctxmenu';
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled' : ''}>${esc(it.label)}</button>`).join('');
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.min(x, innerWidth - r.width - 6)}px`; m.style.top = `${Math.min(y, innerHeight - r.height - 6)}px`;
  $$('button', m).forEach((b) => b.onclick = () => { closeMenu(); act(items[b.dataset.i].run)(); });
}
// True only when the click landed on the selected text itself (a selection left somewhere else on the page must not disable the app menu).
function onSelection(x, y) {
  const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  return [...sel.getRangeAt(0).getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
}
function closeMenu() { const m = $('#ctxmenu'); if (m) m.remove(); }
document.addEventListener('click', closeMenu);
document.addEventListener('scroll', (e) => { if (!e.target.closest || !e.target.closest('#console, #mini')) closeMenu(); }, true);   // new console lines scroll by themselves
window.addEventListener('blur', closeMenu);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest('input, textarea, [contenteditable]') || onSelection(e.clientX, e.clientY)) return;   // keep Copy/Paste
  e.preventDefault();
  if (e.target.closest('#ctxmenu')) return;
  if ($('dialog[open]')) return closeMenu();   // the app menu would open behind the dialog
  const el = e.target.closest('[data-srv]');
  const s = el && S.instances.find((i) => i.id === el.dataset.srv);
  if (s) {
    const st = stateOf(s.id); const on = ['running', 'starting'].includes(st); const busy = ['installing', 'stopping'].includes(st);
    return showMenu(e.clientX, e.clientY, [
      { label: `Open ${s.name}`, run: () => { location.hash = `#/s/${s.id}/overview`; } },
      { label: 'Console', run: () => { location.hash = `#/s/${s.id}/console`; } },
      { label: 'Copy join address', run: async () => { const j = await joinInfo(s); copyText(j.internet || j.lan); } },
      { label: 'Copy invite message', run: async () => copyText(await inviteText(s, await joinInfo(s))) },
      '-',
      { label: 'Start', disabled: on || busy, run: () => api(`/api/i/${s.id}/start`, {}) },
      { label: 'Stop', disabled: !on, run: async () => { if (await confirmPower(s, 'stop')) await api(`/api/i/${s.id}/stop`, {}); } },
      { label: 'Restart', disabled: !on, run: async () => { if (await confirmPower(s, 'restart')) await api(`/api/i/${s.id}/restart`, {}); } },
      '-',
      { label: s.autoStart ? '✓ Start when PC starts' : 'Start when PC starts', run: async () => { await api(`/api/i/${s.id}/options`, { autoStart: !s.autoStart }); await refreshInstances(); render(); } },
      { label: 'Rename…', run: async () => { const n = await ask('New name for this server', { input: s.name, yes: 'Rename' }); if (n && n.trim() && n.trim() !== s.name) { await api(`/api/i/${s.id}/options`, { name: n.trim() }); await refreshInstances(); render(); } } },
      { label: 'Browse files', run: () => { location.hash = `#/s/${s.id}/files`; } },
      '-',
      { label: 'Delete server…', danger: true, disabled: busy, run: () => deleteServer(s) },
    ]);
  }
  showMenu(e.clientX, e.clientY, [
    { label: 'Back', run: () => history.back() },
    { label: 'Refresh', run: () => location.reload() },
    '-',
    { label: 'Games', run: () => { location.hash = '#/'; } },
    { label: 'Hub settings', run: () => { location.hash = '#/settings'; } },
  ]);
});

function confirmPower(s, a) {
  const n = (S.status[s.id] || {}).players;
  return ask(`${a === 'stop' ? 'Stop' : 'Restart'} ${s.name}?\n\nThe world is saved first. ${n ? `${n} player${n > 1 ? 's' : ''} will be disconnected.` : 'Anyone playing will be disconnected.'}`, { yes: a === 'stop' ? 'Stop' : 'Restart', danger: a === 'stop' });
}
function bindCommon() {
  $$('[data-go]').forEach((el) => el.onclick = (e) => { if (e.target.closest('button,input,a,select')) return; location.hash = el.dataset.go; });
  $$('[data-act]').forEach((b) => b.onclick = act(async () => {
    const { act: a, id } = b.dataset; if (['stop', 'restart'].includes(a) && !await confirmPower(inst(id), a)) return;
    b.disabled = true;
    if (a === 'install') location.hash = `#/s/${id}/console`;
    await api(`/api/i/${id}/${a}`, {});
  }));
}
// Health levels for meters: under 70% is healthy, under 90% is high, above is critical.
const level = (ratio) => (ratio < 0.7 ? 'ok' : ratio < 0.9 ? 'warn' : 'bad');
const LEVEL_TEXT = { ok: 'Healthy', warn: 'High', bad: 'Critical' };
function setMeter(el, ratio) {
  if (!el) return;
  const lv = ratio == null ? 'ok' : level(ratio);
  el.className = 'meter' + (lv === 'ok' ? '' : ' ' + lv);
  el.firstElementChild.style.width = ratio == null ? '0' : Math.min(100, ratio * 100).toFixed(1) + '%';
  return lv;
}
function memHealth(st, game) {
  if (!st.mem || !st.memBudget) return { ratio: null, text: '' };
  const ratio = st.mem / st.memBudget; const lv = level(ratio);
  return { ratio, text: `<b class="${lv}">${LEVEL_TEXT[lv]}</b> · ${fmtBytes(st.mem)} of ~${fmtBytes(st.memBudget)} healthy budget${lv === 'bad' ? ' — consider a restart' + (gameInfo(game).defaults.memoryMB ? ' or giving it more RAM in Options' : '') : ''}` };
}
function renderSys() {
  const sy = S.status._system; if (!sy) return;
  const used = sy.totalMem - sy.freeMem; const r = used / sy.totalMem;
  $('#sys').innerHTML = `This PC · RAM ${fmtBytes(used)} / ${fmtBytes(sy.totalMem)}<div class="meter"><i></i></div>CPU ${sy.cpu != null ? sy.cpu.toFixed(0) + '%' : '–'} (${sy.cores} threads)<div class="meter"><i></i></div>`;
  const ms = $$('#sys .meter'); setMeter(ms[0], r); setMeter(ms[1], sy.cpu != null ? sy.cpu / 100 : null);
}
function updateLive() {
  renderSys(); drawSetNote();
  for (const s of S.instances) {
    const st = S.status[s.id] || {};
    const mh = memHealth(st, s.game);
    $$(`[data-cardmeter="${s.id}"]`).forEach((el) => { setMeter(el, mh.ratio); el.style.display = st.mem ? '' : 'none'; });
    $$(`[data-cardhealth="${s.id}"]`).forEach((el) => el.innerHTML = st.mem ? `RAM ${mh.text}` : '');
    $$(`[data-live-state="${s.id}"]`).forEach((el) => el.textContent = cap(stateOf(s.id)));
    $$(`[data-live-dot="${s.id}"]`).forEach((el) => el.className = 'dot ' + stateOf(s.id));
    $$(`[data-live-players="${s.id}"]`).forEach((el) => el.textContent = st.players != null ? `${st.players} / ${st.maxPlayers} players` : '');
  }
  $$('.ctrl[data-ctrl]').forEach((el) => { const s = inst(el.dataset.ctrl); if (s) { const html = controlButtons(s); if (el.dataset.last !== html) { el.innerHTML = html; el.dataset.last = html; bindCommon(); } } });
  if (S.route.view === 'server') {
    const st = S.status[S.route.id] || {};
    const set = (k, v) => $$(`[data-stat="${k}"]`).forEach((el) => el.textContent = v);
    set('state', cap(stateOf(S.route.id))); set('players', st.players != null ? `${st.players} / ${st.maxPlayers}` : '–');
    set('uptime', fmtDur(st.uptime)); set('mem', st.mem ? fmtBytes(st.mem) : '–'); set('cpu', st.cpu != null ? st.cpu.toFixed(1) + '%' : '–');
    set('playersNow', st.players ?? '–'); addSample(S.route.id); drawCharts();
    set('fps', st.fps ?? '–'); set('version', st.version || '–'); set('day', st.day ?? '–');
    const mh = memHealth(st, (inst(S.route.id) || {}).game);
    $$('[data-health="mem"]').forEach((el) => el.innerHTML = st.mem ? mh.text.replace(' healthy budget', '') : '');
    const cr = st.cpu != null ? st.cpu / 100 : null; const clv = level(cr || 0);
    $$('[data-health="cpu"]').forEach((el) => el.innerHTML = cr != null ? `<b class="${clv}">${LEVEL_TEXT[clv]}</b> · share of all CPU threads` : '');
    const sy = S.status._system;
    if (sy) {
      const r = (sy.totalMem - sy.freeMem) / sy.totalMem; const lv = level(r);
      set('sysfree', fmtBytes(sy.freeMem));
      $$('[data-health="sys"]').forEach((el) => el.innerHTML = `<b class="${lv}">${LEVEL_TEXT[lv]}</b> · ${Math.round(r * 100)}% in use`);
    }
  }
}

// ---------------------------------------------------------------- game page: pick a server
function renderGame(gid) {
  const g = S.games.find((x) => x.id === gid); if (!g) return renderHome();
  const servers = S.instances.filter((i) => i.game === gid);
  main.innerHTML = `
    <div class="crumbs"><a href="#/">Games</a> › ${esc(g.name)}</div>
    <div class="row between"><div class="row">${gicon(gid, true)}<div><h1>${esc(g.name)} servers</h1><div class="muted small">${esc(g.description)}</div></div></div>
      <div class="row">${g.modpacks ? '<button class="btn" id="packBtn">Import modpack</button>' : ''}<button class="btn primary" id="newSrv">+ New ${esc(g.name)} server</button></div></div>
    <div style="margin-top:20px">${servers.length ? serverCards(servers) : `<div class="card empty"><h2>No ${esc(g.name)} servers yet</h2><p>Click <b>New ${esc(g.name)} server</b> — pick a type and version and the hub downloads and sets everything up.</p></div>`}</div>`;
  $('#newSrv').onclick = () => openWizard(gid);
  if (g.modpacks) $('#packBtn').onclick = () => openPackDialog(gid, null);
  bindCommon();
}

// ---------------------------------------------------------------- browsing mods, plugins and modpacks: search box, sort menu, filters and pages
const NEED_KEY = '<div class="banner">CurseForge needs your own free API key. Get one at <a href="https://console.curseforge.com/" target="_blank">console.curseforge.com</a>, then paste it in <a href="#/settings" data-shut>Hub settings</a>.</div>';
// src is a source from the hub ({ id, name, description, sorts, filters, needsKey, linkOnly }). o: url (search address without the search itself),
// what ('modpacks'), button(item) -> html, pick(item, button), keep (an object that remembers the search), height (scrolls inside this many pixels).
function browse(box, src, o) {
  if (src.needsKey) { box.innerHTML = NEED_KEY; $('[data-shut]', box).onclick = () => $('#dlg').close(); return; }
  if (src.linkOnly) { box.innerHTML = `<div class="card muted">${esc(src.description)} Both are under <b>Add from file / link</b>.</div>`; return; }
  const st = o.keep || {}; st.q = st.q || ''; st.page = st.page || 1; st.sort = st.sort || ''; st.f = st.f || {}; let run = 0;
  const opt = (list, cur) => list.map((x) => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  box.innerHTML = `${src.description && !o.plain ? `<div class="muted small" style="margin-bottom:8px">${esc(src.description)}</div>` : ''}
    <form class="row bfind"><input placeholder="Search ${esc(src.name)}${src.id === 'workshop' ? ' or paste a Workshop link' : ''}…" value="${esc(st.q)}"><button class="btn">Search</button>
      ${(src.filters || []).filter((f) => f.options.length).map((f) => `<label class="pick"><span>${esc(f.name)}</span><select data-bf="${esc(f.id)}"><option value="">${esc(f.none || 'Any')}</option>${opt(f.options, st.f[f.id])}</select></label>`).join('')}
      ${(src.sorts || []).length ? `<label class="pick"><span>Sort by</span><select data-bs>${opt(src.sorts, st.sort)}</select></label>` : ''}</form>
    <div class="bres" ${o.height ? `style="max-height:${o.height}px;overflow:auto"` : ''}><div class="itemgrid"></div></div><div class="row pager"></div>`;
  const out = $('.itemgrid', box), pager = $('.pager', box), input = $('.bfind input', box);
  const go = async (page) => {
    const me = ++run; st.q = input.value.trim(); st.page = page || 1;
    $$('[data-bf]', box).forEach((x) => { const f = src.filters.find((y) => y.id === x.dataset.bf); st.f[f.id] = x.value; x.disabled = !!(f.notWithSearch && st.q); x.title = x.disabled ? `${src.name} can't use this together with a search.` : ''; });
    const p = new URLSearchParams({ source: src.id, q: st.q, page: st.page }); const sort = $('[data-bs]', box); if (sort) { st.sort = sort.value; p.set('sort', st.sort); }
    $$('[data-bf]', box).forEach((x) => { if (x.value && !x.disabled) p.set('f.' + x.dataset.bf, x.value); });
    out.innerHTML = '<div class="muted">Searching…</div>'; pager.innerHTML = '';
    let r; try { r = await api(`${o.url}${o.url.includes('?') ? '&' : '?'}${p}`); } catch (e) { if (me === run && box.isConnected) out.innerHTML = `<div class="banner">${esc(e.message)}</div>`; return; }
    if (me !== run || !box.isConnected) return;
    out.innerHTML = r.items.map((x, i) => `<div class="card item">${x.icon ? `<img src="${esc(x.icon)}" alt="" loading="lazy">` : `<div class="ph">${esc((x.name || x.title||'?').trim()[0].toUpperCase())}</div>`}
      <div class="body"><div class="row between"><b>${esc(x.name)}</b>${x.author ? `<span class="muted small">by ${esc(x.author)}</span>` : ''}</div><div class="desc">${esc(x.description || '')}</div>
        <div class="row small">${x.downloads != null ? `<span class="tag">${fmtNum(x.downloads)} ${src.id === 'workshop' ? 'subscribers' : 'downloads'}</span>` : ''}${x.stars != null ? `<span class="tag">${fmtNum(x.stars)} stars</span>` : ''}${x.note ? `<span class="tag">${esc(o.note ? o.note(x.note) : x.note)}</span>` : ''}
          <span style="flex:1"></span>${x.url ? `<a href="${esc(x.url)}" target="_blank" class="muted small">page</a>` : ''}<button type="button" class="btn sm" data-bi="${i}"></button></div></div></div>`).join('') || `<div class="muted">No ${esc(o.what || 'results')} found. Try another search${(src.filters || []).length ? ' or other filters' : ''}.</div>`;
    $$('[data-bi]', out).forEach((b) => { const it = r.items[b.dataset.bi]; const l = o.label(it); b.textContent = l.text; b.classList.toggle('primary', !l.dim); b.onclick = () => o.pick(it, b); });
    $('.bres', box).scrollTop = 0;
    const last = Math.max(1, r.pages || 1); if (last < 2 && st.page < 2) { pager.innerHTML = r.total != null && r.items.length ? `<span class="muted small">${r.total.toLocaleString()} found</span>` : ''; return; }
    const near = [...new Set([1, st.page - 1, st.page, st.page + 1, last])].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
    pager.innerHTML = `<button class="btn sm" data-pg="${st.page - 1}" ${st.page < 2 ? 'disabled' : ''}>‹ Back</button>${near.map((n, i) => `${i && n - near[i - 1] > 1 ? '<span class="muted">…</span>' : ''}<button class="btn sm ${n === st.page ? 'active' : ''}" data-pg="${n}">${n.toLocaleString()}</button>`).join('')}<button class="btn sm" data-pg="${st.page + 1}" ${st.page >= last ? 'disabled' : ''}>Next ›</button>
      ${r.total != null ? `<span class="muted small">${r.total.toLocaleString()} found</span>` : ''}`;
    $$('[data-pg]', pager).forEach((b) => b.onclick = () => { go(Number(b.dataset.pg)); if (!o.height) box.scrollIntoView({ block: 'start' }); });
  };
  $('.bfind', box).onsubmit = (e) => { e.preventDefault(); go(1); };
  $$('select', box).forEach((x) => x.onchange = () => go(1));
  go(st.page);
}

// ---------------------------------------------------------------- modpack import (new server or into an existing one)
async function openPackDialog(gid, target) {
  const g = S.games.find((x) => x.id === gid);
  const P = await api(`/api/modpacks/${gid}`);
  const dlg = $('#dlg');
  const servers = S.instances.filter((i) => i.game === gid);
  const P_ = { target: target ? target.id : (P.createsServer || !servers.length ? 'new' : servers[0].id), source: null };
  $('#dlgBody').innerHTML = `
    <div class="dlghead"><div class="row">${gicon(gid)}<h2 style="margin:0">Import ${esc(g.name)} modpack</h2></div><button class="btn sm" id="pX">✕</button></div>
    <div class="dlgbody">
      <p class="muted small" style="margin-top:0">${esc(P.formats)}</p>
      ${target ? `<div class="banner info">Installing into <b>${esc(target.name)}</b>.</div>` : `
      <div class="form"><label>Put the modpack into<select id="pTarget"><option value="new">A new server</option>${servers.map((s) => `<option value="${s.id}" ${P_.target === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.flavorName)})</option>`).join('')}</select></label>
        <label id="pNameL">New server name (blank = modpack name)<input type="text" id="pName"></label>
        ${gid === 'minecraft' ? `<label id="pMemL">Memory (RAM)<select id="pMem">${[4096, 6144, 8192, 12288, 16384].map((m) => `<option value="${m}" ${m === 6144 ? 'selected' : ''}>${m / 1024} GB</option>`).join('')}</select></label>` : ''}
        <label class="inline" id="pBootL">Start when my PC boots<input type="checkbox" class="toggle" id="pBoot"></label>
        <label class="inline" id="pStartL">Start when ready<input type="checkbox" class="toggle" id="pStart" checked></label></div>
      ${gid === 'minecraft' ? `<label class="row" id="pEulaL" style="margin-top:12px;gap:8px"><input type="checkbox" id="pEula"> <span>I agree to the <a href="https://aka.ms/MinecraftEULA" target="_blank">Minecraft EULA</a></span></label>` : ''}`}
      <h3 style="margin-top:18px">From a file</h3>
      <div class="drop" id="pDrop">Drop a modpack here (${esc(P.accept)}) or <input type="file" id="pFile" accept="${esc(P.accept)}"></div>
      ${P.sources.map((s) => `<h3 style="margin-top:18px">${esc(s.name)}</h3>${s.kind === 'search'
        ? `<div data-psearch="${s.id}"></div>`
        : `<form class="row" data-ptext="${s.id}"><input placeholder="${esc(s.placeholder || '')}" style="flex:1"><button class="btn primary">Import</button></form>`}`).join('')}
    </div>`;
  dlg.showModal();
  $('#pX').onclick = () => dlg.close();
  const syncNew = () => { const isNew = !target && $('#pTarget').value === 'new'; ['#pNameL', '#pMemL', '#pBootL', '#pStartL', '#pEulaL'].forEach((s) => { if ($(s)) $(s).style.display = isNew ? '' : 'none'; }); };
  if (!target) { $('#pTarget').onchange = syncNew; syncNew(); }
  const opts = () => {
    const t = target ? target.id : $('#pTarget').value;
    return t !== 'new' ? { target: t } : { target: 'new', name: $('#pName').value.trim(), autoStart: $('#pBoot').checked, startAfterInstall: $('#pStart').checked,
      memoryMB: $('#pMem') ? Number($('#pMem').value) : undefined, eulaAccepted: $('#pEula') ? $('#pEula').checked : undefined };
  };
  const done = async (r) => { dlg.close(); await refreshInstances(); location.hash = `#/s/${r.inst.id}/console`; toast(`Importing "${r.info.name}" (${r.info.count} items) — watch the console.`); };
  const upload = act(async (f) => {
    const o = opts(); if (o.target === 'new' && gid === 'minecraft' && !o.eulaAccepted) throw new Error('Tick the box to agree to the Minecraft EULA first.');
    toast(`Reading ${f.name}…`);
    const r = await fetch(`/api/modpacks/${gid}/upload`, { method: 'POST', headers: { 'X-Filename': encodeURIComponent(f.name), 'X-Options': encodeURIComponent(JSON.stringify(o)) }, body: f });
    const j = await r.json(); if (!r.ok) throw new Error(j.error); await done(j);
  });
  const drop = $('#pDrop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('hover'); }; drop.ondragleave = () => drop.classList.remove('hover');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('hover'); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); };
  $('#pFile').onchange = (e) => e.target.files[0] && upload(e.target.files[0]);
  const importRef = act(async (source, ref, btn) => {
    const o = opts(); if (o.target === 'new' && gid === 'minecraft' && !o.eulaAccepted) throw new Error('Tick the box to agree to the Minecraft EULA first.');
    if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }
    try { await done(await api(`/api/modpacks/${gid}/import`, { ...o, source, ref })); } catch (e) { if (btn) { btn.disabled = false; btn.textContent = 'Use this pack'; } throw e; }
  });
  $$('[data-ptext]').forEach((f) => f.onsubmit = (e) => { e.preventDefault(); importRef(f.dataset.ptext, $('input', f).value.trim(), $('button', f)); });
  $$('[data-psearch]').forEach((box) => {
    const src = P.sources.find((x) => x.id === box.dataset.psearch);
    browse(box, src, { url: `/api/modpacks/${gid}/search`, what: 'modpacks', height: 380, note: (n) => (gid === 'minecraft' ? `MC ${n}` : n), label: () => ({ text: 'Use this pack' }), pick: (r, b) => importRef(src.id, r.id, b) });
  });
}

// ---- where the game itself is installed, for servers that run from the user's own copy. save() sends it only if it changed.
const folderField = (g) => (g.gameFolder ? `<div class="row" style="gap:8px;flex-wrap:nowrap"><input type="text" id="gfPath" autocomplete="off" spellcheck="false" style="flex:1;min-width:0" aria-label="${esc(g.gameFolder.label)}"><button type="button" class="btn" id="gfPick">Browse…</button></div>
  <span class="small muted" id="gfNote">${esc(g.gameFolder.help)}</span>` : '');
function wireFolder(g) {
  const inp = $('#gfPath'); if (!inp) return { save: async () => {} }; let was = '';
  const show = (st) => { was = inp.value = st.chosen; inp.placeholder = st.found ? `Found: ${st.found}` : 'Not found. Choose the folder.'; };
  api(`/api/games/${g.id}/folder`).then((st) => { if (inp.isConnected) show(st); }).catch((e) => toast(e.message, true));
  $('#gfPick').onclick = act(async () => {
    const b = $('#gfPick'); b.disabled = true;
    try { const r = await api('/api/pick-folder', { text: `Choose your ${g.gameFolder.label}`, from: inp.value || '' }); if (r.folder) inp.value = r.folder; } finally { b.disabled = false; }
  });
  return { save: async () => { if (inp.value.trim() !== was) show(await api(`/api/games/${g.id}/folder`, { folder: inp.value.trim() })); } };
}

// ---------------------------------------------------------------- create wizard
async function openWizard(gid) {
  const g = S.games.find((x) => x.id === gid);
  const W = { flavor: g.flavors[0].id, versions: [], version: null, pack: null, packSrc: 'modrinth', keep: {}, sources: null };
  const canPack = gid === 'minecraft'; const isPack = () => W.flavor === 'modpack'; const flav = () => g.flavors.find((f) => f.id === W.flavor) || {};
  const dlg = $('#dlg');
  const body = () => `
    <div class="dlghead"><div class="row">${gicon(gid)}<h2 style="margin:0">New ${esc(g.name)} server</h2></div><button class="btn sm" id="wClose">✕</button></div>
    <div class="dlgbody">
      ${g.flavors.length > 1 ? `<h3>1. Server type</h3><div class="choice">${g.flavors.map((f) => `<div class="opt ${f.id === W.flavor ? 'sel' : ''}${f.missing ? ' off' : ''}" ${f.missing ? `title="${esc(f.missing)}"` : `data-flavor="${f.id}"`}><b>${esc(f.name)}</b><span>${esc(f.missing || f.description)}</span></div>`).join('')}${canPack ? `<div class="opt ${isPack() ? 'sel' : ''}" data-flavor="modpack"><b>Modpack</b><span>Pick a pack from Modrinth or CurseForge. Sets up the right loader, version and mods.</span></div>` : ''}</div>` : ''}
      ${isPack() ? '<div id="wPack" style="margin-top:18px"></div>' : ''}
      <h3 style="margin-top:18px">${g.flavors.length > 1 ? '2. ' : ''}Details</h3>
      <div class="form">
        <label>Name<input type="text" id="wName" value="${esc(g.name + ' Server')}"></label>
        ${isPack() ? '' : '<label id="wVerL">Version<select id="wVer"><option>Loading…</option></select></label>'}
        ${isPack() ? '' : (g.createFields || []).map((f) => `<label>${esc(f.label)}${f.type === 'select'
          ? `<select data-cf="${f.key}">${f.options.map((o, i) => ((f.optionFlavor && f.optionFlavor[i] && f.optionFlavor[i] !== W.flavor) ? '' : `<option value="${esc(o)}">${esc(f.optionLabels ? f.optionLabels[i] : o)}</option>`)).join('')}</select>` : `<input type="text" data-cf="${f.key}" autocomplete="off">`}
          <span class="small" data-cfh="${f.key}">${linkify(f.help || '')}</span></label>`).join('')}
        ${g.gameFolder ? `<div class="gf">${esc(g.gameFolder.label)}${folderField(g)}</div>` : ''}
        <label>Port (${g.protocol}) <span class="muted small">— editable; standard is ${g.standardPort || g.defaultPort}${g.extraPorts ? '. The next port is used too' : ''}</span><input type="number" id="wPort" min="1" max="65535" value="${nextFreePort(g)}"></label>
        <label>Max players (up to ${g.maxPlayersLimit})<input type="number" id="wMax" min="1" max="${g.maxPlayersLimit}" value="${g.defaults.maxPlayers}"></label>
        ${g.defaults.memoryMB ? `<label>Memory (RAM)<select id="wMem">${[2048, 3072, 4096, 6144, 8192, 12288, 16384].map((m) => `<option value="${m}" ${m === (isPack() ? 6144 : g.defaults.memoryMB) ? 'selected' : ''}>${m / 1024} GB</option>`).join('')}</select></label>` : ''}
        <label class="inline">Start when my PC boots<input type="checkbox" class="toggle" id="wBoot"></label>
        <label class="inline">Start right after installing<input type="checkbox" class="toggle" id="wStart" checked></label>
      </div>
      <div class="small muted" id="wVerNote" style="margin-top:10px"></div>
      ${gid === 'minecraft' ? `<label class="row" style="margin-top:14px;gap:8px"><input type="checkbox" id="wEula"> <span>I agree to the <a href="https://aka.ms/MinecraftEULA" target="_blank">Minecraft EULA</a> (required to run a Minecraft server)</span></label>` : ''}
      ${g.signIn ? `<div class="banner info" style="margin:14px 0 0">${esc(g.signIn)}</div>` : ''}
      ${flav().noDownload ? `<p class="muted small" style="margin-top:14px">Nothing to download. BSSU runs the server from <code>${esc(flav().folder)}</code> and only adds its own settings file there. Deleting this server never touches your game.</p>` : ''}<p class="muted small" style="margin-top:14px"${flav().noDownload ? ' hidden' : ''}>BSSU downloads the server${g.sizeNote ? ` (${esc(g.sizeNote)})` : ''}${gid === 'minecraft' ? ', the right Java version' : ''} and sets it up in <code>${esc(S.hub.root || "")}\\servers</code>. You can watch progress in the server's Console.</p>
    </div>
    <div class="dlgfoot"><button class="btn" id="wCancel">Cancel</button><button class="btn primary" id="wCreate">Create server</button></div>`;
  const loadVersions = async () => {
    const sel = $('#wVer'); sel.innerHTML = '<option>Loading…</option>'; sel.disabled = true;
    try {
      const r = await api(`/api/games/${gid}/versions?flavor=${W.flavor}`);
      W.versions = r.versions; $('#wVerL').hidden = r.versions.length === 1; if (r.versions.length === 1) { sel.innerHTML = `<option value="${esc(r.versions[0].id)}"></option>`; sel.disabled = false; return; }
      sel.innerHTML = W.versions.map((v, i) => `<option value="${esc(v.id)}">${esc(v.label)}${i === 0 ? ' (latest)' : ''}</option>`).join('');
      $('#wVerNote').innerHTML = r.offline
        ? `<span class="tag warn">Offline</span> Showing the version list saved ${esc(fmtDate(r.savedAt))}. Installing still needs internet.`
        : `<span class="tag on">Online</span> Latest versions, fetched just now.`;
    } catch (e) { sel.innerHTML = `<option>Couldn't load versions</option>`; $('#wVerNote').textContent = e.message; toast(e.message, true); }
    sel.disabled = false;
  };
  // ---- modpack mode: find a pack, then pick one of its versions
  const setName = (n) => { const i = $('#wName'); if (!i.value.trim() || i.value === g.name + ' Server' || i.value === W.autoName) { i.value = n; W.autoName = n; } };
  const drawPack = () => {
    const box = $('#wPack'); if (!box) return;
    if (W.pack) {
      const p = W.pack;
      box.innerHTML = `<h3>Modpack</h3><div class="card item">${p.icon ? `<img src="${esc(p.icon)}" alt="">` : '<div class="ph"></div>'}<div class="body"><div class="row between"><b>${esc(p.name)}</b><button class="btn sm" id="wPackX">Change</button></div><div class="desc">${esc(p.description || '')}</div></div></div>
        <div class="form" style="margin-top:12px"><label>Modpack version<select id="wPackVer" disabled><option value="">Loading…</option></select></label></div><div class="small muted" id="wPackNote" style="margin-top:6px"></div>`;
      $('#wPackX').onclick = () => { W.pack = null; drawPack(); };
      const sel = $('#wPackVer');
      api(`/api/modpacks/${gid}/versions?source=${W.packSrc}&ref=${encodeURIComponent(p.id)}`).then((list) => {
        if (W.pack !== p || !sel.isConnected) return;
        if (!list.length) { sel.innerHTML = '<option value="">No versions this app can run</option>'; return; }
        const pick = list.find((v) => v.type === 'release') || list[0]; const L = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge' };
        sel.innerHTML = list.map((v) => `<option value="${esc(v.id)}" ${v === pick ? 'selected' : ''}>${esc(v.name)}${v.mc ? ` · Minecraft ${esc(v.mc)}` : ''}${L[v.loader] ? ' ' + L[v.loader] : ''}${v.type && v.type !== 'release' ? ` (${esc(v.type)})` : ''}</option>`).join('');
        sel.disabled = false;
        $('#wPackNote').textContent = 'Players need this same version of the modpack to join.';
      }).catch((e) => { if (sel.isConnected) { sel.innerHTML = "<option value=''>Couldn't load versions</option>"; toast(e.message, true); } });
      return;
    }
    if (!W.sources) { box.innerHTML = '<div class="muted">Loading…</div>'; api(`/api/modpacks/${gid}`).then((p) => { W.sources = p.sources.filter((x) => x.kind === 'search'); if (box.isConnected) drawPack(); }).catch((e) => { box.innerHTML = `<div class="banner">${esc(e.message)}</div>`; }); return; }
    box.innerHTML = `<h3>Modpack</h3><div class="subtabs">${W.sources.map((x) => `<button class="btn ${W.packSrc === x.id ? 'active' : ''}" data-wsrc="${x.id}">${esc(x.name)}</button>`).join('')}</div><div id="wPackB"></div>`;
    $$('[data-wsrc]', box).forEach((b) => b.onclick = () => { W.packSrc = b.dataset.wsrc; drawPack(); });
    browse($('#wPackB'), W.sources.find((x) => x.id === W.packSrc) || W.sources[0], { url: `/api/modpacks/${gid}/search`, what: 'modpacks', height: 340, keep: (W.keep[W.packSrc] = W.keep[W.packSrc] || {}), note: (n) => `MC ${n}`, label: () => ({ text: 'Select' }), pick: (r) => { W.pack = r; setName(r.name); drawPack(); } });
  };
  const draw = () => {
    $('#dlgBody').innerHTML = body();
    $$('[data-flavor]').forEach((o) => o.onclick = () => {
      const keep = ['wName', 'wPort', 'wMax'].map((k) => [k, $('#' + k).value]); const cf = $$('[data-cf]').map((x) => [x.dataset.cf, x.value]); const on = ['wBoot', 'wStart', 'wEula'].map((k) => [k, $('#' + k) && $('#' + k).checked]);
      W.flavor = o.dataset.flavor; draw(); keep.forEach(([k, v]) => $('#' + k).value = v); on.forEach(([k, v]) => { if ($('#' + k)) $('#' + k).checked = v; });
      cf.forEach(([k, v]) => { const x = $(`[data-cf="${k}"]`); if (x && (x.tagName !== 'SELECT' || [...x.options].some((o2) => o2.value === v))) x.value = v; }); fieldHelp();
    });
    // The line under a choice says what it is, and picking a game mode fills in how many players it's made for.
    const fieldHelp = () => $$('[data-cf]').forEach((x) => { const f = g.createFields.find((y) => y.key === x.dataset.cf); if (f.optionHelp) $(`[data-cfh="${f.key}"]`).textContent = f.optionHelp[f.options.indexOf(x.value)] || ''; });
    $$('select[data-cf]').forEach((x) => x.onchange = () => { fieldHelp(); const f = g.createFields.find((y) => y.key === x.dataset.cf); const n = f.optionPlayers && f.optionPlayers[f.options.indexOf(x.value)]; if (n) $('#wMax').value = n; }); fieldHelp();
    $('#wClose').onclick = $('#wCancel').onclick = () => dlg.close(); const folder = wireFolder(g);
    $('#wCreate').onclick = act(async () => {
      if (gid === 'minecraft' && !$('#wEula').checked) { const l = $('#wEula').closest('label'); l.scrollIntoView({ block: 'center', behavior: 'smooth' }); l.classList.remove('flash'); void l.offsetWidth; l.classList.add('flash'); throw new Error('Tick the box to agree to the Minecraft EULA first.'); }
      if (isPack() && !(W.pack && $('#wPackVer') && $('#wPackVer').value)) throw new Error('Pick a modpack and version first.');
      const b = { game: gid, flavor: W.flavor, version: isPack() ? undefined : $('#wVer').value, name: $('#wName').value.trim(), port: Number($('#wPort').value), maxPlayers: Number($('#wMax').value),
        autoStart: $('#wBoot').checked, startAfterInstall: $('#wStart').checked, memoryMB: $('#wMem') ? Number($('#wMem').value) : undefined, eulaAccepted: gid === 'minecraft' ? $('#wEula').checked : undefined };
      b.options = Object.fromEntries($$('[data-cf]').map((x) => [x.dataset.cf, x.value.trim()]));
      await folder.save();
      $('#wCreate').disabled = true; $('#wCreate').textContent = 'Creating…';
      let i;
      try {
        if (isPack()) { delete b.flavor; delete b.version; i = (await api(`/api/modpacks/${gid}/import`, { ...b, target: 'new', source: W.packSrc, ref: W.pack.id, packVersion: $('#wPackVer').value })).inst; }
        else i = await api('/api/instances', b);
      } catch (e) { $('#wCreate').disabled = false; $('#wCreate').textContent = 'Create server'; throw e; }
      dlg.close(); await refreshInstances(); location.hash = `#/s/${i.id}/console`;
      toast(`Creating ${i.name} — follow along in the console.`);
    });
    if (isPack()) drawPack(); else loadVersions();
  };
  draw(); dlg.showModal();
}
function nextFreePort(g) {
  const used = new Set(S.instances.filter((i) => i.protocol === g.protocol || i.game === g.id).flatMap((i) => Array.from({ length: i.portSpan || 1 }, (_, n) => i.port + n)));
  let p = g.defaultPort; while (Array.from({ length: g.portSpan || 1 }, (_, n) => p + n).some((x) => used.has(x))) p++; return p;
}
// Text with its web addresses made clickable.
const linkify = (t) => esc(t).replace(/(https:\/\/)?((?:[\w-]+\.)+(?:com|net|org|gg)\/[^\s<,]*[\w/=])/g, '<a href="https://$2" target="_blank">$2</a>');

// ---------------------------------------------------------------- server page
const TABS = [['overview', 'Overview'], ['console', 'Console'], ['worlds', 'Worlds'], ['content', 'Mods'], ['settings', 'Settings'], ['players', 'Players'], ['files', 'Files'], ['backups', 'Backups'], ['options', 'Options']];
async function renderServer(id, tab) {
  let s = inst(id);
  if (!s) { await refreshInstances(); s = inst(id); if (!s) return renderHome(); }
  const g = S.games.find((x) => x.id === s.game);
  main.innerHTML = `
    <div class="crumbs"><a href="#/">Games</a> › <a href="#/g/${s.game}">${esc(g.name)}</a> › ${esc(s.name)}</div>
    <div class="row between">
      <div class="row">${gicon(s.game, true)}<div><h1>${esc(s.name)}</h1>
        <div class="row small muted" style="margin-top:3px"><span class="big-status"><span class="dot ${stateOf(id)}" data-live-dot="${id}"></span><span data-live-state="${id}">${cap(stateOf(id))}</span></span>
        · ${s.flavorName === g.name ? '' : esc(s.flavorName) + ' '}${esc(s.version && s.version !== 'latest' ? s.version : '')}${s.flavorName === g.name && (!s.version || s.version === 'latest') ? '' : ' · '}port ${s.port} (${s.protocol})</div></div></div>
      <div class="row">
        <label class="row small muted" title="Start this server automatically when Windows starts (not when you open or refresh the app)">Start when PC starts <input type="checkbox" class="toggle" id="bootT" ${s.autoStart ? 'checked' : ''}></label>
        <div class="ctrl" data-ctrl="${id}">${controlButtons(s)}</div>
        <button class="btn" id="updBtn" title="Downloads the newest ${esc(g.name)} server files for this server. It doesn't update BSSU: that's in the bottom right.">${s.installed ? 'Update' : 'Install'} ${esc(g.name)} files</button>
        <button class="btn danger" id="delBtn" title="Delete this server">Delete</button>
      </div>
    </div>
    <div class="tabs">${TABS.map(([t, l]) => `<a href="#/s/${id}/${t}" class="${t === tab ? 'active' : ''}">${t === 'content' ? esc(s.contentLabel || l) : t === 'worlds' && s.worldsUi ? esc(s.worldsUi.tab) : l}</a>`).join('')}</div>
    <div id="notice"></div><div id="tab"></div>`;
  drawNotice();
  $('#bootT').onchange = async (e) => { const on = e.target.checked; try { await api(`/api/i/${id}/options`, { autoStart: on }); await refreshInstances(); toast(on ? 'Will start when your PC starts.' : 'Won\'t start when your PC starts.'); } catch (err) { e.target.checked = !on; toast(err.message, true); } };
  $('#updBtn').onclick = act(async () => {
    if (stateOf(id) !== 'stopped') throw new Error(`Stop the server first, then update its ${g.name} files.`);
    if (!await ask(`${s.installed ? 'Update' : 'Install'} the ${g.name} files for ${s.name}?\n\nThis downloads the newest ${g.name} server files for the version this server uses. Do it after ${g.name} gets an update, or if the server won't start. It can take a few minutes. Your worlds and settings stay.\n\nThis doesn't update BSSU itself. That's in the bottom right.`, { yes: s.installed ? 'Update' : 'Install' })) return;
    location.hash = `#/s/${id}/console`; await api(`/api/i/${id}/install`, {}); });
  $('#delBtn').onclick = act(() => deleteServer(s));
  main.querySelector('.row.between').dataset.srv = id;   // right-click on the header shows the server menu too
  bindCommon();
  const fn = { overview: tabOverview, console: tabConsole, worlds: tabWorlds, content: tabContent, settings: tabSettings, players: tabPlayers, files: tabFiles, backups: tabBackups, options: tabOptions }[tab] || tabOverview;
  const box = $('#tab'); try { await fn(s, box); } catch (e) { if (box.isConnected) box.innerHTML = `<div class="banner">${esc(e.message)}</div>`; }
  updateLive();
}

// ---- overview
// Live graphs: one measure each, drawn from the hub's samples and topped up as new stats arrive.
let chartMin = 10; const HIST = {};
const niceMax = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= v); };
const GBYTE = 1e9; // fmtBytes counts in decimal GB, so the scale does too
const chartDefs = (s) => [
  { key: 'cpu', stat: 'cpu', label: 'CPU', fmt: (v) => v.toFixed(1) + '%', top: (m) => Math.min(100, niceMax(Math.max(5, m * 1.1))) },
  { key: 'mem', stat: 'mem', label: 'RAM used', fmt: fmtBytes, top: (m) => niceMax(Math.max(0.5, m / GBYTE * 1.1)) * GBYTE },
  { key: 'players', stat: 'playersNow', label: 'Players online', fmt: (v) => String(v), top: (m) => Math.max(4, niceMax(Math.max(1, m))), step: true },
  ...(s.game === 'palworld' ? [{ key: 'fps', stat: 'fps', label: 'Server FPS', fmt: (v) => String(Math.round(v)), top: (m) => Math.max(60, niceMax(Math.max(1, m))) }] : []),
];
function drawCharts() {
  const s = S.route.view === 'server' && inst(S.route.id); if (!s || !$('.plot')) return;
  const end = Date.now(); const start = end - chartMin * 60e3; const all = (HIST[s.id] || []).filter((p) => p.t >= start);
  for (const c of chartDefs(s)) {
    const box = $(`[data-plot="${c.key}"]`); if (!box || box.matches(':hover') && box.dataset.drawn) continue;
    const pts = all.filter((p) => p[c.key] != null);
    if (pts.length < 2) { box.innerHTML = `<div class="muted small empty">${stateOf(s.id) === 'stopped' ? 'Starts when the server runs' : 'Collecting data…'}</div>`; delete box.dataset.drawn; continue; }
    const W = Math.max(120, box.clientWidth), H = 92, T = 14, B = 16; const top = c.top(Math.max(...pts.map((p) => p[c.key])));
    const x = (t) => (t - start) / (end - start) * W; const y = (v) => T + (1 - v / top) * (H - T - B);
    // A gap of more than 40 s means the server was off: start a new line instead of joining across it.
    const runs = []; pts.forEach((p, i) => { if (!i || p.t - pts[i - 1].t > 40e3) runs.push([]); runs[runs.length - 1].push(p); });
    const line = (r) => r.map((p, i) => (i ? (c.step ? `H${x(p.t).toFixed(1)}V` : `L${x(p.t).toFixed(1)} `) : `M${x(p.t).toFixed(1)} `) + y(p[c.key]).toFixed(1)).join('');
    const ago = chartMin === 60 ? '1 hour ago' : chartMin + ' min ago';
    box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(c.label)}, last ${chartMin} minutes. Now ${esc(c.fmt(pts[pts.length - 1][c.key]))}, highest ${esc(c.fmt(Math.max(...pts.map((p) => p[c.key]))))}">
      <line class="gl" x1="0" x2="${W}" y1="${y(top)}" y2="${y(top)}"/><line class="gl" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>
      ${runs.map((r) => `<path class="ar" d="${line(r)}V${y(0)}H${x(r[0].t).toFixed(1)}Z"/><path class="ln" d="${line(r)}"/>`).join('')}
      <text x="0" y="${T - 4}">${esc(c.fmt(top))}</text><text x="0" y="${H - 3}">${ago}</text><text x="${W}" y="${H - 3}" text-anchor="end">now</text>
      <g class="cur" style="display:none"><line y1="${T}" y2="${H - B}"/><circle r="4"/></g></svg><div class="tip" hidden></div>`;
    box.dataset.drawn = '1';
    const cur = $('.cur', box), tip = $('.tip', box);
    box.onpointermove = (e) => {
      const px = e.clientX - box.getBoundingClientRect().left; const p = pts.reduce((a, b) => (Math.abs(x(b.t) - px) < Math.abs(x(a.t) - px) ? b : a)); const cx = x(p.t);
      cur.style.display = ''; $('line', cur).setAttribute('x1', cx); $('line', cur).setAttribute('x2', cx); $('circle', cur).setAttribute('cx', cx); $('circle', cur).setAttribute('cy', y(p[c.key]));
      tip.hidden = false; tip.textContent = `${c.fmt(p[c.key])} at ${new Date(p.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
      tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, cx - tip.offsetWidth / 2)) + 'px';
    };
    box.onpointerleave = () => { cur.style.display = 'none'; tip.hidden = true; };
  }
}
function addSample(id) {
  const st = S.status[id]; const h = HIST[id]; if (!h || !st || !st.mem) return;
  const t = Date.now(); if (h.length && t - h[h.length - 1].t < 4500) return;
  h.push({ t, cpu: st.cpu ?? null, mem: st.mem, players: st.players ?? null, fps: st.fps ?? null }); while (t - h[0].t > 3600e3) h.shift();
}
window.addEventListener('resize', () => drawCharts());
async function tabOverview(s, el) {
  const showFps = s.game === 'palworld';
  el.innerHTML = `
    ${s.game === 'minecraft' && !s.eulaAccepted ? `<div class="banner">You need to agree to the <a href="https://aka.ms/MinecraftEULA" target="_blank">Minecraft EULA</a> before this server can start. <button class="btn sm primary" id="eulaBtn">I agree</button></div>` : ''}
    ${!s.installed && stateOf(s.id) !== 'installing' ? `<div class="banner info">This server isn't installed yet. Click <b>Install</b> above.</div>` : ''}
    <div class="card sharecard" id="share"><span class="muted">Loading join address…</span></div>
    <div class="card statstrip">
      <div><span>Status</span><b><i class="dot" data-live-dot="${s.id}"></i><em data-stat="state">–</em></b></div>
      <div><span>Players</span><b data-stat="players">–</b></div>
      <div><span>Uptime</span><b data-stat="uptime">–</b></div>
      ${showFps ? '<div><span>In-game day</span><b data-stat="day">–</b></div>' : ''}
      <div><span>Version</span><b data-stat="version">–</b></div>
      <div><span>PC RAM free</span><b data-stat="sysfree">–</b><small class="health" data-health="sys"></small></div>
    </div>
    <div class="row between" style="margin:14px 0 8px"><h3 style="margin:0">Activity</h3><div class="row">${[[10, '10 min'], [60, '1 hour']].map(([m, n]) => `<button class="btn sm ${chartMin === m ? 'active' : ''}" data-range-min="${m}">${n}</button>`).join('')}</div></div>
    <div class="charts n${chartDefs(s).length}">${chartDefs(s).map((c) => `<div class="card chart"><div class="row between"><span class="muted small">${c.label}</span><b data-stat="${c.stat}">–</b></div>
      <div class="plot" data-plot="${c.key}"></div><div class="health" data-health="${c.stat}"></div></div>`).join('')}</div>
    <div class="card" style="margin-top:14px"><div class="row between"><h3 style="margin:0">Quick settings</h3>
      <div class="row"><span class="small muted" id="setNote"></span><a class="small" href="#/s/${s.id}/settings">All settings →</a><button class="btn" id="qsSave">Save</button><button class="btn primary" id="qsSaveR">Save & restart</button></div></div>
      <div class="qs" id="qs"><span class="muted">Loading…</span></div></div>
    <div class="card" style="margin-top:14px"><h3>How players connect</h3><div class="muted" id="connect"></div></div>
    <div class="card" style="margin-top:14px"><div class="row between"><h3 style="margin:0">Recent console</h3><a href="#/s/${s.id}/console" class="small">Open console →</a></div><div class="mini-log" id="mini" style="margin-top:8px"></div></div>`;
  $$('[data-range-min]').forEach((b) => b.onclick = () => { chartMin = Number(b.dataset.rangeMin); $$('[data-range-min]').forEach((x) => x.classList.toggle('active', x === b)); drawCharts(); });
  updateLive();
  api(`/api/i/${s.id}/history`).then((h) => { HIST[s.id] = h; drawCharts(); }).catch(() => {});
  if ($('#eulaBtn')) $('#eulaBtn').onclick = act(async () => { await api(`/api/i/${s.id}/options`, { eulaAccepted: true }); await refreshInstances(); render(); }, 'EULA accepted.');
  const ips = (S.hub.lanIps || []).filter((ip) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(ip));
  const net = S.hub.network || 'portforward';
  const fwd = (S.hub.forwardedPorts || []).includes(Number(s.port));
  $('#connect').innerHTML = `On this PC or your home network: ${(ips.length ? ips : S.hub.lanIps || []).map((ip) => `<code>${ip}:${s.port}</code>`).join(' ')} · <a href="#/s/${s.id}/options">change port</a><br>` + (
    net === 'playit' ? `Friends over the internet: through your <b>playit.gg</b> tunnel. On <a href="https://playit.gg/account/tunnels" target="_blank">playit.gg → Tunnels</a> add a tunnel for <b>${portText(s)}</b> (type: ${s.game === 'minecraft' ? 'Minecraft Java' : s.protocol === 'UDP' ? 'UDP' : 'TCP'}), then give friends the address it shows. <a href="#/settings">Tunnel status →</a>`
    : net === 'lan' ? `Internet play is off (home network only). Change it in <a href="#/settings">Hub settings → Network</a>.`
    : `Friends over the internet: <code>${esc(S.hub.noipHost || S.hub.publicIp || '<your public IP>')}:${s.port}</code>${S.hub.noipHost ? ' <span class="tag">No-IP</span>' : ''} ${fwd ? '<span class="tag">port marked as forwarded</span>' : `— <b>port ${s.port} isn't in your forwarded list.</b> Forward <b>${portText(s)}</b> on your router to ${esc(ips[0] || 'this PC')}, or switch to playit.gg in <a href="#/settings">Hub settings</a>.`}<br>
       Also allow it in Windows Firewall (admin PowerShell): <code>New-NetFirewallRule -DisplayName "${esc(s.name)}" -Direction Inbound -Protocol ${s.protocol} -LocalPort ${portsOf(s).join(',')} -Action Allow</code>`);
  drawShare(s, $('#share'));
  const log = await api(`/api/i/${s.id}/log`); S.logs[s.id] = log;
  $('#mini').textContent = log.slice(-14).map((e) => e.line).join('\n');
  await drawSettingsForm(s, $('#qs'), true);
  bindSave(s, $('#qsSave'), $('#qsSaveR'));
}

// ---- settings forms (shared by Overview quick settings and Settings tab)
const SETFORM = {};
function fieldHtml(f, attr = 'data-k') {
  const a = `${attr}="${esc(f.key)}" data-type="${f.type}" data-label="${esc(f.label)}"`;
  if (f.type === 'bool') return `<input type="checkbox" class="toggle" ${a} ${f.value ? 'checked' : ''}>`;
  if (f.type === 'select') { const opts = f.options.includes(String(f.value)) ? f.options : [String(f.value), ...f.options]; return `<select ${a}>${opts.map((o, i) => `<option value="${esc(o)}" ${String(o) === String(f.value) ? 'selected' : ''}>${esc(f.optionLabels && f.optionLabels[f.options.indexOf(o)] !== undefined ? f.optionLabels[f.options.indexOf(o)] : o)}</option>`).join('')}</select>`; }
  if (f.type === 'num') return `<input type="number" step="any" ${a} value="${esc(f.value)}">`;
  return `<input type="${/password/i.test(f.key) ? 'text' : 'text'}" ${a} value="${esc(f.value)}" autocomplete="off">`;
}
// "Comfortable / Max" line under a number, with a warning while the typed value is outside it.
function rangeNote(f, v) {
  const hard = f.min != null || f.max != null;
  const base = [f.def !== undefined ? `Normal: ${f.def}` : '', f.ok ? `Comfortable: ${f.ok[0]} to ${f.ok[1]}` : '', f.max != null && f.max < 1e9 ? `Max: ${f.max}` : ''].filter(Boolean).join(' · ');
  if (v === '' || !Number.isFinite(Number(v))) return ['', base];
  const n = Number(v);
  if (f.max != null && n > f.max) return ['bad', `Too high, this won't save. ${base}`];
  if (f.min != null && n < f.min) return ['bad', `Too low, this won't save. ${base}`];
  if (f.ok && n > f.ok[1]) return ['warn', `Higher than comfortable${hard ? '' : ', it may lag or feel unfair'}. ${base}`];
  if (f.ok && n < f.ok[0]) return ['warn', `Lower than comfortable. ${base}`];
  return ['', base];
}
const rangeHtml = (f) => (f.ok || f.def !== undefined) ? `<div class="small muted" data-range="${esc(f.key)}" style="margin-top:4px"></div>` : '';
async function drawSettingsForm(s, el, quickOnly) {
  let fields = await api(`/api/i/${s.id}/settings`);
  if (!fields) { el.innerHTML = '<span class="muted">Settings appear after the server is installed (Minecraft: after its first start).</span>'; return; }
  const F = formOf(s.id); F.saved = Object.fromEntries(fields.map((f) => [f.key, f.value])); el.dataset.setform = s.id;
  fields = fields.map((f) => (f.key in F.draft ? { ...f, value: F.draft[f.key] } : f));
  const list = (quickOnly ? fields.filter((f) => f.quick) : fields).sort((a, b) => ((a.order < 0 ? 999 : a.order) - (b.order < 0 ? 999 : b.order)) || a.label.localeCompare(b.label));
  if (quickOnly) {
    // Boxes and menus share one tidy grid; on/off switches get their own row of tiles below it.
    const tip = (f) => f.help ? ` title="${esc(f.help)}"` : '';
    const boxes = list.filter((f) => f.type !== 'bool'); const flips = list.filter((f) => f.type === 'bool');
    el.innerHTML = (boxes.length ? `<div class="qs-fields">${boxes.map((f) => `<label class="qs-field"${tip(f)}><span class="qs-label">${esc(f.label)}</span>${fieldHtml(f)}${rangeHtml(f)}${f.help ? `<span class="qs-help">${esc(f.help)}</span>` : ''}</label>`).join('')}</div>` : '')
      + (flips.length ? `<div class="qs-toggles">${flips.map((f) => `<label class="qs-toggle"${tip(f)}><span>${esc(f.label)}${f.help ? `<small class="qs-help">${esc(f.help)}</small>` : ''}</span>${fieldHtml(f)}</label>`).join('')}</div>` : '')
      || '<span class="muted">This game has no quick settings. Use All settings.</span>';
  }
  else {
    const row = (f) => `<div class="setrow" data-row="${esc((f.key + ' ' + f.label + ' ' + (f.help || '')).toLowerCase())}"><label title="${esc(f.key)}">${esc(f.label)}${f.help ? `<div class="muted small">${esc(f.help)}</div>` : ''}</label><div>${fieldHtml(f)}${rangeHtml(f)}</div></div>`;
    const groups = [...new Set(fields.map((f) => f.group).filter(Boolean))]; const rest = list.filter((f) => !f.group);
    // Grouped settings keep the order the server sends them in.
    el.innerHTML = groups.map((g) => `<h3 style="margin:4px 0 8px">${esc(g)}</h3>${fields.filter((f) => f.group === g).map(row).join('')}`).join('') + (groups.length && rest.length ? '<h3 style="margin:22px 0 8px">Everything else</h3>' : '') + rest.map(row).join('');
  }
  $$('[data-range]', el).forEach((n) => {
    const f = fields.find((x) => x.key === n.dataset.range); const i = $$('[data-k]', el).find((x) => x.dataset.k === f.key);
    const show = () => { const [level, text] = rangeNote(f, i.value); n.textContent = text; n.style.color = level ? `var(--${level})` : ''; };
    i.addEventListener('input', show); show();
  });
  $$('[data-k]', el).forEach((i) => i.addEventListener('input', (e) => {
    const k = i.dataset.k; const v = fieldValue(i);
    if (String(v) === String(F.saved[k])) delete F.draft[k]; else F.draft[k] = v;
    if (e.isTrusted) F.error = '';
    drawSetNote();
  }));
  drawSetNote();
}
// Quick settings and the Settings tab share one set of values per server, including changes that aren't saved yet.
const formOf = (id) => (SETFORM[id] = SETFORM[id] || { saved: {}, draft: {} });
const fieldValue = (i) => (i.dataset.type === 'bool' ? i.checked : i.dataset.type === 'num' ? (i.value === '' ? '' : Number(i.value)) : i.value);
function drawSetNote() {
  const id = S.route.id; const box = $('#setNote'); if (!box || S.route.view !== 'server') return;
  const n = Object.keys(formOf(id).draft).length; const wait = (S.status[id] || {}).needsRestart && stateOf(id) !== 'stopped';
  const err = formOf(id).error; box.style.color = err ? 'var(--bad)' : '';
  const html = err ? `<b>${esc(err)}</b>${n ? ' <button class="btn sm" id="setUndo">Undo changes</button>' : ''}` : n ? `${n} unsaved change${n > 1 ? 's' : ''} <button class="btn sm" id="setUndo">Undo</button>` : wait ? 'Saved. The server uses the new settings after a restart.' : '';
  if (box.dataset.last === html) return; box.dataset.last = html; box.innerHTML = html;
  if (n) $('#setUndo').onclick = act(async () => { formOf(id).draft = {}; formOf(id).error = ''; await syncForm(id); drawSetNote(); });
}
// Puts the server's current values into the open form. Fields with unsaved changes are left alone.
async function syncForm(id) {
  const el = $('[data-setform]'); if (!el || el.dataset.setform !== id) return;
  const fields = await api(`/api/i/${id}/settings`); if (!fields || !el.isConnected) return;
  const F = formOf(id); F.saved = Object.fromEntries(fields.map((f) => [f.key, f.value]));
  $$('[data-k]', el).forEach((i) => {
    const k = i.dataset.k; if (k in F.draft || !(k in F.saved)) return;
    if (i.dataset.type === 'bool') i.checked = F.saved[k] === true; else if (String(fieldValue(i)) !== String(F.saved[k])) i.value = F.saved[k];
    i.dispatchEvent(new Event('input'));
  });
}
async function saveSettings(s) {
  const F = formOf(s.id); const sent = { ...F.draft }; if (!Object.keys(sent).length) return false;
  const before = F.saved; F.error = '';
  try {
    await api(`/api/i/${s.id}/settings`, sent);
    // Read it back, so "Saved" is only ever said when the server really has the new values.
    const now = await api(`/api/i/${s.id}/settings`); const val = Object.fromEntries(now.map((f) => [f.key, f.value]));
    const lost = now.filter((f) => f.key in sent && sent[f.key] !== '' && String(val[f.key]) === String(before[f.key]) && String(val[f.key]) !== String(sent[f.key]));
    if (lost.length) throw new Error(`The server's settings file still has the old value for ${lost.map((f) => f.label).join(', ')}. Another program may be changing it.`);
  } catch (e) {
    // One refused number stops the whole save, so this stays next to the Save button and the field is shown.
    F.error = `Nothing was saved. ${e.message}`; drawSetNote(); $('#setNote').scrollIntoView({ block: 'center' });
    const bad = $$('[data-setform] [data-k]').find((i) => i.dataset.k in sent && e.message.startsWith(i.dataset.label)); if (bad) bad.focus();
    throw new Error(F.error);
  }
  for (const k of Object.keys(sent)) if (F.draft[k] === sent[k]) delete F.draft[k];
  await syncForm(s.id); await refreshInstances(); drawSetNote(); return true;
}
function bindSave(s, save, saveRestart) {
  save.onclick = act(async () => (await saveSettings(s) ? (stateOf(s.id) === 'stopped' ? 'Saved. Used from the next start.' : 'Saved. Restart the server to use the new settings.') : 'Nothing to save, no settings were changed.'), (m) => m);
  saveRestart.onclick = act(async () => {
    await saveSettings(s); const on = ['running', 'starting'].includes(stateOf(s.id));
    if (on && !await confirmPower(s, 'restart')) return 'Saved, but not restarted. The server uses the new settings after a restart.';
    await api(`/api/i/${s.id}/${on ? 'restart' : 'start'}`, {}); return on ? 'Saved. Restarted.' : 'Saved. Starting.';
  }, (m) => m);
}

// ---- console
function appendLog(e) {
  const c = $('#console'); if (!c) { const m = $('#mini'); if (m) { m.textContent = (S.logs[e.inst] || []).slice(-14).map((x) => x.line).join('\n'); m.scrollTop = m.scrollHeight; } return; }
  const stick = c.scrollTop + c.clientHeight >= c.scrollHeight - 40;
  const d = document.createElement('div'); d.className = e.kind;
  // Only Hytale's own sign-in links are clickable here: players can write anything else into a console.
  d.innerHTML = `<span class="ts">${new Date(e.t).toLocaleTimeString()}</span>${esc(e.line).replace(/https:\/\/(?:[\w-]+\.)*hytale\.com\/[^\s<"']*/g, '<a href="$&" target="_blank">$&</a>')}`;
  c.append(d); while (c.childNodes.length > 3000) c.firstChild.remove();
  if (stick) c.scrollTop = c.scrollHeight;
}
const cmdHistory = {};
async function tabConsole(s, el) {
  el.innerHTML = `
    <div class="row between" style="margin-bottom:10px"><div class="row">${(s.quickCommands || []).map((q) => `<button class="btn sm" data-q="${esc(q.cmd)}">${esc(q.label)}</button>`).join('')}</div>
      <div class="row"><button class="btn sm" id="helpBtn">Commands</button><button class="btn sm" id="clrBtn">Clear</button></div></div>
    <div id="console"></div>
    <form class="cmdbar" id="cmdF"><input id="cmdI" placeholder="Type a server command and press Enter (↑/↓ for history)" autocomplete="off"><button class="btn primary">Send</button></form>`;
  const log = await api(`/api/i/${s.id}/log`); S.logs[s.id] = log;
  log.forEach(appendLog); $('#console').scrollTop = 1e9;
  const h = cmdHistory[s.id] = cmdHistory[s.id] || []; let hi = h.length;
  const send = act(async (cmd) => api(`/api/i/${s.id}/command`, { command: cmd }));
  $('#cmdF').onsubmit = (e) => { e.preventDefault(); const c = $('#cmdI').value.trim(); if (!c) return; h.push(c); hi = h.length; $('#cmdI').value = ''; send(c); };
  $('#cmdI').onkeydown = (e) => {
    if (e.key === 'ArrowUp' && hi > 0) { $('#cmdI').value = h[--hi]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { hi = Math.min(h.length, hi + 1); $('#cmdI').value = h[hi] || ''; e.preventDefault(); }
  };
  $$('[data-q]').forEach((b) => b.onclick = () => send(b.dataset.q));
  $('#clrBtn').onclick = () => $('#console').innerHTML = '';
  $('#helpBtn').onclick = () => appendLog({ inst: s.id, t: Date.now(), kind: 'panel', line: 'Commands for this server:\n  ' + (s.help || []).join('\n  ') + '\nHub commands: start, stop, restart' });
  $('#cmdI').focus();
}

// ---- worlds
async function tabWorlds(s, el) {
  const worlds = await api(`/api/i/${s.id}/worlds`);
  const ui = s.worldsUi || { one: 'world', add: '+ New world', title: 'New world', ok: 'Create world', note: 'The server plays the <b>active</b> world. Switching or creating takes effect on the next restart.', hint: 'The new world becomes the active world and is generated the next time the server starts. Your current world is kept.', empty: 'No worlds yet — one is created when the server first starts.' };
  el.innerHTML = `
    <div class="row between" style="margin-bottom:12px"><div class="muted small">${ui.note}</div>
      ${ui.add ? `<button class="btn primary" id="newW">${esc(ui.add)}</button>` : ''}</div>
    <div class="card" style="padding:4px 10px"><table><thead><tr><th>${cap(ui.one)}</th><th>Size</th><th>Last saved</th><th></th></tr></thead><tbody>
    ${worlds.map((w) => `<tr><td><b>${esc(w.name)}</b> ${w.active ? '<span class="tag on">Active</span>' : ''} ${w.pending ? '<span class="tag warn">Created on next start</span>' : ''}${w.name !== w.id && !s.worldsUi ? `<div class="muted small">${esc(w.id)}</div>` : ''}${w.item ? `<div class="muted small">${esc(w.item)}</div>` : ''}${w.workshop ? ' <span class="tag">Workshop</span>' : ''}</td>
      <td>${w.size ? fmtBytes(w.size) : '–'}</td><td class="muted small">${fmtDate(w.modified)}</td>
      <td style="text-align:right;white-space:nowrap">${w.active ? '' : `<button class="btn sm" data-wact="${esc(w.id)}">Make active</button> `}
        ${s.game === 'palworld' ? `<button class="btn sm" data-wren="${esc(w.id)}">Rename</button> ` : ''}
        ${w.active || w.fixed ? '' : `<button class="btn sm danger" data-wdel="${esc(w.id)}">Delete</button>`}</td></tr>`).join('') || `<tr><td colspan="4" class="muted">${esc(ui.empty)}</td></tr>`}
    </tbody></table></div>`;
  const re = () => tabWorlds(s, el);
  $$('[data-wact]').forEach((b) => b.onclick = act(async () => { const r = await api(`/api/i/${s.id}/worlds/activate`, { id: b.dataset.wact }); re(); return `${cap(ui.one)} changed${r && r.live ? ' on the server.' : stateOf(s.id) === 'running' ? '. Restart the server to load it.' : '.'}`; }, (m) => m));
  $$('[data-wdel]').forEach((b) => b.onclick = act(async () => { const ws = (worlds.find((w) => w.id === b.dataset.wdel) || {}).workshop; if (!await ask(ws ? `Remove this ${ui.one}?` : `Delete this ${ui.one}?\n\nA copy is kept in Backups.`, { yes: 'Delete', danger: true })) return; await api(`/api/i/${s.id}/worlds/delete`, { id: b.dataset.wdel }); re(); }));
  $$('[data-wren]').forEach((b) => b.onclick = act(async () => { const n = await ask('New name for this world', { input: '', yes: 'Rename' }); if (!n || !n.trim()) return; await api(`/api/i/${s.id}/worlds/rename`, { id: b.dataset.wren, name: n }); re(); }));
  if (ui.add) $('#newW').onclick = () => {
    $('#dlgBody').innerHTML = `<div class="dlghead"><h2 style="margin:0">${esc(ui.title)}</h2><button class="btn sm" id="xw">✕</button></div>
      <div class="dlgbody"><div class="form">${(s.worldFields || []).map((f) => `<label>${esc(f.label)}${f.type === 'select'
        ? `<select data-wf="${f.key}">${f.options.map((o, i) => `<option value="${esc(o)}">${esc(f.optionLabels ? f.optionLabels[i] : o)}</option>`).join('')}</select>`
        : `<input type="text" data-wf="${f.key}">`}</label>`).join('')}</div>
      <p class="muted small">${esc(ui.hint)}</p></div>
      <div class="dlgfoot"><button class="btn" id="cw">Cancel</button><button class="btn primary" id="okw">${esc(ui.ok)}</button></div>`;
    const dlg = $('#dlg'); dlg.showModal();
    $('#xw').onclick = $('#cw').onclick = () => dlg.close();
    $('#okw').onclick = act(async () => {
      const b = {}; $$('[data-wf]').forEach((i) => b[i.dataset.wf] = i.value.trim());
      const r = await api(`/api/i/${s.id}/worlds/create`, b); dlg.close(); re();
      const now = r && r.note && !/next time the server starts/.test(r.note); // a map the running server can already use
      if (!now && stateOf(s.id) === 'running' && await ask(`Restart the server now?\n\nThe new ${ui.one} is made the next time the server starts. Anyone playing will be disconnected.`, { yes: 'Restart' })) await api(`/api/i/${s.id}/restart`, {});
      return `${now ? 'Map added. ' : `${cap(ui.one)} created. `}${(r && r.note) || ''}`;
    }, (m) => m);
  };
}

// ---- mods / plugins
async function tabContent(s, el, sub) {
  const data = await api(`/api/i/${s.id}/content`);
  const canAdd = s.accept && !(data.banner && !data.sources.length) && s.flavor !== 'vanilla' || (['cs2', 'tf2'].includes(s.game) && s.accept);
  sub = sub || (data.items.length ? 'installed' : (data.sources[0] ? 'src:' + data.sources[0].id : canAdd ? 'add' : 'installed'));
  el.innerHTML = `
    ${data.banner ? `<div class="banner">${esc(data.banner)}</div>` : ''}
    ${(data.blocked || []).length ? `<div class="card" style="margin-bottom:14px"><div class="row between"><b>${data.blocked.length} to download by hand</b><div class="row"><button class="btn primary" id="blkFind">Check my Downloads folder</button><button class="btn" id="blkHide">Skip these</button></div></div>
      <p class="muted small">These authors only allow downloads from CurseForge's own site. Click each link, let it download, then click <b>Check my Downloads folder</b>.</p>
      <table>${data.blocked.map((b) => `<tr><td><b>${esc(b.name)}</b><div class="muted small">${esc(b.fileName)}</div></td><td style="text-align:right"><a class="btn sm" href="${esc(b.download)}" target="_blank">Download page</a></td></tr>`).join('')}</table></div>` : ''}
    <div class="subtabs"><button class="btn ${sub === 'installed' ? 'active' : ''}" data-sub="installed">Installed (${data.items.length})</button>
      ${data.sources.map((src) => `<button class="btn ${sub === 'src:' + src.id ? 'active' : ''}" data-sub="src:${src.id}">${esc(src.name)}</button>`).join('')}
      ${canAdd ? `<button class="btn ${sub === 'add' ? 'active' : ''}" data-sub="add">Add from file / link</button>${s.canImport ? '<button class="btn" id="packIn">Import modpack</button>' : ''}` : ''}</div>
    <div id="sub"></div>`;
  $$('[data-sub]').forEach((b) => b.onclick = () => tabContent(s, el, b.dataset.sub));
  if ($('#blkFind')) {
    $('#blkFind').onclick = act(async () => {
      const r = await api(`/api/i/${s.id}/content/blocked`, { action: 'find' }); await tabContent(s, el, sub); if (r.found.length) restartHint(s);
      return r.found.length ? `Added ${r.found.length}. ${r.left.length ? r.left.length + ' left.' : 'That was all of them.'}` : 'None of them are in your Downloads folder yet.';
    }, (m) => m);
    $('#blkHide').onclick = act(async () => { if (!await ask("Skip these mods?\n\nThe server may not start without them, and players may not be able to join.", { yes: 'Skip them' })) return; await api(`/api/i/${s.id}/content/blocked`, { action: 'dismiss' }); tabContent(s, el, sub); });
  }
  if ($('#packIn')) $('#packIn').onclick = () => openPackDialog(s.game, s);
  const box = $('#sub');
  if (sub === 'installed') {
    box.innerHTML = data.items.length ? `<div class="itemgrid">${data.items.map((it) => `
      <div class="card item">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : `<div class="ph">${esc((it.name||'?').trim()[0].toUpperCase())}</div>`}
        <div class="body"><div class="row between"><b>${esc(it.name)}</b><input type="checkbox" class="toggle" data-tog="${esc(it.id)}" ${it.enabled ? 'checked' : ''} title="Enable / disable"></div>
          <div class="desc">${esc(it.description || '')}</div>
          <div class="row small"><span class="tag ${it.enabled ? 'on' : 'off'}">${it.enabled ? 'Enabled' : 'Disabled'}</span><span class="tag">${esc(it.source)}</span>${it.version ? `<span class="tag">${esc(String(it.version).slice(0, 24))}</span>` : ''}
            <span style="flex:1"></span>${it.url ? `<a href="${esc(it.url)}" target="_blank" class="muted small">page</a>` : ''}
            ${it.kind === 'map' || s.game === 'zomboid' ? '' : `<button class="btn sm" data-cfg="${esc(it.id)}">Configure</button>`}<button class="btn sm danger" data-rm="${esc(it.id)}">Remove</button></div></div></div>`).join('')}</div>`
      : `<div class="card empty">Nothing installed yet. ${data.sources.length ? 'Pick a site above to browse and install in one click.' : ''}</div>`;
    if (data.untracked.length) box.innerHTML += `<h3 style="margin-top:20px">Also in the server folder (added by hand)</h3><div class="card" style="padding:4px 10px"><table>${data.untracked.map((u) => `<tr><td class="small">${esc(u)}</td></tr>`).join('')}</table></div>`;
    $$('[data-tog]').forEach((t) => t.onchange = act(async () => { await api(`/api/i/${s.id}/content/toggle`, { id: t.dataset.tog, enabled: t.checked }); tabContent(s, el, 'installed'); restartHint(s); }));
    $$('[data-rm]').forEach((b) => b.onclick = act(async () => { if (!await ask('Remove this?', { yes: 'Remove', danger: true })) return; await api(`/api/i/${s.id}/content/remove`, { id: b.dataset.rm }); tabContent(s, el, 'installed'); restartHint(s); }));
    $$('[data-cfg]').forEach((b) => b.onclick = () => openConfig(s, data.items.find((x) => x.id === b.dataset.cfg)));
  } else if (sub.startsWith('src:')) {
    const src = data.sources.find((x) => 'src:' + x.id === sub);
    const have = data.items.map((x) => x.id.toLowerCase()); const has = (r) => have.some((id) => id.endsWith(String(r.id).toLowerCase()) || (r.repo && id === `gh-${r.repo.replace('/', '-')}`.toLowerCase()));
    const K = (BROWSED[s.id] = BROWSED[s.id] || {});
    browse(box, src, { url: `/api/i/${s.id}/content/search`, what: String(s.contentLabel || 'mods').toLowerCase(), keep: (K[src.id] = K[src.id] || {}), label: (r) => (has(r) ? { text: 'Reinstall', dim: true } : { text: 'Install' }),
      pick: act(async (item, b) => {
        b.disabled = true; b.textContent = 'Installing…';
        try { await api(`/api/i/${s.id}/content/install`, { source: src.id, item }); b.textContent = 'Installed ✓'; restartHint(s); return `Installed ${item.name}`; }
        catch (e) { b.disabled = false; b.textContent = 'Install'; if (/only allows downloads from CurseForge/.test(e.message)) tabContent(s, el, sub); throw e; }
      }, (m) => m) });
  } else {
    box.innerHTML = `<div class="drop" id="drop"><div style="font-size:16px;margin-bottom:6px">Drop files here (${esc(s.accept)})</div>
        <div class="small">Downloaded something from a mod site? Drop it in and the hub puts it in the right folder.</div>
        <div style="margin-top:12px"><input type="file" id="fileI" accept="${esc(s.accept)}" multiple></div></div>
      <div class="card" style="margin-top:14px"><h3>Install from a direct download link</h3><form class="row" id="urlF"><input id="urlI" placeholder="https://…/file${esc(s.accept.split(',')[0])}" style="flex:1;min-width:300px"><button class="btn primary">Install</button></form></div>`;
    const up = async (f) => {
      toast(`Installing ${f.name}…`);
      const r = await fetch(`/api/i/${s.id}/content/upload`, { method: 'POST', headers: { 'X-Filename': encodeURIComponent(f.name) }, body: f });
      const j = await r.json(); if (!r.ok) throw new Error(j.error); toast(`Installed ${j.name}`); restartHint(s);
    };
    const drop = $('#drop');
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('hover'); }; drop.ondragleave = () => drop.classList.remove('hover');
    drop.ondrop = act(async (e) => { e.preventDefault(); drop.classList.remove('hover'); for (const f of e.dataTransfer.files) await up(f); tabContent(s, el, 'installed'); });
    $('#fileI').onchange = act(async (e) => { for (const f of e.target.files) await up(f); tabContent(s, el, 'installed'); });
    $('#urlF').onsubmit = act(async (e) => { e.preventDefault(); await api(`/api/i/${s.id}/content/install-url`, { url: $('#urlI').value.trim() }); tabContent(s, el, 'installed'); restartHint(s); }, 'Installed');
  }
}
const BROWSED = {}; // what was searched for on each server's mod pages, so switching tabs doesn't lose it
function restartHint(s) { if (stateOf(s.id) === 'running' && !s.liveContent) toast('Restart the server to apply changes.'); }

// ---- config files as a form. Works for JSON (every Rust plugin, many others); anything else is edited as text.
// Not used when the file holds numbers too long for JavaScript (such as Steam IDs without quotes): saving would change them.
function parseConfig(file, text) {
  if (!/\.json$/i.test(file) || /[:[,]\s*-?\d{16,}/.test(text)) return null;
  try { const v = JSON.parse(text.replace(/^\uFEFF/, '')); return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? v : null; } catch { return null; }
}
// "GlobalStackMultiplier" reads better as "Global stack multiplier". Names that already have spaces, dots or dashes stay as they are.
const nice = (k) => (/^[A-Za-z][A-Za-z0-9_]*$/.test(k) && /[a-z]/.test(k) ? k.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/ ([A-Z])(?=[a-z])/g, (m, c) => ' ' + c.toLowerCase()).replace(/^./, (c) => c.toUpperCase()) : k);
function configForm(box, data) {
  const fields = []; const plain = (a) => a.every((x) => x === null || typeof x !== 'object'); let n = 0;
  const rows = (o, where) => { let own = '', groups = '';
    for (const [k, v] of Object.entries(o)) {
      const p = [...where, k]; if (++n > 4000) return own + groups;
      if (v && typeof v === 'object' && !Array.isArray(v)) { if (Object.keys(v).length) groups += `<div class="cfgroup"><h3 title="${esc(k)}">${esc(nice(k))}</h3>${rows(v, p)}</div>`; continue; }
      const i = fields.push({ p, v }) - 1; const id = `cf${i}`;
      const input = typeof v === 'boolean' ? `<input type="checkbox" class="toggle" id="${id}" data-fi="${i}" ${v ? 'checked' : ''}>` : typeof v === 'number' ? `<input type="number" step="any" id="${id}" data-fi="${i}" value="${v}">`
        : Array.isArray(v) ? (plain(v) ? `<textarea id="${id}" data-fi="${i}" rows="${Math.min(8, Math.max(2, v.length + 1))}" spellcheck="false">${esc(v.join('\n'))}</textarea><div class="muted small">One per line</div>` : `<textarea id="${id}" data-fi="${i}" data-json rows="6" spellcheck="false">${esc(JSON.stringify(v, null, 2))}</textarea>`)
        : `<input type="text" id="${id}" data-fi="${i}" value="${esc(v ?? '')}" autocomplete="off">`;
      own += `<div class="setrow" data-cfrow="${esc((p.join(' ') + ' ' + nice(k)).toLowerCase())}"><label for="${id}" title="${esc(k)}">${esc(nice(k))}</label><div>${input}</div></div>`;
    }
    return own + groups; };
  const html = rows(data, []); if (n > 4000) return null;
  box.innerHTML = (fields.length > 15 ? '<input id="cfFind" placeholder="Find a setting…" style="width:260px;margin-bottom:8px">' : '') + html;
  if ($('#cfFind', box)) $('#cfFind', box).oninput = (e) => {
    const q = e.target.value.trim().toLowerCase(); $$('[data-cfrow]', box).forEach((x) => { x.hidden = !x.dataset.cfrow.includes(q); });
    $$('.cfgroup', box).forEach((g) => { g.hidden = !g.querySelector('[data-cfrow]:not([hidden])'); });
  };
  // Gives the file's text back with the changed values in it, keeping each value's own kind (number, text, list).
  return () => {
    const out = JSON.parse(JSON.stringify(data));
    $$('[data-fi]', box).forEach((i) => {
      const { p, v } = fields[i.dataset.fi]; let to; const name = p[p.length - 1];
      if (typeof v === 'boolean') to = i.checked; else if (typeof v === 'number') { to = Number(i.value); if (i.value === '' || !Number.isFinite(to)) { i.focus(); throw new Error(`${name}: type a number.`); } }
      else if (i.dataset.json !== undefined) { try { to = JSON.parse(i.value); } catch { i.focus(); throw new Error(`${name}: the list isn't written correctly.`); } }
      else if (Array.isArray(v)) { const num = v.length && v.every((x) => typeof x === 'number'); to = i.value.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => (num && Number.isFinite(Number(x)) ? Number(x) : x)); }
      else to = v === null && i.value === '' ? null : i.value;
      let o = out; for (const k of p.slice(0, -1)) o = o[k]; o[name] = to;
    });
    return JSON.stringify(out, null, 2);
  };
}
async function openConfig(s, item) {
  const dlg = $('#dlg');
  const files = item.configFiles || [];
  $('#dlgBody').innerHTML = `<div class="dlghead"><div><b>Configure ${esc(item.name)}</b></div><div class="row" style="flex-wrap:nowrap">
      ${files.length ? `<select id="cfSel" title="File" style="width:230px">${files.map((f) => `<option value="${esc(f)}">${esc(f.split(/[\\/]/).slice(-2).join(' / '))}</option>`).join('')}</select><button class="btn" id="cfMode" hidden>Edit as text</button><button class="btn primary" id="cfSave">Save</button>` : ''}<button class="btn" id="cfX">Close</button></div></div>
    <div class="dlgbody">${files.length ? '<div id="cfForm" hidden></div><textarea class="editor" id="cfText" spellcheck="false"></textarea>' : `<div class="empty">No config files found for this yet.<br><br>Many ${s.game === 'minecraft' ? 'mods and plugins' : 'mods'} create their config the first time the server starts with them — start the server once, then come back.<br>You can also browse every file in the <a href="#/s/${s.id}/files" id="toFiles">Files</a> tab.</div>`}</div>`;
  dlg.showModal();
  $('#cfX').onclick = () => dlg.close();
  if ($('#toFiles')) $('#toFiles').onclick = () => dlg.close();
  if (!files.length) return;
  let text = null; // gives the form's content as text while the form is showing
  const show = (form) => {
    const f = $('#cfSel').value; const data = parseConfig(f, $('#cfText').value); text = form && data ? configForm($('#cfForm'), data) : null;
    $('#cfForm').hidden = !text; $('#cfText').hidden = !!text; $('#cfMode').hidden = !data; $('#cfMode').textContent = text ? 'Edit as text' : 'Edit as a form';
  };
  const load = async () => { const f = $('#cfSel').value; const r = await api(`/api/i/${s.id}/content-file?item=${encodeURIComponent(item.id)}&file=${encodeURIComponent(f)}`).catch((e) => ({ content: e.message })); $('#cfText').value = r.content; show(true); };
  $('#cfSel').onchange = load; await load();
  $('#cfMode').onclick = act(async () => { if (text) { $('#cfText').value = text(); show(false); } else show(true); });
  $('#cfSave').onclick = act(async () => { if (text) $('#cfText').value = text(); const r = await api(`/api/i/${s.id}/content-file`, { item: item.id, file: $('#cfSel').value, content: $('#cfText').value }); if (!r.live) restartHint(s); return r.live ? 'Saved. The server uses it now.' : 'Saved'; }, (m) => m);
}

// ---- settings tab
async function tabSettings(s, el) {
  el.innerHTML = `<div class="row between" style="margin-bottom:12px"><input id="sf" placeholder="Filter settings…" style="width:260px"><div class="row"><span class="small muted" id="setNote"></span><button class="btn" id="ss">Save</button><button class="btn primary" id="ssr">Save & restart</button></div></div>
    <div class="card" id="setList"><span class="muted">Loading…</span></div>`;
  await drawSettingsForm(s, $('#setList'), false);
  $('#sf').oninput = () => { const q = $('#sf').value.toLowerCase(); $$('[data-row]').forEach((r) => r.style.display = r.dataset.row.includes(q) ? '' : 'none'); };
  bindSave(s, $('#ss'), $('#ssr'));
}

// ---- players
// ---- players: who's on, the whitelist and the ban list
const playersSub = {};
async function tabPlayers(s, el) {
  // Games without a whitelist don't get a Whitelist section.
  const acc = await api(`/api/i/${s.id}/access`).catch(() => null);
  const subs = [['online', 'Online'], ...(acc && acc.whitelist.supported ? [['whitelist', 'Whitelist']] : []), ...(acc && acc.bans.supported ? [['bans', 'Bans']] : [])];
  const sub = subs.some(([k]) => k === playersSub[s.id]) ? playersSub[s.id] : 'online';
  el.innerHTML = `<div class="subtabs">${subs.map(([k, l]) => `<button class="btn ${sub === k ? 'active' : ''}" data-psub="${k}">${l}</button>`).join('')}</div><div id="psBody"></div>`;
  $$('[data-psub]', el).forEach((b) => b.onclick = () => { playersSub[s.id] = b.dataset.psub; tabPlayers(s, el); });
  const body = $('#psBody');
  if (sub === 'online') return tabOnline(s, body);
  return tabAccess(s, body, sub);
}

async function tabAccess(s, el, which) {
  const what = which === 'bans' ? 'ban list' : 'whitelist';
  el.innerHTML = '<div class="muted">Loading…</div>';
  let a; try { a = (await api(`/api/i/${s.id}/access`))[which]; } catch (e) { el.innerHTML = `<div class="banner">${esc(e.message)}</div>`; return; }
  if (!$('#psBody') || $('#psBody') !== el) return;
  if (!a.supported) { el.innerHTML = `<div class="card"><b>No ${what}</b><div class="muted" style="margin-top:6px">${esc(a.reason || `This game has no ${what}.`)}</div></div>`; return; }
  const redraw = () => tabAccess(s, el, which);
  const send = (body) => api(`/api/i/${s.id}/access/${which}`, body);
  // A whitelist that's off shows only the button to turn it on. Nothing is turned on by itself.
  if (which === 'whitelist' && a.on === false) {
    el.innerHTML = `<div class="card"><div class="row between"><div><b>The whitelist is off</b><div class="muted small" style="margin-top:4px">Anyone can join right now. Turn it on to let in only the players you pick.</div>
      ${a.note ? `<div class="muted small" style="margin-top:4px">${esc(a.note)}</div>` : ''}</div><button class="btn primary" id="wlOn">Turn on whitelist</button></div></div>`;
    $('#wlOn').onclick = act(async () => {
      if (!await ask(`Turn on the whitelist for ${s.name}?\n\nOnly players on the list will be able to join.${stateOf(s.id) !== 'stopped' ? ' Players who are on now and not on the list may be kicked.' : ''}`, { yes: 'Turn on' })) return '';
      await send({ action: 'on' }); await redraw(); return 'Whitelist on. Add the players who can join.';
    }, (m) => m || 'Nothing was changed.');
    return;
  }
  const extra = a.extra;
  el.innerHTML = `<div class="card">
      ${which === 'whitelist' ? `<div class="row between" style="margin-bottom:8px"><div><b>Whitelist is on</b><span class="muted small"> · only these players can join</span></div>${a.setOn ? '<button class="btn sm" id="wlOff">Turn off whitelist</button>' : ''}</div>` : ''}
      ${a.note ? `<div class="muted small" style="margin-bottom:10px">${esc(a.note)}</div>` : ''}
      ${a.hint ? `<form id="acF" class="row" style="gap:8px;flex-wrap:wrap"><input id="acW" placeholder="${esc(a.hint)}" style="width:320px" autocomplete="off">
        ${extra ? `<input id="acX" placeholder="${esc(extra.label)}" title="${esc(extra.help || '')}" style="width:200px" autocomplete="off">` : ''}
        <button class="btn ${which === 'bans' ? 'danger' : 'primary'}">${which === 'bans' ? 'Ban' : 'Add'}</button></form>` : ''}
      ${a.error ? `<div class="banner" style="margin-top:10px">Couldn't read the ${what}: ${esc(a.error)}</div>` : ''}
    </div>
    <div class="card" style="padding:4px 10px;margin-top:12px"><table><thead><tr><th>${which === 'bans' ? 'Banned' : 'Player'} (${a.list.length})</th><th></th></tr></thead><tbody>
    ${a.list.map((p, i) => `<tr><td><b>${p.url ? `<a href="${esc(p.url)}" target="_blank">${esc(p.name)}</a>` : esc(p.name)}</b>${p.detail ? `<div class="muted small">${esc(p.detail)}</div>` : ''}</td>
      <td style="text-align:right"><button class="btn sm" data-acr="${i}">${which === 'bans' ? 'Unban' : 'Remove'}</button></td></tr>`).join('') || `<tr><td class="muted" colspan="2">${which === 'bans' ? 'No one is banned.' : 'No one is on the whitelist yet.'}</td></tr>`}
    </tbody></table></div>`;
  if ($('#wlOff')) $('#wlOff').onclick = act(async () => {
    if (!await ask(`Turn off the whitelist for ${s.name}?\n\nAnyone will be able to join again. The list is kept.`, { yes: 'Turn off' })) return '';
    await send({ action: 'off' }); await redraw(); return 'Whitelist off. Anyone can join.';
  }, (m) => m || 'Nothing was changed.');
  if ($('#acF')) $('#acF').onsubmit = act(async (e) => {
    e.preventDefault(); const who = $('#acW').value.trim(); if (!who) throw new Error(`Type ${a.hint.replace(/^[A-Z]/, (c) => c.toLowerCase())} first.`);
    if (which === 'bans' && !await ask(`Ban ${who}?`, { yes: 'Ban', danger: true })) return '';
    await send({ action: 'add', who, ...(extra ? { [extra.key]: $('#acX').value } : {}) }); await redraw();
    return which === 'bans' ? `${who} is banned.` : `${who} can join.`;
  }, (m) => m);
  $$('[data-acr]', el).forEach((b) => b.onclick = act(async () => {
    const p = a.list[Number(b.dataset.acr)];
    if (!await ask(which === 'bans' ? `Unban ${p.name}?\n\nThey'll be able to join again.` : `Remove ${p.name} from the whitelist?\n\nThey won't be able to join while the whitelist is on.`, { yes: which === 'bans' ? 'Unban' : 'Remove' })) return '';
    await send({ action: 'remove', id: p.id, name: p.name }); await redraw(); return which === 'bans' ? `${p.name} is unbanned.` : `${p.name} was removed.`;
  }, (m) => m));
}

async function tabOnline(s, el) {
  el.innerHTML = `<div class="row between" style="margin-bottom:12px"><form id="bc" class="row"><input id="bcI" placeholder="Message to everyone" style="width:340px"><button class="btn">Broadcast</button></form><button class="btn" id="pr">Refresh</button></div><div id="se"></div>
    <div class="card" style="padding:4px 10px"><table><thead><tr><th>Player</th><th></th><th></th></tr></thead><tbody id="pl"><tr><td class="muted">Loading…</td></tr></tbody></table></div>`;
  let ed = null; // stat editor state (Palworld)
  const drawEditorSwitch = async () => {
    ed = s.playerStats ? await api(`/api/i/${s.id}/player-stats`).catch(() => null) : null;
    const box = $('#se'); if (!box || !ed || (ed.on && stateOf(s.id) === 'running') || (ed.enabled && stateOf(s.id) === 'stopped')) { if (box) box.innerHTML = ''; return; }
    const live = stateOf(s.id) !== 'stopped';
    box.innerHTML = `<div class="card row between" style="margin-bottom:12px"><div><b>Edit players' stats</b><div class="muted small">${ed.enabled ? 'Restart the server to finish turning this on.' : 'Change health, stamina, attack, carry weight and work speed for one player. BSSU backs up the world and adds the UE4SS mod loader. Players install nothing.'}${live ? ' Restarting disconnects everyone for a moment.' : ''}</div></div><button class="btn primary" id="seOn">${live ? (ed.enabled ? 'Restart now' : 'Turn on & restart') : 'Turn on'}</button></div>`;
    $('#seOn').onclick = act(async () => {
      if (live && !await confirmPower(s, 'restart')) return 'Nothing was changed.';
      if (!ed.enabled) await api(`/api/i/${s.id}/settings`, { 'tweak.playerEditor': true });
      if (live) await api(`/api/i/${s.id}/restart`, {});
      await drawEditorSwitch(); return live ? 'Restarting with stat editing on.' : 'On. It works the next time the server starts.';
    }, (m) => m);
  };
  const editStats = async (p, btn) => {
    const open = $('#edRow'); if (open) { const same = open.dataset.id === p.id; open.remove(); if (same) return; }
    const who = { uid: p.uid, name: p.name };
    const now = await api(`/api/i/${s.id}/player-stats/get`, who);
    const tr = document.createElement('tr'); tr.id = 'edRow'; tr.dataset.id = p.id;
    tr.innerHTML = `<td colspan="3"><div class="muted small" style="margin:4px 0 8px">Stat points for <b>${esc(p.name)}</b> (level ${now.level}). Changes apply right away and are saved with the character.</div>
      ${ed.fields.map((f) => `<div class="setrow"><label>${esc(f.label)}</label><div><input type="number" step="1" min="${f.min}" max="${f.max}" data-st="${f.key}" value="${now[f.key]}"><div class="small muted" data-sn="${f.key}" style="margin-top:4px"></div></div></div>`).join('')}
      <div class="small" id="edTotal" style="margin-top:10px"></div>
      <div class="row" style="margin:10px 0"><button class="btn primary" id="edSave">Save</button><button class="btn" id="edClose">Close</button></div></td>`;
    btn.closest('tr').after(tr);
    // Any amount can be set, with or without the points. Going over what the level gives asks first.
    const before = () => ed.fields.reduce((n, f) => n + (now[f.key] || 0), 0);
    const total = () => $$('[data-st]', tr).reduce((n, i) => n + (Number(i.value) || 0), 0);
    const showTotal = () => { const over = total() > now.earned; $('#edTotal').textContent = `${total()} points in total. Level ${now.level} normally gives ${now.earned}.${over ? ` That's ${total() - now.earned} over.` : ''}`; $('#edTotal').style.color = over ? 'var(--warn)' : 'var(--muted)'; };
    tr.addEventListener('input', showTotal); showTotal();
    $$('[data-st]', tr).forEach((i) => {
      const f = ed.fields.find((x) => x.key === i.dataset.st); const n = $$('[data-sn]', tr).find((x) => x.dataset.sn === f.key);
      const show = () => { const [level, text] = rangeNote(f, i.value); n.textContent = (f.per && i.value !== '' ? `About +${(Number(i.value) * f.per).toLocaleString()} ${f.unit}. ` : '') + text; n.style.color = level ? `var(--${level})` : ''; };
      i.addEventListener('input', show); show();
    });
    $('#edClose').onclick = () => tr.remove();
    $('#edSave').onclick = act(async () => {
      const values = {}; $$('[data-st]', tr).forEach((i) => { if (i.value !== String(now[i.dataset.st])) values[i.dataset.st] = i.value === '' ? '' : Number(i.value); });
      if (!Object.keys(values).length) return 'Nothing to change.';
      if (total() > now.earned && total() > before() && !await ask(`Give ${p.name} extra points?\n\nThey would have ${total()} stat points, but level ${now.level} normally gives ${now.earned}. That's ${total() - now.earned} more than they earned.`, { yes: 'Give them' })) return 'Not saved.';
      Object.assign(now, await api(`/api/i/${s.id}/player-stats/set`, { ...who, values })); showTotal(); return 'Stats saved';
    }, (m) => m);
  };
  const load = async () => {
    await drawEditorSwitch(); if (!$('#pl')) return;
    if (stateOf(s.id) !== 'running') { $('#pl').innerHTML = '<tr><td class="muted" colspan="3">The server isn\'t running.</td></tr>'; return; }
    const ps = await api(`/api/i/${s.id}/players`).catch((e) => { toast(e.message, true); return []; });
    if (!$('#pl')) return;
    $('#pl').innerHTML = ps.map((p) => `<tr><td><b>${esc(p.name)}</b>${p.id !== p.name ? `<div class="muted small">${esc(p.id)}</div>` : ''}</td><td class="muted small">${esc(p.detail || [p.ping != null ? `Ping ${p.ping}` : '', p.steamId].filter(Boolean).join(' · '))}</td>
      <td style="text-align:right;white-space:nowrap">${(s.playerActions || []).map((a) => `<button class="btn sm" data-pa="${esc(a.cmd.replace('{id}', p.id))}">${esc(a.label)}</button> `).join('')}
      ${ed && ed.on ? `<button class="btn sm" data-edit="${esc(p.id)}">Edit stats</button>` : ''} <button class="btn sm" data-kick="${esc(p.id)}">Kick</button>${s.canBan === false ? '' : ` <button class="btn sm danger" data-ban="${esc(p.id)}">Ban</button>`}</td></tr>`).join('') || '<tr><td class="muted" colspan="3">No one is online.</td></tr>';
    $$('[data-edit]').forEach((b) => b.onclick = act(() => editStats(ps.find((p) => p.id === b.dataset.edit), b)));
    $$('[data-kick]').forEach((b) => b.onclick = act(async () => { await api(`/api/i/${s.id}/kick`, { id: b.dataset.kick }); setTimeout(load, 1500); }, 'Kicked'));
    $$('[data-ban]').forEach((b) => b.onclick = act(async () => { if (!await ask(`Ban ${b.dataset.ban}?`, { yes: 'Ban', danger: true })) return; await api(`/api/i/${s.id}/ban`, { id: b.dataset.ban, name: (ps.find((p) => p.id === b.dataset.ban) || {}).name }); setTimeout(load, 1500); toast('Banned'); }));
    $$('[data-pa]').forEach((b) => b.onclick = act(() => api(`/api/i/${s.id}/command`, { command: b.dataset.pa }), 'Done'));
  };
  $('#pr').onclick = load;
  $('#bc').onsubmit = act(async (e) => { e.preventDefault(); await api(`/api/i/${s.id}/broadcast`, { message: $('#bcI').value }); $('#bcI').value = ''; }, 'Sent');
  load();
}

// ---- files
async function tabFiles(s, el, rel = '') {
  const r = await api(`/api/i/${s.id}/files?path=${encodeURIComponent(rel)}`);
  if (r.file) return openFile(s, r);
  const parts = r.path ? r.path.split(/[\\/]/) : [];
  el.innerHTML = `<div class="row between" style="margin-bottom:10px"><div class="small"><a href="#" data-fp="">${esc(s.name)}</a>${parts.map((p, i) => ` / <a href="#" data-fp="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`).join('')}</div>
    <div class="row"><span class="muted small">Click a text file to edit it.</span><button class="btn" id="openDir" title="Open this folder in File Explorer">Open folder</button></div></div>
    <div class="card" style="padding:4px 10px"><table class="files"><tbody>
    ${parts.length ? `<tr><td colspan="3"><a href="#" data-fp="${esc(parts.slice(0, -1).join('/'))}">⬑ ..</a></td></tr>` : ''}
    ${r.entries.map((e) => `<tr><td>${e.dir ? '📁' : e.text ? '📝' : '📄'} ${e.dir || e.text ? `<a href="#" data-fp="${esc((r.path ? r.path + '/' : '') + e.name)}">${esc(e.name)}</a>` : `<span class="muted">${esc(e.name)}</span>`}</td>
      <td class="muted small">${e.dir ? '' : fmtBytes(e.size)}</td><td class="muted small">${fmtDate(e.mtime)}</td></tr>`).join('') || '<tr><td class="muted">Empty folder</td></tr>'}
    </tbody></table></div>`;
  $('#openDir').onclick = act(() => api(`/api/i/${s.id}/open-folder`, { path: r.path || '' }), 'Opened in File Explorer');
  $$('[data-fp]').forEach((a) => a.onclick = act((e) => { e.preventDefault(); return tabFiles(s, el, a.dataset.fp); }));
}
function openFile(s, f) {
  const dlg = $('#dlg');
  $('#dlgBody').innerHTML = `<div class="dlghead"><b>${esc(f.path)}</b><div class="row"><button class="btn primary" id="fs">Save</button><button class="btn" id="fx">Close</button></div></div>
    <div class="dlgbody"><textarea class="editor" id="ft" spellcheck="false"></textarea></div>`;
  $('#ft').value = f.content; dlg.showModal();
  $('#fx').onclick = () => dlg.close();
  $('#fs').onclick = act(async () => { await api(`/api/i/${s.id}/files`, { path: f.path, content: $('#ft').value }); restartHint(s); }, 'Saved');
}

// ---- backups
async function tabBackups(s, el) {
  const list = await api(`/api/i/${s.id}/backups`);
  el.innerHTML = `<div class="row between" style="margin-bottom:12px"><span class="muted small">A backup of the active world is made every time the server starts (if turned on in Options). Keeps the newest ${s.keepBackups || 20}.</span><button class="btn primary" id="bk">Back up now</button></div>
    <div class="card" style="padding:4px 10px"><table><thead><tr><th>Backup</th><th>Size</th><th></th></tr></thead><tbody>
    ${list.map((b) => `<tr><td>${esc(b.name)}</td><td>${fmtBytes(b.size)}</td><td style="text-align:right"><button class="btn sm" data-rs="${esc(b.name)}">Restore</button></td></tr>`).join('') || '<tr><td class="muted" colspan="3">No backups yet.</td></tr>'}
    </tbody></table></div>`;
  $('#bk').onclick = act(async () => { await api(`/api/i/${s.id}/backup`, {}); tabBackups(s, el); }, 'Backup created');
  $$('[data-rs]').forEach((b) => b.onclick = act(async () => { if (!await ask('Go back to this backup?\n\nIt replaces the current world. The current world is backed up first.', { yes: 'Restore' })) return; await api(`/api/i/${s.id}/backup/restore`, { name: b.dataset.rs }); tabBackups(s, el); toast('Restored'); }));
}

// ---- options
async function tabOptions(s, el) {
  const o = await api(`/api/i/${s.id}/options`);
  const g = S.games.find((x) => x.id === s.game);
  const F = [['name', 'Server name', 'text'], ['port', `Port (${s.protocol})`, 'num'], ['maxPlayers', `Max players (up to ${g.maxPlayersLimit})`, 'num'],
    ['autoStart', 'Start when my PC boots', 'bool'], ['autoRestart', 'Restart automatically if it crashes', 'bool'], ['backupOnStart', 'Back up the world every time it starts', 'bool'], ['keepBackups', 'Backups to keep', 'num']];
  if (g.defaults.updateOnStart !== undefined) F.push(['updateOnStart', `Get ${g.name} updates from Steam every time it starts`, 'bool']);
  if (g.defaults.memoryMB) F.push(['memoryMB', 'Memory (MB of RAM)', 'num']);
  if (s.game === 'minecraft') F.push(['jvmArgs', 'Extra Java arguments', 'text'], ['eulaAccepted', 'I agree to the Minecraft EULA (aka.ms/MinecraftEULA)', 'bool']);
  if (['palworld', 'cs2', 'gmod', 'tf2', 'rust'].includes(s.game)) F.push(['launchArgs', 'Extra launch arguments', 'text']);
  el.innerHTML = `<div class="card">${F.map(([k, l, t]) => `<div class="setrow"><label>${esc(l)}</label><div>${t === 'bool' ? `<input type="checkbox" class="toggle" data-o="${k}" data-type="bool" ${o[k] ? 'checked' : ''}>` : `<input type="${t === 'num' ? 'number' : 'text'}" data-o="${k}" data-type="${t}" value="${esc(o[k] ?? '')}">`}</div></div>`).join('')}${g.gameFolder ? `<div class="setrow"><label>${esc(g.gameFolder.label)}</label><div>${folderField(g)}</div></div>` : ''}</div>
    <div class="row between" style="margin-top:12px"><button class="btn primary" id="os">Save options</button><button class="btn danger" id="del">Remove server…</button></div>
    <p class="muted small" style="margin-top:14px">Files: <code>${esc(o.dir)}</code></p>`;
  const folder = wireFolder(g);
  $('#os').onclick = act(async () => {
    await folder.save();
    const b = {}; $$('[data-o]').forEach((i) => b[i.dataset.o] = i.dataset.type === 'bool' ? i.checked : i.dataset.type === 'num' ? Number(i.value) : i.value);
    await api(`/api/i/${s.id}/options`, b); await refreshInstances(); render();
  }, 'Saved. Port/player/memory changes apply on next start.');
  $('#del').onclick = act(() => deleteServer(s));
}

// ---------------------------------------------------------------- hub settings
async function renderHubSettings() {
  S.hub = await api('/api/hub');
  main.innerHTML = `<div class="crumbs"><a href="#/">Games</a> › Hub settings</div><h1>Hub settings</h1>
    <div class="card" style="margin-top:16px" id="startCard"></div>
    <div class="card" style="margin-top:14px" id="themeCard"></div>
    <div class="card" style="margin-top:14px" id="netCard"></div>
    <div class="card" style="margin-top:14px"><h3>CurseForge API key</h3>
      <p class="muted small">Needed to search and install from CurseForge (mods and Bukkit plugins). It's free: sign in at <a href="https://console.curseforge.com/" target="_blank">console.curseforge.com</a> → API keys, copy the key, paste it here. It stays on this PC.</p>
      <form class="row" id="cfF"><input id="cfK" type="password" placeholder="${S.hub.hasCurseforgeKey ? 'Saved (' + esc(S.hub.curseforgeKey) + ') — paste to replace' : 'Paste your API key'}" style="width:360px" autocomplete="off"><button class="btn primary">Save key</button></form></div>
    <div class="card" style="margin-top:14px"><div class="row between"><h3>About</h3><button class="btn sm" id="updCheck">Check for updates</button></div><div class="muted small" style="line-height:1.7">
      Version: <span id="updVer">…</span><br>
      <label class="row" style="margin:4px 0"><input type="checkbox" class="toggle" id="updAsk" ${S.hub.updatePrompt === 'never' ? '' : 'checked'}> Ask me when there's an update</label>
      Folder: <code>${esc(S.hub.root)}</code> · Servers in <code>servers\\</code>, backups in <code>backups\\</code><br>
      Startup options are in the Startup section above.<br>
      For how it all works, see <code>${esc(S.hub.root)}\\HANDOFF.md</code>.</div></div>`;
  drawNetwork($('#netCard'));
  drawAppearance($('#themeCard'));
  drawStartup($('#startCard'));
  api('/api/update').then((u) => { if (!$('#updVer')) return; $('#updVer').textContent = u.version; $('#updCheck').hidden = !u.canCheck; }).catch(() => {});
  $('#updCheck').onclick = checkUpdate;
  $('#updAsk').onchange = act(async (e) => { const v = e.target.checked ? 'ask' : 'never'; await api('/api/hub', { updatePrompt: v }); S.hub.updatePrompt = v; }, 'Saved');
  $('#cfF').onsubmit = act(async (e) => { e.preventDefault(); await api('/api/hub', { curseforgeKey: $('#cfK').value }); $('#cfK').value = ''; renderHubSettings(); }, 'Key saved');
}

// ---------------------------------------------------------------- startup: BSSU at Windows login + which servers start with it
async function drawStartup(box) {
  const st = await api('/api/startup');
  box.innerHTML = `<h3 style="margin-top:0">Startup</h3>
    <label class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)"><span><b>Start BSSU when Windows starts</b><br><span class="muted small">Runs quietly in the background after you log in, so servers can come up without opening the app.</span></span>
      <input type="checkbox" class="toggle" id="suHub" ${st.hubAtLogin ? 'checked' : ''}></label>
    <div class="muted small" style="margin:12px 0 6px">Servers that start when your PC starts (opening or refreshing the app never starts them):</div>
    ${st.servers.map((s) => `<label class="row between" style="padding:6px 0"><span class="row">${gicon(s.game)} ${esc(s.name)}</span><input type="checkbox" class="toggle" data-su="${s.id}" ${s.autoStart ? 'checked' : ''}></label>`).join('') || '<div class="muted small">No servers yet.</div>'}
    ${!st.hubAtLogin && st.servers.some((s) => s.autoStart) ? '<div class="banner" style="margin-top:10px">Some servers are set to start on startup, but BSSU itself is off, so they won\'t start with your PC. Turn on the switch above.</div>' : ''}`;
  $('#suHub', box).onchange = act(async (e) => { await api('/api/startup', { hubAtLogin: e.target.checked }); drawStartup(box); }, 'Startup setting saved');
  $$('[data-su]', box).forEach((c) => c.onchange = act(async () => { await api('/api/startup', { servers: { [c.dataset.su]: c.checked } }); await refreshInstances(); drawStartup(box); }, 'Saved'));
}

// ---------------------------------------------------------------- appearance: preset themes + every colour customisable
function drawAppearance(box) {
  const saved = S.hub.theme || { preset: 'default', vars: {}, radius: 10, fontSize: 14, icons: 'real' };
  let th = JSON.parse(JSON.stringify(saved));
  // Every change saves by itself (short delay so dragging a colour/slider doesn't spam the server).
  let saveTimer = null;
  const autosave = () => {
    const st = $('#thState', box); if (st) st.textContent = 'Saving…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await api('/api/hub', { theme: th }); S.hub.theme = JSON.parse(JSON.stringify(th)); applyTheme(th, true); const s2 = $('#thState', box); if (s2) s2.textContent = '✓ Saved'; }
      catch (e) { const s2 = $('#thState', box); if (s2) s2.textContent = 'Not saved: ' + e.message; }
    }, 400);
  };
  const draw = () => {
    const v = themeVars(th);
    box.innerHTML = `<div class="row between"><h3 style="margin:0">Appearance</h3><div class="row"><span class="muted small" id="thState">✓ Saved</span><button class="btn" id="thReset">Reset to default</button></div></div>
      <p class="muted small">Pick a theme, then change any colour you like. Every change is saved automatically.</p>
      <div class="presets">${Object.entries(PRESETS).map(([id, p]) => { const pv = { ...BASE, ...p.vars };
        return `<button class="preset ${th.preset === id && !Object.keys(th.vars).length ? 'on' : ''}" data-preset="${id}"><div class="sw">${['--bg', '--panel', '--panel3', '--accent', '--good'].map((k) => `<i style="background:${pv[k]}"></i>`).join('')}</div>${esc(p.name)}</button>`; }).join('')}</div>
      <h3 style="margin-top:18px">Colours ${Object.keys(th.vars).length ? '<span class="tag">customised</span>' : ''}</h3>
      <div class="colors">${THEME_KEYS.map(([k, label]) => `<label><input type="color" data-var="${k}" value="${v[k].length === 4 ? '#' + v[k].slice(1).split('').map((c) => c + c).join('') : v[k].slice(0, 7)}">${esc(label)}</label>`).join('')}</div>
      <div class="form" style="margin-top:14px">
        <label>Corner roundness <input type="range" id="thR" min="0" max="20" value="${th.radius}"></label>
        <label>Text size <input type="range" id="thF" min="12" max="18" value="${th.fontSize}"></label>
        <label>Game icons<select id="thI"><option value="real" ${th.icons !== 'letters' ? 'selected' : ''}>Real game icons</option><option value="letters" ${th.icons === 'letters' ? 'selected' : ''}>Coloured letters</option></select></label>
      </div>`;
    $$('[data-preset]', box).forEach((b) => b.onclick = () => { th.preset = b.dataset.preset; th.vars = {}; applyTheme(th); draw(); autosave(); });
    $$('[data-var]', box).forEach((inp) => inp.oninput = () => { th.vars[inp.dataset.var] = inp.value; applyTheme(th); autosave(); });
    $$('[data-var]', box).forEach((inp) => inp.onchange = () => draw());
    $('#thR', box).oninput = (e) => { th.radius = Number(e.target.value); applyTheme(th); autosave(); };
    $('#thF', box).oninput = (e) => { th.fontSize = Number(e.target.value); applyTheme(th); autosave(); };
    $('#thI', box).onchange = (e) => { th.icons = e.target.value; S.hub.theme = th; renderTree(); autosave(); };
    $('#thReset', box).onclick = act(async () => { th = { preset: 'default', vars: {}, radius: 10, fontSize: 14, icons: 'real' }; await api('/api/hub', { theme: null }); S.hub.theme = null; applyTheme(null, true); draw(); renderTree(); }, 'Back to the default theme');
  };
  draw();
}

// First run (fresh install on a friend's PC): ask how people will connect.
function renderWelcome() {
  main.innerHTML = `<h1>Welcome to Brody's Server Setter Upper</h1><p class="muted">One quick question before you make your first server. You can change this any time in Hub settings.</p>
    <div class="card" style="margin-top:16px"><h3 style="margin-top:0">Which game will you host first?</h3><div class="row" id="wGame"></div><div class="muted small" style="margin-top:8px">Nothing is downloaded until you create a server. You can add any other game later.</div></div>
    <div class="card" style="margin-top:14px" id="wNet"></div>
    <div class="row" style="margin-top:14px"><button class="btn" id="wSkip">Skip for now</button></div>`;
  api('/api/hub', { setupDone: true }).then(() => { S.hub.setupDone = true; });
  drawPortPicker($('#wGame'), (p) => { const f = $('#fwdP'); if (f && !f.dataset.typed) f.value = p; });
  drawNetwork($('#wNet'), true);
  $('#wSkip').onclick = () => { location.hash = '#/'; render(); };
}

// ---------------------------------------------------------------- network: port forwarding / playit.gg / LAN
// Pick one game, then its port. Saved as the port new servers of that game start with.
function drawPortPicker(box, changed) {
  const g = gameInfo(S.portGame = S.portGame || S.games[0].id);
  box.innerHTML = `<select data-pgame>${S.games.map((x) => `<option value="${x.id}" ${x.id === g.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>${gicon(g.id)}
    <label class="row small" style="gap:6px">Port (${esc(g.protocol)}) <input type="number" min="1" max="65535" data-gport value="${g.defaultPort}" style="width:110px"></label>
    <span class="muted small">Standard is ${g.standardPort}${g.extraPorts ? `. It also uses the next port (${g.defaultPort + 1})` : ''}</span>`;
  $('[data-pgame]', box).onchange = (e) => { S.portGame = e.target.value; drawPortPicker(box, changed); };
  $('[data-gport]', box).onchange = act(async (e) => {
    const p = Number(e.target.value); if (!(p > 0 && p < 65536)) { e.target.value = g.defaultPort; throw new Error("That isn't a valid port (1-65535)."); }
    await api('/api/hub', { defaultPorts: { [g.id]: p } }); S.games = await api('/api/games'); drawPortPicker(box, changed); return `New ${g.name} servers start on port ${p}.`;
  }, (m) => m);
  if (changed) changed(g.defaultPort);
}
async function drawNetwork(box, welcome) {
  const h = S.hub; const net = h.network || 'portforward';
  // Prefer real home-network addresses (192.168.x / 10.x / 172.16-31.x) over VPN adapters like Radmin/Hamachi.
  const lan = [...(h.lanIps || [])].sort((a, b) => (/^192\.168\./.test(b) - /^192\.168\./.test(a)) || (/^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(b) - /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)));
  const ports = [...new Set(S.instances.map((i) => i.port))];
  box.innerHTML = `<h3 style="margin-top:0">${welcome ? 'How will friends join?' : 'Network — how friends join'}</h3>
    <div class="netopts">
      <label class="netopt ${net === 'portforward' ? 'on' : ''}"><input type="radio" name="net" value="portforward" ${net === 'portforward' ? 'checked' : ''}><b>My ports are forwarded</b><span class="muted small">You set up port forwarding on your router. Friends join with your public IP and the port.</span></label>
      <label class="netopt ${net === 'playit' ? 'on' : ''}"><input type="radio" name="net" value="playit" ${net === 'playit' ? 'checked' : ''}><b>No port forwarding — use playit.gg</b><span class="muted small">Free tunnel service. Friends get an address like <code>name.gl.joinmc.link</code>. No router setup needed.</span></label>
      <label class="netopt ${net === 'lan' ? 'on' : ''}"><input type="radio" name="net" value="lan" ${net === 'lan' ? 'checked' : ''}><b>Home network only</b><span class="muted small">Only people on your Wi-Fi/LAN can join.</span></label>
    </div>
    <div id="netDetail" style="margin-top:14px"></div>
    ${S.instances.length ? `<h3 style="margin-top:18px">Ports <span class="muted small" style="font-weight:400">— every port can be changed; type a new number and click Save ports</span></h3>
    <table class="tbl porttbl"><thead><tr><th>Server</th><th>Protocol</th><th>Port</th></tr></thead><tbody>
      ${S.instances.map((i) => `<tr><td>${gicon(i.game)} ${esc(i.name)}</td><td>${esc(i.protocol || '')}</td><td><input type="number" min="1" max="65535" data-iport="${i.id}" value="${i.port}" style="width:110px"></td></tr>`).join('')}
    </tbody></table>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="portsSave">Save ports</button><span class="muted small">A running server uses its new port after a restart. Remember to forward/allow the new port too.</span></div>` : ''}
    ${welcome ? '' : '<h3 style="margin-top:18px">Port for new servers <span class="muted small" style="font-weight:400">— pick a game, then its port</span></h3><div class="row" id="gPorts"></div>'}`;
  if (!welcome) drawPortPicker($('#gPorts', box));
  if ($('#portsSave', box)) $('#portsSave', box).onclick = act(async () => {
    const changed = [];
    for (const inp of $$('[data-iport]', box)) {
      const inst = S.instances.find((i) => i.id === inp.dataset.iport); const p = Number(inp.value);
      if (!(p > 0 && p < 65536)) throw new Error(`"${inp.value}" isn't a valid port (1-65535).`);
      if (p !== inst.port) { await api(`/api/i/${inst.id}/options`, { port: p }); changed.push(`${inst.name} → ${p}`); }
    }
    await refreshInstances(); drawNetwork(box, welcome);
    toast(changed.length ? `Ports saved: ${changed.join(', ')}. Restart those servers to apply.` : 'Ports saved.');
  });
  const detail = $('#netDetail', box);
  const save = (b) => api('/api/hub', b).then(async () => { S.hub = await api('/api/hub'); });
  $$('input[name=net]', box).forEach((r) => r.onchange = act(async () => { await save({ network: r.value }); drawNetwork(box, welcome); }));
  if (net === 'portforward') {
    detail.innerHTML = `<div class="form"><label>Which ports did you forward? (comma-separated)<input id="fwdP" value="${esc((h.forwardedPorts || []).join(', ') || ports.join(', ') || (welcome ? gameInfo(S.portGame).defaultPort : ''))}" placeholder="25565, 7777"></label></div>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="fwdS">Save forwarded ports</button><button class="btn" id="pubIp">Show my public IP</button><span id="pubOut" class="muted small"></span></div>
      <p class="muted small">Forward ${S.instances.length ? "each server's port (listed below — you can change any of them)" : 'that port'} to <code>${esc(lan[0] || 'this PC')}</code>.</p>`;
    $('#fwdP', detail).oninput = (e) => { e.target.dataset.typed = '1'; };
    $('#fwdS', detail).onclick = act(async () => { await save({ forwardedPorts: $('#fwdP', detail).value.split(/[\s,]+/).filter(Boolean) }); if (welcome) location.hash = '#/'; }, 'Ports saved');
    // No-IP: a free hostname (like myserver.ddns.net) that follows your home IP when it changes.
    detail.insertAdjacentHTML('beforeend', `<div class="card" style="margin-top:12px;background:transparent"><h3 style="margin-top:0">No-IP hostname <span class="muted small" style="font-weight:400">(optional)</span></h3>
      <p class="muted small" style="margin-top:0">Home IPs change. With a free <a href="https://www.noip.com/sign-up" target="_blank">No-IP</a> hostname, friends always use the same address, e.g. <code>myserver.ddns.net:25565</code>. Make the hostname on noip.com, then enter it here. The hub keeps it pointed at your IP (checks every 5 minutes). Tip: on noip.com you can create a <b>DDNS Key</b> for the hostname and use that instead of your account password.</p>
      <div class="form"><label>Hostname<input id="niH" placeholder="myserver.ddns.net"></label><label>No-IP username / DDNS key username<input id="niU" autocomplete="off"></label>
        <label>Password / DDNS key password<input id="niP" type="password" autocomplete="off"></label><label class="inline">Keep it updated<input type="checkbox" class="toggle" id="niE"></label></div>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="niS">Save & update now</button><span id="niStat" class="small"></span></div></div>`);
    const niDraw = (n) => {
      $('#niH', detail).value = n.hostname; $('#niU', detail).value = n.username; $('#niE', detail).checked = n.enabled;
      $('#niP', detail).placeholder = n.hasPassword ? 'Saved — type to replace' : '';
      $('#niStat', detail).innerHTML = n.error ? `<span style="color:var(--bad,#e5534b)">${esc(n.error)}</span>` : n.ip ? `<span class="pill running">${esc(n.hostname)} → ${esc(n.ip)}</span>` : n.enabled ? '<span class="muted">Not updated yet</span>' : '';
      S.hub.noipHost = n.enabled && !n.error ? n.hostname : '';
    };
    api('/api/noip').then(niDraw).catch(() => {});
    $('#niS', detail).onclick = act(async () => {
      const n = await api('/api/noip', { hostname: $('#niH', detail).value, username: $('#niU', detail).value, password: $('#niP', detail).value, enabled: $('#niE', detail).checked });
      $('#niP', detail).value = ''; niDraw(n); if (n.error) throw new Error(n.error);
    }, 'No-IP saved');
    $('#pubIp', detail).onclick = act(async () => { const r = await api('/api/public-ip'); S.hub.publicIp = r.ip; $('#pubOut', detail).innerHTML = `Friends connect to <code>${esc(r.ip)}:&lt;port&gt;</code>`; });
  } else if (net === 'playit') {
    const draw = async () => {
      const p = await api('/api/playit');
      const badge = { running: '<span class="pill running">Tunnel running</span>', stopped: '<span class="pill stopped">Stopped</span>', claiming: '<span class="pill starting">Waiting for you to approve…</span>', 'not-setup': '<span class="pill stopped">Not set up</span>' }[p.status] || p.status;
      detail.innerHTML = `<div class="row">${badge}<span style="flex:1"></span>
          ${p.status === 'not-setup' ? '<button class="btn primary" id="plSet">Set up playit.gg</button>' : ''}
          ${p.status === 'stopped' ? '<button class="btn primary" id="plStart">Start tunnel</button>' : ''}
          ${p.status === 'running' ? '<button class="btn" id="plStop">Stop tunnel</button>' : ''}
          ${p.status !== 'not-setup' ? '<button class="btn danger" id="plReset">Remove</button>' : ''}</div>
        ${p.error ? `<div class="banner" style="margin-top:10px">${esc(p.error)}</div>` : ''}
        ${p.claimUrl ? `<div class="banner info" style="margin-top:10px"><b>Step 1:</b> open <a href="${esc(p.claimUrl)}" target="_blank">${esc(p.claimUrl)}</a>, sign in or make a free playit.gg account and approve this agent. This page updates by itself.</div>` : ''}
        ${p.status === 'running' ? `<div class="banner info" style="margin-top:10px"><b>Next:</b> on <a href="https://playit.gg/account/tunnels" target="_blank">playit.gg → Tunnels</a> click <b>Add tunnel</b> for each server: ${S.instances.map((i) => `${esc(i.name)} → ${i.game === 'minecraft' ? 'type "Minecraft Java"' : i.protocol}, local port ${portsOf(i).join(' and ')}`).join('; ') || 'pick its protocol and port'}. Give friends the address playit shows.</div>` : ''}
        <details style="margin-top:10px"><summary class="muted small">Tunnel log</summary><pre class="mini-log">${esc(p.log.map((l) => l.line).join('\n'))}</pre></details>`;
      const b = (id, url, msg) => { const el = $(id, detail); if (el) el.onclick = act(async () => { await api(url, {}); draw(); }, msg); };
      b('#plSet', '/api/playit/setup'); b('#plStart', '/api/playit/start', 'Tunnel started'); b('#plStop', '/api/playit/stop', 'Tunnel stopped');
      const r = $('#plReset', detail); if (r) r.onclick = act(async () => { if (!await ask('Remove the playit.gg agent from this PC?\n\nYou can set it up again later.', { yes: 'Remove', danger: true })) return; await api('/api/playit/reset', {}); draw(); });
      if (p.status === 'claiming' && box.isConnected) setTimeout(draw, 3000);
    };
    draw();
  } else {
    detail.innerHTML = `<p class="muted small">Friends on your network join with ${lan.map((ip) => `<code>${ip}:&lt;port&gt;</code>`).join(' ')}.</p>`;
  }
  if (welcome && net !== 'portforward') detail.insertAdjacentHTML('beforeend', '<div class="row" style="margin-top:14px"><a class="btn primary" href="#/">Done — go to my games</a></div>');
}

// ---------------------------------------------------------------- boot
(async () => {
  try { await loadAll(); api('/api/noip').then((n) => { S.hub.noipHost = n.enabled && !n.error ? n.hostname : ''; }).catch(() => {}); } catch (e) { main.innerHTML = `<div class="banner">Can't reach the hub: ${esc(e.message)}</div>`; }
  connect();
  try { await render(); } finally { try { if (window.chrome && chrome.webview) chrome.webview.postMessage('ready'); } catch {} } // the app's startup screen goes away
})();
