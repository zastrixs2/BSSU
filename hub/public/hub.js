// Brody's Server Setter Upper (BSSU) UI. Plain JS, hash routing:  #/  ->  #/g/<game>  ->  #/s/<server>/<tab>
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const S = { games: [], instances: [], status: {}, hub: {}, route: {}, logs: {} };
const LETTER = { palworld: 'P', minecraft: 'M', terraria: 'T' };
// Real game icon when it's been downloaded (and the theme doesn't ask for letters); coloured letter badge otherwise.
const gicon = (g, big) => {
  const real = S.hub && S.hub.icons && S.hub.icons[g] && S.hub.icons[g].icon && !(S.hub.theme && S.hub.theme.icons === 'letters');
  return real ? `<span class="gicon img ${g}${big ? ' big' : ''}"><img src="/icons/${g}" alt="" onerror="this.parentNode.classList.remove('img');this.parentNode.textContent='${LETTER[g] || '?'}'"></span>`
    : `<span class="gicon ${g}${big ? ' big' : ''}">${LETTER[g] || '?'}</span>`;
};

// ---------------------------------------------------------------- themes
const THEME_KEYS = [['--accent', 'Accent'], ['--bg', 'Background'], ['--panel', 'Sidebar & cards'], ['--panel2', 'Inputs & hover'], ['--panel3', 'Raised'], ['--line', 'Borders'],
  ['--text', 'Text'], ['--muted', 'Dim text'], ['--good', 'Good / running'], ['--warn', 'Warning'], ['--bad', 'Error'], ['--palworld', 'Palworld colour'], ['--minecraft', 'Minecraft colour'], ['--terraria', 'Terraria colour']];
const BASE = { '--accent': '#4fb3ff', '--bg': '#0e1115', '--panel': '#161a20', '--panel2': '#1d222a', '--panel3': '#242a33', '--line': '#2a313b', '--text': '#e7eaef', '--muted': '#8b95a3',
  '--good': '#3ecf8e', '--warn': '#f5b649', '--bad': '#ff5d5d', '--palworld': '#47b4ff', '--minecraft': '#5dbb4c', '--terraria': '#c98d45' };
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

