// Generic tracking of installed mods/plugins for an instance: which files belong to which item,
// enable/disable (moves files to hub/data/disabled/<instance>/<item>), and uninstall.
'use strict';
const fs = require('fs');
const path = require('path');
const { DATA, readJSON, writeJSON } = require('./util');

const file = (inst) => path.join(DATA, 'instances', inst.id, 'content.json');
const disabledDir = (inst, id) => path.join(DATA, 'disabled', inst.id, id);

function list(inst) { return readJSON(file(inst), []); }
function save(inst, items) { writeJSON(file(inst), items); }
function find(inst, id) { return list(inst).find((c) => c.id === id); }

function add(inst, item) {
  const items = list(inst).filter((c) => c.id !== item.id);
  items.push({ enabled: true, installedAt: Date.now(), ...item, files: [...new Set(item.files)] });
  save(inst, items);
  return item;
}
function pruneEmpty(start, stop) {
  let d = start;
  while (d.startsWith(stop) && d !== stop) { try { if (fs.readdirSync(d).length) break; fs.rmdirSync(d); } catch { break; } d = path.dirname(d); }
}
function setEnabled(inst, id, enabled) {
  const items = list(inst);
  const it = items.find((c) => c.id === id);
  if (!it) throw new Error('Not found');
  if (it.enabled !== enabled) {
    for (const f of it.files) {
      const live = path.join(inst.dir, f); const off = path.join(disabledDir(inst, id), f);
      const [from, to] = enabled ? [off, live] : [live, off];
      if (!fs.existsSync(from)) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      if (!enabled) pruneEmpty(path.dirname(from), inst.dir);
    }
    it.enabled = enabled;
    save(inst, items);
  }
  return it;
}
function remove(inst, id) {
  const items = list(inst);
  const it = items.find((c) => c.id === id);
  if (!it) return null;
  for (const f of it.files) {
    for (const base of [inst.dir, disabledDir(inst, id)]) {
      const p = path.join(base, f);
      try { fs.rmSync(p, { recursive: true, force: true }); pruneEmpty(path.dirname(p), base); } catch {}
    }
  }
  fs.rmSync(disabledDir(inst, id), { recursive: true, force: true });
  save(inst, items.filter((c) => c.id !== id));
  return it;
}
// Path of a tracked file whether the item is enabled or not.
function filePath(inst, it, rel) {
  return path.join(it.enabled ? inst.dir : disabledDir(inst, it.id), rel);
}
// Files in the instance not tracked by any item (manually added) under the given relative folders.
function untracked(inst, folders, test = () => true) {
  const tracked = new Set(list(inst).flatMap((c) => c.files.map((f) => f.toLowerCase())));
  const out = [];
  for (const rel of folders) {
    const d = path.join(inst.dir, rel);
    if (!fs.existsSync(d)) continue;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isFile() && test(e.name) && !tracked.has(r.toLowerCase())) out.push(r);
    }
  }
  return out;
}

module.exports = { list, save, find, add, setEnabled, remove, filePath, untracked, disabledDir };
