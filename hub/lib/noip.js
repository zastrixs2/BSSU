// No-IP dynamic DNS: keeps a hostname (e.g. myserver.ddns.net) pointed at this PC's public IP,
// so friends can use the hostname instead of an IP that changes. Uses No-IP's standard update API.
// The user enters hostname + username/password (or a No-IP "DDNS Key") in Hub settings; stored in hub.json.
'use strict';
const U = require('./util');

const st = { lastIp: null, lastResult: null, lastAt: 0, error: null, blocked: false };
let getCfg = () => ({});
let onLog = () => {};

const MESSAGES = {
  good: 'Updated', nochg: 'Already up to date',
  nohost: 'That hostname doesn\'t exist in this No-IP account.', badauth: 'Wrong No-IP username or password.',
  badagent: 'No-IP rejected the client.', '!donator': 'That feature needs a paid No-IP account.',
  abuse: 'No-IP blocked this hostname for abuse/too many updates.', 911: 'No-IP is having problems — will retry later.',
};

async function update(force) {
  const c = getCfg();
  if (!c || !c.enabled || !c.hostname || !c.username || !c.password) return status();
  if (st.blocked && !force) return status();
  try {
    const ip = (await U.fetchText('https://api.ipify.org')).trim();
    if (!force && ip === st.lastIp && Date.now() - st.lastAt < 24 * 3600e3) return status();
    const url = `https://dynupdate.no-ip.com/nic/update?hostname=${encodeURIComponent(c.hostname)}&myip=${encodeURIComponent(ip)}`;
    const r = await fetch(url, { headers: { Authorization: 'Basic ' + Buffer.from(`${c.username}:${c.password}`).toString('base64'), 'User-Agent': 'BSSU/1.0 Windows' } });
    const body = (await r.text()).trim();
    const code = body.split(/\s+/)[0];
    st.lastResult = body; st.lastAt = Date.now();
    if (code === 'good' || code === 'nochg') { st.lastIp = ip; st.error = null; st.blocked = false; onLog(`No-IP: ${c.hostname} → ${ip} (${MESSAGES[code]})`); }
    else {
      st.error = MESSAGES[code] || `No-IP said: ${body}`;
      // Per No-IP's rules, stop retrying on these until the user changes the settings.
      if (['nohost', 'badauth', 'badagent', '!donator', 'abuse'].includes(code)) st.blocked = true;
      onLog(`No-IP: ${st.error}`);
    }
  } catch (e) { st.error = `Couldn't reach No-IP: ${e.message}`; }
  return status();
}
function status() { const c = getCfg() || {}; return { enabled: !!c.enabled, hostname: c.hostname || '', username: c.username || '', hasPassword: !!c.password, ip: st.lastIp, result: st.lastResult, at: st.lastAt, error: st.error }; }
function reset() { st.blocked = false; st.error = null; st.lastIp = null; }

let timer = null;
function startLoop() { if (timer) clearInterval(timer); timer = setInterval(() => update(false).catch(() => {}), 5 * 60e3); setTimeout(() => update(false).catch(() => {}), 5000); }

module.exports = { update, status, reset, startLoop, init: (cfgFn, logFn) => { getCfg = cfgFn; onLog = logFn; } };