function toast(msg, err) { const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err'; $('#toast').append(d); setTimeout(() => d.remove(), err ? 8000 : 3500); }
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
    if (d.state === 'stopped' && S.route.view === 'server' && S.route.id === d.inst) refreshInstances();
  });
  // Settings were saved somewhere (this page, another window, Options): show the new values here too.
  es.addEventListener('settings', (ev) => { const d = JSON.parse(ev.data); S.status[d.inst] = { ...(S.status[d.inst] || {}), needsRestart: d.needsRestart }; syncForm(d.inst).catch(() => {}); drawSetNote(); });
  es.addEventListener('stats', (ev) => { S.status = JSON.parse(ev.data); renderTree(); updateLive(); });
  es.addEventListener('log', (ev) => {
    const e = JSON.parse(ev.data); if (!e.inst) return;
    (S.logs[e.inst] = S.logs[e.inst] || []).push(e);
    if (S.logs[e.inst].length > 3000) S.logs[e.inst].splice(0, 500);
    if (S.route.view === 'server' && S.route.id === e.inst) appendLog(e);
  });
}
async function refreshInstances() { S.instances = await api('/api/instances'); renderTree(); }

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
  $('#tree').innerHTML = S.games.map((g) => {
    const servers = S.instances.filter((i) => i.game === g.id);
    return `<div class="tgame"><a href="#/g/${g.id}" class="${r.view === 'game' && r.id === g.id ? 'active' : ''}">${gicon(g.id)} ${esc(g.name)}</a>
      ${servers.map((s) => `<a class="tsrv ${r.view === 'server' && r.id === s.id ? 'active' : ''}" data-srv="${s.id}" href="#/s/${s.id}/overview"><span class="dot ${stateOf(s.id)}"></span><span class="nm">${esc(s.name)}</span></a>`).join('')}
      <a class="tadd" href="#/g/${g.id}" data-new="${g.id}">+ New server</a></div>`;
  }).join('');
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
  main.innerHTML = `
    <h1>Your game servers</h1>
    <p class="muted" style="margin:6px 0 20px">Pick a game to see its servers, or create a new one in a couple of clicks.</p>
    <div class="cards">${S.games.map((g) => {
      const servers = S.instances.filter((i) => i.game === g.id);
      const running = servers.filter((s) => stateOf(s.id) === 'running').length;
      const art = S.hub.icons && S.hub.icons[g.id] && S.hub.icons[g.id].header;
      return `<div class="card gamecard${art ? ' hasart' : ''}" data-go="#/g/${g.id}">${art ? `<div class="gameart" style="background-image:url(/icons/${g.id}-header)"></div>` : ''}${gicon(g.id, true)}
        <div style="flex:1"><h2 style="margin:0 0 4px">${esc(g.name)}</h2><div class="muted small">${esc(g.description)}</div>
        <div class="row" style="margin-top:10px"><span class="tag">${servers.length} server${servers.length === 1 ? '' : 's'}</span>${running ? `<span class="tag on">${running} running</span>` : ''}</div></div></div>`;
    }).join('')}</div>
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
const HOWTO = {
  palworld: 'In Palworld: Join Multiplayer Game → paste the address in the box at the bottom → Connect.',
  minecraft: 'In Minecraft (Java): Multiplayer → Add Server → paste the address → Done → Join.',
  terraria: 'In Terraria: Multiplayer → Join via IP → type the IP, then the port.',
};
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
  try { const list = await api(`/api/i/${s.id}/settings`); const p = (list || []).find((x) => /^(ServerPassword|password)$/i.test(x.key)); return p && p.value ? String(p.value) : ''; } catch { return ''; }
}
async function inviteText(s, j) {
  const g = S.games.find((x) => x.id === s.game) || { name: s.game };
  const addr = j.internet || j.lan; const pw = await serverPassword(s);
  const [host, port] = [addr.slice(0, addr.lastIndexOf(':')), addr.slice(addr.lastIndexOf(':') + 1)];
  return [`Join my ${g.name} server "${s.name}"!`, s.game === 'terraria' ? `IP: ${host}\nPort: ${port}` : `Address: ${addr}`, pw ? `Password: ${pw}` : '', HOWTO[s.game] || ''].filter(Boolean).join('\n');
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
    ? `<div class="muted small" style="margin-top:6px">⚠ Port ${s.port} (${s.protocol}) isn't in your forwarded ports list. Friends outside your home can only join if it's forwarded on your router. <a href="#/settings">Network settings</a></div>` : '';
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
  return { ratio, text: `<b class="${lv}">${LEVEL_TEXT[lv]}</b> · ${fmtBytes(st.mem)} of ~${fmtBytes(st.memBudget)} healthy budget${lv === 'bad' ? ' — consider a restart' + (game === 'minecraft' ? ' or giving it more RAM in Options' : '') : ''}` };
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
      <div class="row"><button class="btn" id="packBtn">Import modpack</button><button class="btn primary" id="newSrv">+ New ${esc(g.name)} server</button></div></div>
    <div style="margin-top:20px">${servers.length ? serverCards(servers) : `<div class="card empty"><h2>No ${esc(g.name)} servers yet</h2><p>Click <b>New ${esc(g.name)} server</b> — pick a type and version and the hub downloads and sets everything up.</p></div>`}</div>`;
  $('#newSrv').onclick = () => openWizard(gid);
  $('#packBtn').onclick = () => openPackDialog(gid, null);
  bindCommon();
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
        ? `<form class="row" data-psearch="${s.id}"><input placeholder="Search modpacks…" style="flex:1"><button class="btn">Search</button></form><div class="itemgrid" data-pres="${s.id}" style="margin-top:10px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))"></div>`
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
  $$('[data-psearch]').forEach((f) => {
    const src = f.dataset.psearch; const box = $(`[data-pres="${src}"]`);
    const run = async () => {
      box.innerHTML = '<div class="muted">Searching…</div>';
      try {
        const res = await api(`/api/modpacks/${gid}/search?source=${src}&q=${encodeURIComponent($('input', f).value.trim())}`);
        box.innerHTML = res.map((r, i) => `<div class="card item">${r.icon ? `<img src="${esc(r.icon)}" loading="lazy" alt="">` : '<div class="ph"></div>'}<div class="body">
          <b>${esc(r.name)}</b><div class="desc">${esc(r.description || '')}</div><div class="row small">${r.downloads != null ? `<span class="tag">${fmtNum(r.downloads)} downloads</span>` : ''}${r.note ? `<span class="tag">MC ${esc(r.note)}</span>` : ''}
          <span style="flex:1"></span><a href="${esc(r.url)}" target="_blank" class="muted small">page</a><button class="btn sm primary" data-pick="${i}">Use this pack</button></div></div></div>`).join('') || '<div class="muted">No modpacks found.</div>';
        $$('[data-pick]', box).forEach((b) => b.onclick = () => importRef(src, res[b.dataset.pick].id, b));
      } catch (e) { box.innerHTML = `<div class="banner">${esc(e.message)}</div>`; }
    };
    f.onsubmit = (e) => { e.preventDefault(); run(); };
    if (src === 'modrinth') run();
  });
}

