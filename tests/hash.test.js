// The front hash: Node (scripts/front-hash.cjs, used by the bundle check) and Rust (build.rs,
// embedded in the binary) must agree, or the bundle check would call every build stale.
// src-tauri/src/lib.rs checks the Rust side against the same expected value.
import os from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './helpers.js';

const { frontHash } = createRequire(import.meta.url)('../scripts/front-hash.cjs');

test('the Node front hash of the fixture matches the value Rust also checks', () => {
  const want = fs.readFileSync(path.join(ROOT, 'tests/hash-fixture.expected'), 'utf8').trim();
  assert.equal(frontHash(path.join(ROOT, 'tests/hash-fixture')), want);
});

test('hidden files (.DS_Store and the like) do not change the hash', () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'orq-hash-'));
  try {
    fs.cpSync(path.join(ROOT, 'tests/hash-fixture'), dir, { recursive: true });
    const before = frontHash(dir);
    fs.writeFileSync(path.join(dir, '.DS_Store'), 'junk');
    fs.writeFileSync(path.join(dir, 'sub', '.DS_Store'), 'junk');
    assert.equal(frontHash(dir), before);
    fs.writeFileSync(path.join(dir, 'one.txt'), 'b\n');
    assert.notEqual(frontHash(dir), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
