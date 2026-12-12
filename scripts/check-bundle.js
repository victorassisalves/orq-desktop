// Confere que o binário dentro do orq.app embute o front atual de src/:
// procura no binário o hash que o build.rs gravou (mesmo FNV-1a 64 de src-tauri/src/front_hash.rs).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
function files(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) files(p, base, out);
    else out.push([Buffer.from(path.relative(base, p).split(path.sep).join('/')), fs.readFileSync(p)]);
  }
  return out;
}
function frontHash(dir) {
  const all = files(dir, dir, []).sort((a, b) => Buffer.compare(a[0], b[0]) || Buffer.compare(a[1], b[1]));
  let h = 0xcbf29ce484222325n;
  const step = b => { h ^= BigInt(b); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; };
  for (const [name, body] of all) { for (const b of name) step(b); step(0); for (const b of body) step(b); step(0); }
  return h.toString(16).padStart(16, '0');
}

const hash = frontHash(path.join(root, 'src'));
const bin = path.join(root, 'src-tauri/target/release/bundle/macos/orq.app/Contents/MacOS/orq-desktop');
if (!fs.existsSync(bin)) { console.error('check-bundle: ' + bin + ' não existe; rode npm run build:app'); process.exit(1); }
if (!fs.readFileSync(bin).includes(Buffer.from(hash))) {
  console.error('check-bundle: o orq.app embute outro front (esperado ' + hash + '). Rode npm run build:app de novo.');
  process.exit(1);
}
console.log('check-bundle: orq.app embute o front atual (' + hash.slice(0, 7) + ')');
