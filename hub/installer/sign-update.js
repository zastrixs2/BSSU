// Signs a release.  node sign-update.js key                          -> makes the key pair once, puts the public half in hub/update.json
//                   node sign-update.js <setup.exe> <build> <notes.txt> <version> -> writes update.json + update.json.sig next to the exe
// The private key lives in %USERPROFILE%\.bssu\update-key.pem. Never upload it. Without it no update reaches installed copies.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const KEY = process.env.BSSU_KEY || path.join(os.homedir(), '.bssu', 'update-key.pem');
const CFG = path.join(__dirname, '..', 'update.json');
const cfg = () => { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { return { url: '', key: '' }; } };
const pub = (k) => crypto.createPublicKey(k).export({ format: 'der', type: 'spki' }).toString('base64');

const [a, build, notes, version] = process.argv.slice(2);
if (a === 'key') {
  if (!fs.existsSync(KEY)) {
    if (cfg().key) throw new Error(`update.json already has a key, but ${KEY} is missing. Restore it from your backup; a new key would cut off everyone's updates.`);
    fs.mkdirSync(path.dirname(KEY), { recursive: true });
    fs.writeFileSync(KEY, crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 });
  }
  fs.writeFileSync(CFG, JSON.stringify({ ...cfg(), key: pub(fs.readFileSync(KEY)) }, null, 2) + '\n');
  console.log(`Key ready: ${KEY}`);
} else {
  const priv = fs.readFileSync(KEY); const exe = fs.readFileSync(a);
  if (pub(priv) !== cfg().key) throw new Error("Your private key doesn't match hub/update.json, so installed copies would refuse this update.");
  if (!/^\d{14}$/.test(build)) throw new Error('Bad build number.');
  if (!/^\d{1,3}\.\d{1,2}$/.test(version)) throw new Error('Bad version number.');
  const data = Buffer.from(JSON.stringify({ build, version, size: exe.length, sha256: crypto.createHash('sha256').update(exe).digest('hex'), notes: fs.readFileSync(notes, 'utf8').replace(/^\ufeff/, '').trim() }, null, 2));
  fs.writeFileSync(path.join(path.dirname(a), 'update.json'), data);
  fs.writeFileSync(path.join(path.dirname(a), 'update.json.sig'), crypto.sign(null, data, priv).toString('base64'));
  console.log(`Signed BSSU ${version} (build ${build})`);
}
