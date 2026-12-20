// Steam Workshop: search (with pages, sorting and tags), item details, collections and downloads. No Steam account or key needed.
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('./util');

const API = 'https://api.steampowered.com/ISteamRemoteStorage';
const PER_PAGE = 30;
const PAGE_HEADERS = { 'User-Agent': 'Mozilla/5.0', Cookie: 'birthtime=0; mature_content=1; Steam_Language=english' };
const pageUrl = (id) => `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`;
const plain = (s) => String(s || '').replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim();

async function post(method, body) {
  const r = await fetch(`${API}/${method}/v1/`, { method: 'POST', body: new URLSearchParams(body), headers: { 'User-Agent': U.UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Steam: ${r.status} ${r.statusText}`);
  return (await r.json()).response;
}
async function details(ids) {
  if (!ids.length) return [];
  const body = { itemcount: ids.length }; ids.forEach((id, i) => { body[`publishedfileids[${i}]`] = id; });
  return ((await post('GetPublishedFileDetails', body)).publishedfiledetails || []).filter((d) => d.result === 1);
}
// IDs inside a collection; for a normal item, the items it needs.
async function children(id) {
  const r = await post('GetCollectionDetails', { collectioncount: 1, 'publishedfileids[0]': id });
  const kids = (((r.collectiondetails || [])[0] || {}).children || []).map((c) => String(c.publishedfileid)); if (kids.length) return kids;
  // Steam only lists what a normal item needs on its page.
  const p = await fetch(pageUrl(id), { headers: PAGE_HEADERS, signal: AbortSignal.timeout(30000) }); if (!p.ok) return [];
  const html = await p.text(); const at = html.indexOf('requiredItemsContainer'); if (at < 0) return [];
  const end = html.indexOf('<!-- created by -->', at); const box = html.slice(at, end > 0 ? end : at + 20000);
  return [...new Set([...box.matchAll(/filedetails\/\?id=(\d+)/g)].map((m) => m[1]))].filter((x) => x !== String(id));
}
const card = (d) => ({ id: String(d.publishedfileid), name: String(d.title || '').trim(), description: plain(d.description).slice(0, 220), icon: d.preview_url, downloads: d.subscriptions, size: Number(d.file_size) || 0, url: pageUrl(d.publishedfileid) });

const SORTS = [{ id: 'trend', name: 'Popular this month' }, { id: 'totaluniquesubscribers', name: 'Most subscribed' }, { id: 'mostrecent', name: 'Newest' }, { id: 'lastupdated', name: 'Recently updated' }, { id: 'textsearch', name: 'Best match' }];
// opts: { page, sort, tags: [], section }
async function search(app, q, opts = {}) {
  q = String(q || '').trim();
  const link = /^\d{6,}$/.test(q) ? q : (q.match(/steamcommunity\.com\/\S*[?&]id=(\d{6,})/) || [])[1];
  if (link) { const items = (await details([link])).filter((d) => Number(d.consumer_app_id) === app).map(card); return { items, page: 1, pages: 1, total: items.length }; }
  const page = Math.max(1, Number(opts.page) || 1);
  let sort = SORTS.some((s) => s.id === opts.sort) ? opts.sort : (q ? 'textsearch' : 'trend'); if (sort === 'textsearch' && !q) sort = 'trend';
  const p = new URLSearchParams({ appid: app, searchtext: q, browsesort: sort, section: opts.section || 'readytouseitems', p: page }); if (sort === 'trend') p.set('days', q ? -1 : 30);
  for (const t of opts.tags || []) if (t) p.append('requiredtags[]', t);
  const r = await fetch(`https://steamcommunity.com/workshop/browse/?${p}`, { headers: PAGE_HEADERS, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Steam Workshop: ${r.status} ${r.statusText}`);
  const html = await r.text();
  // The page carries its results as data inside a script. Fall back to the links on it if that ever changes.
  const at = html.search(/total_count\\*"/); const num = (k) => Number((html.slice(Math.max(0, at - 300), at + 60).match(new RegExp(`${k}\\\\*":(\\d+)`)) || [])[1]) || 0;
  let ids = at >= 0 ? [...html.slice(at).matchAll(/publishedfileid\\*":\\*"(\d+)/g)].map((m) => m[1]) : [...html.matchAll(/filedetails\/\?id=(\d+)/g)].map((m) => m[1]);
  ids = [...new Set(ids)].slice(0, PER_PAGE);
  const det = new Map((await details(ids)).map((d) => [String(d.publishedfileid), d]));
  const items = ids.map((id) => det.get(id)).filter((d) => d && Number(d.consumer_app_id) === app).map(card);
  const total = at >= 0 ? num('total_count') : items.length;
  return { items, page, total, pages: Math.max(1, at >= 0 ? num('total_pages') : 1) };
}

const contentRoot = (app, id) => path.join(path.dirname(U.STEAMCMD), 'steamapps', 'workshop', 'content', String(app), String(id));
// Downloads one item, hands its folder to `use`, then deletes the download so it isn't kept twice.
async function withItem(app, id, log, use) {
  const root = contentRoot(app, id); fs.rmSync(root, { recursive: true, force: true });
  await U.steamcmd(['+workshop_download_item', String(app), String(id)], log);
  if (!fs.existsSync(root) || !U.walk(root).length) throw new Error("Steam didn't deliver this item. It may have been removed, or need a Steam account that owns the game.");
  try { return await use(root, U.walk(root)); } finally { clean(app, id); }
}
function clean(app, id) {
  fs.rmSync(contentRoot(app, id), { recursive: true, force: true });
  // Without this record Steam would think the item is still there and skip the next download.
  const ws = path.join(path.dirname(U.STEAMCMD), 'steamapps', 'workshop');
  for (const f of [`appworkshop_${app}.acf`]) fs.rmSync(path.join(ws, f), { force: true });
  for (const d of ['downloads', 'temp']) fs.rmSync(path.join(ws, d), { recursive: true, force: true });
}

module.exports = { search, details, children, card, withItem, pageUrl, plain, SORTS };