// ---------------------------------------------------------------- create wizard
async function openWizard(gid) {
  const g = S.games.find((x) => x.id === gid);
  const W = { flavor: g.flavors[0].id, versions: [], version: null, pack: null, packSrc: 'modrinth', q: '' };
  const canPack = gid === 'minecraft'; const isPack = () => W.flavor === 'modpack';
  const dlg = $('#dlg');
  const body = () => `
    <div class="dlghead"><div class="row">${gicon(gid)}<h2 style="margin:0">New ${esc(g.name)} server</h2></div><button class="btn sm" id="wClose">✕</button></div>
    <div class="dlgbody">
      ${g.flavors.length > 1 ? `<h3>1. Server type</h3><div class="choice">${g.flavors.map((f) => `<div class="opt ${f.id === W.flavor ? 'sel' : ''}" data-flavor="${f.id}"><b>${esc(f.name)}</b><span>${esc(f.description)}</span></div>`).join('')}${canPack ? `<div class="opt ${isPack() ? 'sel' : ''}" data-flavor="modpack"><b>Modpack</b><span>Pick a pack from Modrinth or CurseForge. Sets up the right loader, version and mods.</span></div>` : ''}</div>` : ''}
      ${isPack() ? '<div id="wPack" style="margin-top:18px"></div>' : ''}
      <h3 style="margin-top:18px">${g.flavors.length > 1 ? '2. ' : ''}Details</h3>
      <div class="form">
        <label>Name<input type="text" id="wName" value="${esc(g.name + ' Server')}"></label>
        ${isPack() ? '' : '<label>Version<select id="wVer"><option>Loading…</option></select></label>'}
        <label>Port (${g.protocol}) <span class="muted small">— editable; standard is ${g.standardPort || g.defaultPort}</span><input type="number" id="wPort" min="1" max="65535" value="${nextFreePort(g)}"></label>
        <label>Max players (up to ${g.maxPlayersLimit})<input type="number" id="wMax" min="1" max="${g.maxPlayersLimit}" value="${g.defaults.maxPlayers}"></label>
        ${gid === 'minecraft' ? `<label>Memory (RAM)<select id="wMem">${[2048, 3072, 4096, 6144, 8192, 12288, 16384].map((m) => `<option value="${m}" ${m === (isPack() ? 6144 : 4096) ? 'selected' : ''}>${m / 1024} GB</option>`).join('')}</select></label>` : ''}
        <label class="inline">Start when my PC boots<input type="checkbox" class="toggle" id="wBoot"></label>
        <label class="inline">Start right after installing<input type="checkbox" class="toggle" id="wStart" checked></label>
      </div>
      <div class="small muted" id="wVerNote" style="margin-top:10px"></div>
      ${gid === 'minecraft' ? `<label class="row" style="margin-top:14px;gap:8px"><input type="checkbox" id="wEula"> <span>I agree to the <a href="https://aka.ms/MinecraftEULA" target="_blank">Minecraft EULA</a> (required to run a Minecraft server)</span></label>` : ''}
      <p class="muted small" style="margin-top:14px">The hub downloads the server${gid === 'minecraft' ? ', the right Java version' : ''} and sets it up in <code>${esc(S.hub.root || "")}\\servers</code>. You can watch progress in the server's Console.</p>
    </div>
    <div class="dlgfoot"><button class="btn" id="wCancel">Cancel</button><button class="btn primary" id="wCreate">Create server</button></div>`;
  const loadVersions = async () => {
    const sel = $('#wVer'); sel.innerHTML = '<option>Loading…</option>'; sel.disabled = true;
    try {
      const r = await api(`/api/games/${gid}/versions?flavor=${W.flavor}`);
      W.versions = r.versions;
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
    const noKey = W.packSrc === 'curseforge' && !S.hub.hasCurseforgeKey;
    box.innerHTML = `<h3>Modpack</h3><div class="subtabs">${[['modrinth', 'Modrinth'], ['curseforge', 'CurseForge']].map(([id, n]) => `<button class="btn ${W.packSrc === id ? 'active' : ''}" data-wsrc="${id}">${n}</button>`).join('')}</div>
      ${noKey ? '<div class="banner">CurseForge needs your own free API key. Get one at <a href="https://console.curseforge.com/" target="_blank">console.curseforge.com</a>, then paste it in <a href="#/settings" id="wKey">Hub settings</a>.</div>'
      : `<form class="row" id="wPackF"><input id="wPackQ" placeholder="Search modpacks…" style="flex:1" value="${esc(W.q)}"><button class="btn">Search</button></form><div class="itemgrid" id="wPackR" style="margin-top:10px;max-height:340px;overflow:auto;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))"></div>`}`;
    $$('[data-wsrc]', box).forEach((b) => b.onclick = () => { W.packSrc = b.dataset.wsrc; drawPack(); });
    if (noKey) { $('#wKey').onclick = () => dlg.close(); return; }
    const run = async () => {
      const out = $('#wPackR'); const src = W.packSrc; W.q = $('#wPackQ').value.trim(); const q = W.q; out.innerHTML = '<div class="muted">Searching…</div>';
      try {
        const res = await api(`/api/modpacks/${gid}/search?source=${src}&q=${encodeURIComponent(q)}`);
        if (!out.isConnected || q !== W.q) return;
        out.innerHTML = res.map((r, i) => `<div class="card item">${r.icon ? `<img src="${esc(r.icon)}" loading="lazy" alt="">` : '<div class="ph"></div>'}<div class="body"><b>${esc(r.name)}</b><div class="desc">${esc(r.description || '')}</div><div class="row small">${r.downloads != null ? `<span class="tag">${fmtNum(r.downloads)} downloads</span>` : ''}<span style="flex:1"></span><button type="button" class="btn sm primary" data-wpick="${i}">Select</button></div></div></div>`).join('') || '<div class="muted">No modpacks found.</div>';
        $$('[data-wpick]', out).forEach((b) => b.onclick = () => { W.pack = res[b.dataset.wpick]; setName(W.pack.name); drawPack(); });
      } catch (e) { if (out.isConnected) out.innerHTML = `<div class="banner">${esc(e.message)}</div>`; }
    };
    $('#wPackF').onsubmit = (e) => { e.preventDefault(); run(); };
    run();
  };
  const draw = () => {
    $('#dlgBody').innerHTML = body();
    $$('[data-flavor]').forEach((o) => o.onclick = () => {
      const keep = ['wName', 'wPort', 'wMax'].map((k) => [k, $('#' + k).value]); const on = ['wBoot', 'wStart', 'wEula'].map((k) => [k, $('#' + k) && $('#' + k).checked]);
      W.flavor = o.dataset.flavor; draw(); keep.forEach(([k, v]) => $('#' + k).value = v); on.forEach(([k, v]) => { if ($('#' + k)) $('#' + k).checked = v; });
    });
    $('#wClose').onclick = $('#wCancel').onclick = () => dlg.close();
    $('#wCreate').onclick = act(async () => {
      if (gid === 'minecraft' && !$('#wEula').checked) throw new Error('Tick the box to agree to the Minecraft EULA first.');
      if (isPack() && !(W.pack && $('#wPackVer') && $('#wPackVer').value)) throw new Error('Pick a modpack and version first.');
      const b = { game: gid, flavor: W.flavor, version: isPack() ? undefined : $('#wVer').value, name: $('#wName').value.trim(), port: Number($('#wPort').value), maxPlayers: Number($('#wMax').value),
        autoStart: $('#wBoot').checked, startAfterInstall: $('#wStart').checked, memoryMB: $('#wMem') ? Number($('#wMem').value) : undefined, eulaAccepted: gid === 'minecraft' ? $('#wEula').checked : undefined };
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
  const used = new Set(S.instances.filter((i) => i.protocol === g.protocol || i.game === g.id).map((i) => i.port));
  let p = g.defaultPort; while (used.has(p)) p++; return p;
}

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
        · ${esc(s.flavorName)} ${esc(s.version && s.version !== 'latest' ? s.version : '')} · port ${s.port} (${s.protocol})</div></div></div>
      <div class="row">
        <label class="row small muted" title="Start this server automatically when Windows starts (not when you open or refresh the app)">Start when PC starts <input type="checkbox" class="toggle" id="bootT" ${s.autoStart ? 'checked' : ''}></label>
        <div class="ctrl" data-ctrl="${id}">${controlButtons(s)}</div>
        <button class="btn" id="updBtn" title="Downloads the newest ${esc(g.name)} server files for this server. It doesn't update BSSU: that's in the bottom right.">${s.installed ? 'Update' : 'Install'} ${esc(g.name)} files</button>
        <button class="btn danger" id="delBtn" title="Delete this server">Delete</button>
      </div>
    </div>
    <div class="tabs">${TABS.map(([t, l]) => `<a href="#/s/${id}/${t}" class="${t === tab ? 'active' : ''}">${t === 'content' ? esc(s.contentLabel || l) : l}</a>`).join('')}</div>
    <div id="tab"></div>`;
  $('#bootT').onchange = async (e) => { const on = e.target.checked; try { await api(`/api/i/${id}/options`, { autoStart: on }); await refreshInstances(); toast(on ? 'Will start when your PC starts.' : 'Won\'t start when your PC starts.'); } catch (err) { e.target.checked = !on; toast(err.message, true); } };
  $('#updBtn').onclick = act(async () => {
    if (stateOf(id) !== 'stopped') throw new Error(`Stop the server first, then update its ${g.name} files.`);
    if (!await ask(`${s.installed ? 'Update' : 'Install'} the ${g.name} files for ${s.name}?\n\nThis downloads the newest ${g.name} server files for the version this server uses. Do it after ${g.name} gets an update, or if the server won't start. It can take a few minutes. Your worlds and settings stay.\n\nThis doesn't update BSSU itself. That's in the bottom right.`, { yes: s.installed ? 'Update' : 'Install' })) return;
    location.hash = `#/s/${id}/console`; await api(`/api/i/${id}/install`, {}); });
  $('#delBtn').onclick = act(() => deleteServer(s));
  main.querySelector('.row.between').dataset.srv = id;   // right-click on the header shows the server menu too
  bindCommon();
  const fn = { overview: tabOverview, console: tabConsole, worlds: tabWorlds, content: tabContent, settings: tabSettings, players: tabPlayers, files: tabFiles, backups: tabBackups, options: tabOptions }[tab] || tabOverview;
  try { await fn(s, $('#tab')); } catch (e) { $('#tab').innerHTML = `<div class="banner">${esc(e.message)}</div>`; }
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
      <div class="form" id="qs" style="margin-top:12px"><span class="muted">Loading…</span></div></div>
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
    net === 'playit' ? `Friends over the internet: through your <b>playit.gg</b> tunnel. On <a href="https://playit.gg/account/tunnels" target="_blank">playit.gg → Tunnels</a> add a tunnel for <b>${s.protocol} ${s.port}</b> (type: ${s.game === 'minecraft' ? 'Minecraft Java' : s.protocol === 'UDP' ? 'UDP' : 'TCP'}), then give friends the address it shows. <a href="#/settings">Tunnel status →</a>`
    : net === 'lan' ? `Internet play is off (home network only). Change it in <a href="#/settings">Hub settings → Network</a>.`
    : `Friends over the internet: <code>${esc(S.hub.noipHost || S.hub.publicIp || '<your public IP>')}:${s.port}</code>${S.hub.noipHost ? ' <span class="tag">No-IP</span>' : ''} ${fwd ? '<span class="tag">port marked as forwarded</span>' : `— <b>port ${s.port} isn't in your forwarded list.</b> Forward <b>${s.protocol} ${s.port}</b> on your router to ${esc(ips[0] || 'this PC')}, or switch to playit.gg in <a href="#/settings">Hub settings</a>.`}<br>
       Also allow it in Windows Firewall (admin PowerShell): <code>New-NetFirewallRule -DisplayName "${esc(s.name)}" -Direction Inbound -Protocol ${s.protocol} -LocalPort ${s.port} -Action Allow</code>`);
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
  const base = `Comfortable: ${f.ok[0]} to ${f.ok[1]} · Max: ${f.max}`;
  if (v === '') return ['', base];
  const n = Number(v);
  if (n > f.max) return ['bad', `Too high, this won't save. ${base}`];
  if (n < f.min) return ['bad', `Too low, this won't save. ${base}`];
  if (n > f.ok[1]) return ['warn', `Higher than comfortable. ${base}`];
  if (n < f.ok[0]) return ['warn', `Lower than comfortable. ${base}`];
  return ['', base];
}
const rangeHtml = (f) => f.ok ? `<div class="small muted" data-range="${esc(f.key)}" style="margin-top:4px"></div>` : '';
async function drawSettingsForm(s, el, quickOnly) {
  let fields = await api(`/api/i/${s.id}/settings`);
  if (!fields) { el.innerHTML = '<span class="muted">Settings appear after the server is installed (Minecraft: after its first start).</span>'; return; }
  const F = formOf(s.id); F.saved = Object.fromEntries(fields.map((f) => [f.key, f.value])); el.dataset.setform = s.id;
  fields = fields.map((f) => (f.key in F.draft ? { ...f, value: F.draft[f.key] } : f));
  const list = (quickOnly ? fields.filter((f) => f.quick) : fields).sort((a, b) => ((a.order < 0 ? 999 : a.order) - (b.order < 0 ? 999 : b.order)) || a.label.localeCompare(b.label));
  if (quickOnly) el.innerHTML = list.map((f) => f.type === 'bool' ? `<label class="inline" title="${esc(f.help || '')}">${esc(f.label)}${fieldHtml(f)}</label>` : `<label title="${esc(f.help || '')}">${esc(f.label)}${fieldHtml(f)}${rangeHtml(f)}</label>`).join('');
  else {
    const row = (f) => `<div class="setrow" data-row="${esc((f.key + ' ' + f.label + ' ' + (f.help || '')).toLowerCase())}"><label title="${esc(f.key)}">${esc(f.label)}${f.help ? `<div class="muted small">${esc(f.help)}</div>` : ''}</label><div>${fieldHtml(f)}${rangeHtml(f)}</div></div>`;
    const groups = [...new Set(fields.map((f) => f.group).filter(Boolean))]; const rest = list.filter((f) => !f.group);
    // Grouped settings keep the order the server sends them in.
    el.innerHTML = groups.map((g) => `<h3 style="margin:4px 0 8px">${esc(g)}</h3>${fields.filter((f) => f.group === g).map(row).join('')}`).join('') + (groups.length ? '<h3 style="margin:22px 0 8px">Everything else</h3>' : '') + rest.map(row).join('');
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
  d.innerHTML = `<span class="ts">${new Date(e.t).toLocaleTimeString()}</span>${esc(e.line)}`;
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
  el.innerHTML = `
    <div class="row between" style="margin-bottom:12px"><div class="muted small">The server plays the <b>active</b> world. Switching or creating takes effect on the next restart.</div>
      <button class="btn primary" id="newW">+ New world</button></div>
    <div class="card" style="padding:4px 10px"><table><thead><tr><th>World</th><th>Size</th><th>Last saved</th><th></th></tr></thead><tbody>
    ${worlds.map((w) => `<tr><td><b>${esc(w.name)}</b> ${w.active ? '<span class="tag on">Active</span>' : ''} ${w.pending ? '<span class="tag warn">Created on next start</span>' : ''}${w.name !== w.id ? `<div class="muted small">${esc(w.id)}</div>` : ''}</td>
      <td>${w.size ? fmtBytes(w.size) : '–'}</td><td class="muted small">${fmtDate(w.modified)}</td>
      <td style="text-align:right;white-space:nowrap">${w.active ? '' : `<button class="btn sm" data-wact="${esc(w.id)}">Make active</button> `}
        ${s.game === 'palworld' ? `<button class="btn sm" data-wren="${esc(w.id)}">Rename</button> ` : ''}
        ${w.active ? '' : `<button class="btn sm danger" data-wdel="${esc(w.id)}">Delete</button>`}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No worlds yet — one is created when the server first starts.</td></tr>'}
    </tbody></table></div>`;
  const re = () => tabWorlds(s, el);
  $$('[data-wact]').forEach((b) => b.onclick = act(async () => { await api(`/api/i/${s.id}/worlds/activate`, { id: b.dataset.wact }); re(); }, stateOf(s.id) === 'running' ? 'Active world changed — restart the server to load it.' : 'Active world changed.'));
  $$('[data-wdel]').forEach((b) => b.onclick = act(async () => { if (!await ask('Delete this world?\n\nA copy is kept in Backups.', { yes: 'Delete', danger: true })) return; await api(`/api/i/${s.id}/worlds/delete`, { id: b.dataset.wdel }); re(); }));
  $$('[data-wren]').forEach((b) => b.onclick = act(async () => { const n = await ask('New name for this world', { input: '', yes: 'Rename' }); if (!n || !n.trim()) return; await api(`/api/i/${s.id}/worlds/rename`, { id: b.dataset.wren, name: n }); re(); }));
  $('#newW').onclick = () => {
    $('#dlgBody').innerHTML = `<div class="dlghead"><h2 style="margin:0">New world</h2><button class="btn sm" id="xw">✕</button></div>
      <div class="dlgbody"><div class="form">${(s.worldFields || []).map((f) => `<label>${esc(f.label)}${f.type === 'select'
        ? `<select data-wf="${f.key}">${f.options.map((o, i) => `<option value="${esc(o)}">${esc(f.optionLabels ? f.optionLabels[i] : o)}</option>`).join('')}</select>`
        : `<input type="text" data-wf="${f.key}">`}</label>`).join('')}</div>
      <p class="muted small">The new world becomes the active world and is generated the next time the server starts. Your current world is kept.</p></div>
      <div class="dlgfoot"><button class="btn" id="cw">Cancel</button><button class="btn primary" id="okw">Create world</button></div>`;
    const dlg = $('#dlg'); dlg.showModal();
    $('#xw').onclick = $('#cw').onclick = () => dlg.close();
    $('#okw').onclick = act(async () => {
      const b = {}; $$('[data-wf]').forEach((i) => b[i.dataset.wf] = i.value.trim());
      const r = await api(`/api/i/${s.id}/worlds/create`, b); dlg.close(); re();
      if (stateOf(s.id) === 'running' && await ask('Restart the server now?\n\nThe new world is made the next time the server starts. Anyone playing will be disconnected.', { yes: 'Restart' })) await api(`/api/i/${s.id}/restart`, {});
      return r;
    }, 'World created.');
  };
}

// ---- mods / plugins
async function tabContent(s, el, sub) {
  const data = await api(`/api/i/${s.id}/content`);
  sub = sub || (data.items.length ? 'installed' : (data.sources[0] ? 'src:' + data.sources[0].id : 'add'));
  el.innerHTML = `
    ${data.banner ? `<div class="banner">${esc(data.banner)}</div>` : ''}
    ${(data.blocked || []).length ? `<div class="card" style="margin-bottom:14px"><div class="row between"><b>${data.blocked.length} to download by hand</b><div class="row"><button class="btn primary" id="blkFind">Check my Downloads folder</button><button class="btn" id="blkHide">Skip these</button></div></div>
      <p class="muted small">These authors only allow downloads from CurseForge's own site. Click each link, let it download, then click <b>Check my Downloads folder</b>.</p>
      <table>${data.blocked.map((b) => `<tr><td><b>${esc(b.name)}</b><div class="muted small">${esc(b.fileName)}</div></td><td style="text-align:right"><a class="btn sm" href="${esc(b.download)}" target="_blank">Download page</a></td></tr>`).join('')}</table></div>` : ''}
    <div class="subtabs"><button class="btn ${sub === 'installed' ? 'active' : ''}" data-sub="installed">Installed (${data.items.length})</button>
      ${data.sources.map((src) => `<button class="btn ${sub === 'src:' + src.id ? 'active' : ''}" data-sub="src:${src.id}">${esc(src.name)}</button>`).join('')}
      ${s.accept && !(s.game === 'minecraft' && s.flavor === 'vanilla') && !(s.game === 'terraria' && s.flavor === 'vanilla') ? `<button class="btn ${sub === 'add' ? 'active' : ''}" data-sub="add">Add from file / link</button>
        <button class="btn" id="packIn">Import modpack</button>` : ''}</div>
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
      <div class="card item">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
        <div class="body"><div class="row between"><b>${esc(it.name)}</b><input type="checkbox" class="toggle" data-tog="${esc(it.id)}" ${it.enabled ? 'checked' : ''} title="Enable / disable"></div>
          <div class="desc">${esc(it.description || '')}</div>
          <div class="row small"><span class="tag ${it.enabled ? 'on' : 'off'}">${it.enabled ? 'Enabled' : 'Disabled'}</span><span class="tag">${esc(it.source)}</span>${it.version ? `<span class="tag">${esc(String(it.version).slice(0, 24))}</span>` : ''}
            <span style="flex:1"></span>${it.url ? `<a href="${esc(it.url)}" target="_blank" class="muted small">page</a>` : ''}
            <button class="btn sm" data-cfg="${esc(it.id)}">Configure</button><button class="btn sm danger" data-rm="${esc(it.id)}">Remove</button></div></div></div>`).join('')}</div>`
      : `<div class="card empty">Nothing installed yet. ${data.sources.length ? 'Pick a site above to browse and install in one click.' : ''}</div>`;
    if (data.untracked.length) box.innerHTML += `<h3 style="margin-top:20px">Also in the server folder (added by hand)</h3><div class="card" style="padding:4px 10px"><table>${data.untracked.map((u) => `<tr><td class="small">${esc(u)}</td></tr>`).join('')}</table></div>`;
    $$('[data-tog]').forEach((t) => t.onchange = act(async () => { await api(`/api/i/${s.id}/content/toggle`, { id: t.dataset.tog, enabled: t.checked }); tabContent(s, el, 'installed'); restartHint(s); }));
    $$('[data-rm]').forEach((b) => b.onclick = act(async () => { if (!await ask('Remove this?', { yes: 'Remove', danger: true })) return; await api(`/api/i/${s.id}/content/remove`, { id: b.dataset.rm }); tabContent(s, el, 'installed'); restartHint(s); }));
    $$('[data-cfg]').forEach((b) => b.onclick = () => openConfig(s, data.items.find((x) => x.id === b.dataset.cfg)));
  } else if (sub.startsWith('src:')) {
    const src = data.sources.find((x) => 'src:' + x.id === sub);
    box.innerHTML = `<div class="row" style="margin-bottom:12px"><form id="sf" class="row" style="flex:1"><input id="sq" placeholder="Search ${esc(src.name)}${src.id === 'workshop' ? ' or paste a Workshop link' : ''}…" style="flex:1;max-width:420px"><button class="btn">Search</button></form><span class="muted small">${esc(src.description)}</span></div>
      ${src.needsKey ? `<div class="banner">CurseForge needs a free API key. Get one at <a href="https://console.curseforge.com/" target="_blank">console.curseforge.com</a>, then paste it in <a href="#/settings">Hub settings</a>.</div>` : ''}
      ${src.id === 'github' ? `<div class="card muted">Paste a TShock plugin download link (.dll or .zip) under <b>Add from file / link</b>, or drop the file there.</div>` : '<div class="itemgrid" id="res"><div class="muted">Loading…</div></div>'}`;
    if (src.id === 'github' || src.needsKey) return;
    const installed = new Set(data.items.map((x) => x.id));
    const search = async () => {
      $('#res').innerHTML = '<div class="muted">Searching…</div>';
      try {
        const res = await api(`/api/i/${s.id}/content/search?source=${src.id}&q=${encodeURIComponent($('#sq').value.trim())}`);
        $('#res').innerHTML = res.map((r, ix) => {
          const has = [...installed].some((id) => id.endsWith(r.id.toLowerCase()) || id.endsWith(String(r.id)));
          return `<div class="card item">${r.icon ? `<img src="${esc(r.icon)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
            <div class="body"><div class="row between"><b>${esc(r.name)}</b>${r.author ? `<span class="muted small">by ${esc(r.author)}</span>` : ''}</div>
              <div class="desc">${esc(r.description || '')}</div>
              <div class="row small">${r.downloads != null ? `<span class="tag">${fmtNum(r.downloads)} ${src.id === 'workshop' ? 'subs' : 'downloads'}</span>` : ''}${r.note ? `<span class="tag warn">${esc(r.note)}</span>` : ''}
                <span style="flex:1"></span>${r.url ? `<a href="${esc(r.url)}" target="_blank" class="muted small">page</a>` : ''}
                <button class="btn sm ${has ? '' : 'primary'}" data-inst="${ix}">${has ? 'Reinstall' : 'Install'}</button></div></div></div>`;
        }).join('') || '<div class="muted">No results. Try another search.</div>';
        $$('[data-inst]').forEach((b) => b.onclick = act(async () => {
          const item = res[b.dataset.inst]; b.disabled = true; b.textContent = 'Installing…';
          try { await api(`/api/i/${s.id}/content/install`, { source: src.id, item }); b.textContent = 'Installed ✓'; restartHint(s); return `Installed ${item.name}`; }
          catch (e) { b.disabled = false; b.textContent = 'Install'; if (/only allows downloads from CurseForge/.test(e.message)) tabContent(s, el, sub); throw e; }
        }, (m) => m));
      } catch (e) { $('#res').innerHTML = `<div class="banner">${esc(e.message)}</div>`; }
    };
    $('#sf').onsubmit = (e) => { e.preventDefault(); search(); };
    search();
  } else {
    box.innerHTML = `<div class="drop" id="drop"><div style="font-size:16px;margin-bottom:6px">Drop files here (${esc(s.accept)})</div>
        <div class="small">Downloaded something from a mod site? Drop it in and the hub puts it in the right folder.</div>
        <div style="margin-top:12px"><input type="file" id="fileI" accept="${esc(s.accept)}" multiple></div></div>
      <div class="card" style="margin-top:14px"><h3>Install from a direct download link</h3><form class="row" id="urlF"><input id="urlI" placeholder="https://…/file${s.game === 'minecraft' ? '.jar' : '.zip'}" style="flex:1;min-width:300px"><button class="btn primary">Install</button></form></div>`;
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
function restartHint(s) { if (stateOf(s.id) === 'running') toast('Restart the server to apply changes.'); }
async function openConfig(s, item) {
  const dlg = $('#dlg');
  const files = item.configFiles || [];
  $('#dlgBody').innerHTML = `<div class="dlghead"><div><b>Configure ${esc(item.name)}</b><div class="muted small" id="cfName"></div></div><div class="row">
      ${files.length ? `<select id="cfSel" style="max-width:340px">${files.map((f) => `<option>${esc(f)}</option>`).join('')}</select><button class="btn primary" id="cfSave">Save</button>` : ''}<button class="btn" id="cfX">Close</button></div></div>
    <div class="dlgbody">${files.length ? '<textarea class="editor" id="cfText" spellcheck="false"></textarea>' : `<div class="empty">No config files found for this yet.<br><br>Many ${s.game === 'minecraft' ? 'mods and plugins' : 'mods'} create their config the first time the server starts with them — start the server once, then come back.<br>You can also browse every file in the <a href="#/s/${s.id}/files" id="toFiles">Files</a> tab.</div>`}</div>`;
  dlg.showModal();
  $('#cfX').onclick = () => dlg.close();
  if ($('#toFiles')) $('#toFiles').onclick = () => dlg.close();
  if (!files.length) return;
  const load = async () => { const f = $('#cfSel').value; $('#cfName').textContent = f; const r = await api(`/api/i/${s.id}/content-file?item=${encodeURIComponent(item.id)}&file=${encodeURIComponent(f)}`).catch((e) => ({ content: e.message })); $('#cfText').value = r.content; };
  $('#cfSel').onchange = load; await load();
  $('#cfSave').onclick = act(async () => { await api(`/api/i/${s.id}/content-file`, { item: item.id, file: $('#cfSel').value, content: $('#cfText').value }); restartHint(s); }, 'Saved');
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
async function tabPlayers(s, el) {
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
    await drawEditorSwitch();
    if (stateOf(s.id) !== 'running') { $('#pl').innerHTML = '<tr><td class="muted" colspan="3">The server isn\'t running.</td></tr>'; return; }
    const ps = await api(`/api/i/${s.id}/players`).catch((e) => { toast(e.message, true); return []; });
    $('#pl').innerHTML = ps.map((p) => `<tr><td><b>${esc(p.name)}</b>${p.id !== p.name ? `<div class="muted small">${esc(p.id)}</div>` : ''}</td><td class="muted small">${esc(p.detail || '')}</td>
      <td style="text-align:right;white-space:nowrap">${(s.playerActions || []).map((a) => `<button class="btn sm" data-pa="${esc(a.cmd.replace('{id}', p.id))}">${esc(a.label)}</button> `).join('')}
      ${ed && ed.on ? `<button class="btn sm" data-edit="${esc(p.id)}">Edit stats</button>` : ''} <button class="btn sm" data-kick="${esc(p.id)}">Kick</button> <button class="btn sm danger" data-ban="${esc(p.id)}">Ban</button></td></tr>`).join('') || '<tr><td class="muted" colspan="3">No one is online.</td></tr>';
    $$('[data-edit]').forEach((b) => b.onclick = act(() => editStats(ps.find((p) => p.id === b.dataset.edit), b)));
    $$('[data-kick]').forEach((b) => b.onclick = act(async () => { await api(`/api/i/${s.id}/kick`, { id: b.dataset.kick }); setTimeout(load, 1500); }, 'Kicked'));
    $$('[data-ban]').forEach((b) => b.onclick = act(async () => { if (!await ask(`Ban ${b.dataset.ban}?`, { yes: 'Ban', danger: true })) return; await api(`/api/i/${s.id}/ban`, { id: b.dataset.ban }); setTimeout(load, 1500); toast('Banned'); }));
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
  if (s.game === 'minecraft') F.push(['memoryMB', 'Memory (MB of RAM)', 'num'], ['jvmArgs', 'Extra Java arguments', 'text'], ['eulaAccepted', 'I agree to the Minecraft EULA (aka.ms/MinecraftEULA)', 'bool']);
  if (s.game === 'palworld') F.push(['launchArgs', 'Extra launch arguments', 'text']);
  el.innerHTML = `<div class="card">${F.map(([k, l, t]) => `<div class="setrow"><label>${esc(l)}</label><div>${t === 'bool' ? `<input type="checkbox" class="toggle" data-o="${k}" data-type="bool" ${o[k] ? 'checked' : ''}>` : `<input type="${t === 'num' ? 'number' : 'text'}" data-o="${k}" data-type="${t}" value="${esc(o[k] ?? '')}">`}</div></div>`).join('')}</div>
    <div class="row between" style="margin-top:12px"><button class="btn primary" id="os">Save options</button><button class="btn danger" id="del">Remove server…</button></div>
    <p class="muted small" style="margin-top:14px">Files: <code>${esc(o.dir)}</code></p>`;
  $('#os').onclick = act(async () => {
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
    <div class="card" style="margin-top:16px" id="wNet"></div>
    <div class="row" style="margin-top:14px"><button class="btn" id="wSkip">Skip for now</button></div>`;
  api('/api/hub', { setupDone: true }).then(() => { S.hub.setupDone = true; });
  drawNetwork($('#wNet'), true);
  $('#wSkip').onclick = () => { location.hash = '#/'; render(); };
}

// ---------------------------------------------------------------- network: port forwarding / playit.gg / LAN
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
    <h3 style="margin-top:18px">Ports <span class="muted small" style="font-weight:400">— every port can be changed; type a new number and click Save ports</span></h3>
    <table class="tbl porttbl"><thead><tr><th>Server</th><th>Protocol</th><th>Port</th></tr></thead><tbody>
      ${S.instances.map((i) => `<tr><td>${gicon(i.game)} ${esc(i.name)}</td><td>${esc(i.protocol || '')}</td><td><input type="number" min="1" max="65535" data-iport="${i.id}" value="${i.port}" style="width:110px"></td></tr>`).join('') || '<tr><td colspan="3" class="muted">No servers yet.</td></tr>'}
    </tbody></table>
    <div class="muted small" style="margin:12px 0 6px">Default port for new servers (the standard port is shown — change it if yours is different):</div>
    <div class="row" style="gap:16px;flex-wrap:wrap">${S.games.map((g) => `<label class="row small" style="gap:6px">${gicon(g.id)} ${esc(g.name)} <span class="muted">${esc(g.protocol)}</span><input type="number" min="1" max="65535" data-gport="${g.id}" value="${g.defaultPort}" style="width:100px"></label>`).join('')}</div>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="portsSave">Save ports</button><span class="muted small">A running server uses its new port after a restart. Remember to forward/allow the new port too.</span></div>`;
  $('#portsSave', box).onclick = act(async () => {
    const changed = [];
    for (const inp of $$('[data-iport]', box)) {
      const inst = S.instances.find((i) => i.id === inp.dataset.iport); const p = Number(inp.value);
      if (!(p > 0 && p < 65536)) throw new Error(`"${inp.value}" isn't a valid port (1-65535).`);
      if (p !== inst.port) { await api(`/api/i/${inst.id}/options`, { port: p }); changed.push(`${inst.name} → ${p}`); }
    }
    const defaultPorts = {}; $$('[data-gport]', box).forEach((inp) => { defaultPorts[inp.dataset.gport] = Number(inp.value); });
    await save({ defaultPorts });
    S.games = await api('/api/games'); await refreshInstances(); drawNetwork(box, welcome);
    toast(changed.length ? `Ports saved: ${changed.join(', ')}. Restart those servers to apply.` : 'Ports saved.');
  });
  const detail = $('#netDetail', box);
  const save = (b) => api('/api/hub', b).then(async () => { S.hub = await api('/api/hub'); });
  $$('input[name=net]', box).forEach((r) => r.onchange = act(async () => { await save({ network: r.value }); drawNetwork(box, welcome); }));
  if (net === 'portforward') {
    detail.innerHTML = `<div class="form"><label>Which ports did you forward? (comma-separated)<input id="fwdP" value="${esc((h.forwardedPorts || []).join(', ') || ports.join(', '))}" placeholder="25565, 7777"></label></div>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="fwdS">Save forwarded ports</button><button class="btn" id="pubIp">Show my public IP</button><span id="pubOut" class="muted small"></span></div>
      <p class="muted small">Forward each server's port (listed below — you can change any of them) to <code>${esc(lan[0] || 'this PC')}</code>.</p>`;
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
        ${p.status === 'running' ? `<div class="banner info" style="margin-top:10px"><b>Next:</b> on <a href="https://playit.gg/account/tunnels" target="_blank">playit.gg → Tunnels</a> click <b>Add tunnel</b> for each server: Minecraft → type "Minecraft Java", local port ${S.instances.filter((i) => i.game === 'minecraft').map((i) => i.port).join('/') || 25565}; Terraria → TCP, port ${S.instances.filter((i) => i.game === 'terraria').map((i) => i.port).join('/') || 7777}; Palworld → UDP, port ${S.instances.filter((i) => i.game === 'palworld').map((i) => i.port).join('/') || 8211}. Give friends the address playit shows.</div>` : ''}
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
