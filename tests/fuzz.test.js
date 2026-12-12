// Markup fuzz: the real documents with random fields swapped for hostile or odd values. A
// document either fails the contract check (and shows as bad_json) or every screen draws it
// without throwing and without letting markup through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { docProblem } from '../src/js/contract.js';
import { str } from '../src/js/html.js';
import { SCREENS, STATUS, STATUS_LOJA, PENDING, REPORT, PT, EN, ctx, clone } from './helpers.js';

const HOSTILE = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  "'><svg onload=alert(1)>",
  null,
  0,
  -1,
  1e308,
  NaN,
  [],
  {},
  true,
  'x'.repeat(2000),
  '__proto__',
  'constructor',
  'ção 漢字 🚀',
  '',
];

/** A small seeded PRNG, so a failure can be replayed. */
function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 2 ** 32;
}

/** Every [parent, key] in a document. */
function slots(v, out = []) {
  if (v && typeof v === 'object') for (const k of Object.keys(v)) (out.push([v, k]), slots(v[k], out));
  return out;
}

function mutate(doc, r, n) {
  const d = clone(doc);
  const all = slots(d);
  for (let k = 0; k < n && all.length; k++) {
    const [parent, key] = all[Math.floor(r() * all.length)];
    parent[key] = HOSTILE[Math.floor(r() * HOSTILE.length)];
  }
  return d;
}

const LEAK = /<(script|img|svg)\b/i; // escaped text (&lt;img ...) is fine; a raw tag is not

test('hostile or odd values never break a screen nor reach the markup', () => {
  const r = rng(20261212);
  let drawn = 0,
    refused = 0;
  for (let round = 0; round < 600; round++) {
    const which = round % 3;
    const base = which === 0 ? (round % 2 ? STATUS : STATUS_LOJA) : which === 1 ? PENDING : REPORT;
    const kind = which === 0 ? 'status' : which === 1 ? 'pending' : 'report';
    const doc = mutate(base, r, 1 + Math.floor(r() * 4));
    if (docProblem(kind, doc)) {
      refused++;
      continue;
    }
    drawn++;
    const over = kind === 'status' ? { status: doc } : kind === 'pending' ? { pending: doc } : { reports: [{ project: 'orq', path: '/p', doc }] };
    for (const [name, m] of Object.entries(SCREENS)) {
      for (const i of [PT, EN]) {
        let h;
        try {
          h = str(m.render(ctx({ i, ...over })));
        } catch (e) {
          assert.fail(`round ${round}, ${kind}, ${name}: ${e instanceof Error ? e.stack : e}`);
        }
        const leak = h.match(LEAK);
        assert.ok(!leak, `round ${round}, ${kind}, ${name}: ${leak && h.slice(Math.max(0, (leak.index ?? 0) - 60), (leak.index ?? 0) + 60)}`);
      }
    }
  }
  assert.ok(drawn > 150 && refused > 30, `drawn ${drawn}, refused ${refused}`);
});
