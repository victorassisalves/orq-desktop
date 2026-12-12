// Hash of a folder: the same FNV-1a 64 as src-tauri/src/front_hash.rs (relative path, NUL,
// content, NUL, sorted; hidden files left out). A Rust test and a Node test pin both
// implementations to tests/hash-fixture.expected.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function files(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) files(p, base, out);
    else out.push([Buffer.from(path.relative(base, p).split(path.sep).join('/')), fs.readFileSync(p)]);
  }
  return out;
}

function frontHash(dir) {
  const all = files(dir, dir, []).sort((a, b) => Buffer.compare(a[0], b[0]) || Buffer.compare(a[1], b[1]));
  let h = 0xcbf29ce484222325n;
  const step = (b) => {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  };
  for (const [name, body] of all) {
    for (const b of name) step(b);
    step(0);
    for (const b of body) step(b);
    step(0);
  }
  return h.toString(16).padStart(16, '0');
}

module.exports = { frontHash };
if (require.main === module) console.log(frontHash(process.argv[2] || path.join(__dirname, '..', 'src')));
