// @ts-check
// orq item 124 (docs/items/item-124-json-documents-are-shipmaster.md): the six documents are
// named shipmaster-status, -pending, -report, -error, -answer and -watch, each a new schema at
// version 1 with no key, type or other value changed, and the program's own refusals say
// "by":"shipmaster" (a tool's by, shipcraft, git or gh, stays). The binary prints only the new
// names. For one release the app takes orq-X and shipmaster-X v1 as the same document, and
// both "orq" and "shipmaster" as the program itself. The variant here is the goldens with the
// schema and the program's `by` swapped (as bbb9fc7 swapped the text): every screen and refusal
// card must draw exactly as from the orq names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { str } from '../src/js/html.js';
import { docProblem, schemaIs, isSelf } from '../src/js/contract.js';
import { outcomeCard } from '../src/js/screens/errors.js';
import { SCREENS, PT, EN, ctx } from './helpers.js';

const read = (/** @type {string} */ p) => JSON.parse(readFileSync(new URL('../fixtures/' + p, import.meta.url), 'utf8'));
const NAMES = ['orq-status', 'orq-pending', 'orq-report', 'orq-error', 'orq-answer'];
const SHIP = Object.fromEntries(NAMES.map((s) => [s, read('shipmaster-v1/' + s + '.json')]));
const WATCH = ['live', 'finished', 'dead', 'no-run', 'paged'].map((s) => read('orq-watch/orq-watch-' + s + '.json'));
const ERRORS = readdirSync(new URL('../fixtures/orq-error', import.meta.url)).map((f) => read('orq-error/' + f));

/** The item-124 variant: the schema renamed, the program's own `by` renamed, nothing else. */
const as124 = (/** @type {any} */ d) => {
  const v = JSON.parse(JSON.stringify(d));
  v.schema = String(d.schema).replace(/^orq-/, 'shipmaster-');
  if (v.by === 'orq') v.by = 'shipmaster';
  return v;
};

test('schemaIs takes both prefixes of the same document, and nothing near them', () => {
  for (const kind of /** @type {const} */ (['status', 'pending', 'report', 'watch'])) {
    assert.ok(schemaIs('orq-' + kind, kind) && schemaIs('shipmaster-' + kind, kind), kind);
    for (const bad of [
      'Shipmaster-' + kind,
      'shipmaster' + kind,
      'shipmaster-' + kind + ' ',
      kind,
      'orq-shipmaster-' + kind,
      'shipcraft-' + kind,
      null,
      undefined,
      1,
    ])
      assert.ok(!schemaIs(bad, kind), kind + ' ' + String(bad));
  }
  assert.ok(!schemaIs('shipmaster-status', 'pending'));
});

test('the renamed goldens pass the check; a wrong kind or version under the new name fails', () => {
  for (const kind of /** @type {const} */ (['status', 'pending', 'report'])) {
    const d = as124(SHIP['orq-' + kind]);
    assert.equal(d.schema, 'shipmaster-' + kind);
    assert.equal(docProblem(kind, d), null, kind);
    assert.equal(docProblem(kind, SHIP['orq-' + kind]), null, kind + ' (orq name)');
    assert.equal(docProblem(kind, { ...d, version: 2 }), 'version 2 of orq-' + kind + '; this app reads version 1 only');
  }
  for (const w of WATCH) assert.equal(docProblem('watch', as124(w)), null, 'watch');
  assert.match(docProblem('pending', as124(SHIP['orq-status'])) || '', /schema "shipmaster-status", expected "orq-pending" or "shipmaster-pending"/);
});

test('"orq" and "shipmaster" are both the program; a tool is not', () => {
  assert.ok(isSelf('orq') && isSelf('shipmaster'));
  for (const by of ['shipcraft', 'git', 'gh', 'Shipmaster', '', null]) assert.ok(!isSelf(by), String(by));
});

test('each screen draws the item-124 goldens exactly as the orq-named ones, in both languages', () => {
  const docs = (/** @type {(d: any) => any} */ f, /** @type {any} */ i) => ({
    i,
    status: f(SHIP['orq-status']),
    pending: f(SHIP['orq-pending']),
    reports: [{ project: 'p1', path: '/p1', doc: f(SHIP['orq-report']) }],
  });
  for (const i of [PT, EN])
    for (const [name, m] of Object.entries(SCREENS)) {
      const before = str(m.render(ctx(docs((d) => d, i))));
      assert.equal(str(m.render(ctx(docs(as124, i)))), before, i.locale + ' ' + name);
      assert.doesNotMatch(before, /data-kind="(bad|error)"|class="card err/, i.locale + ' ' + name + ' reads');
    }
});

test('a refusal card reads the same with "by":"shipmaster" as with "by":"orq"; a tool still shows as passed on', () => {
  const card = (/** @type {any} */ E, /** @type {any} */ i) => {
    const args = Object.fromEntries(Object.entries(E.args || {}).filter(([, v]) => typeof v === 'string'));
    const out = { kind: 'refused', text: E.text, refusal: { what: E.what, why: E.why || null, next: E.next || null, code: E.code, by: E.by, args } };
    return str(outcomeCard(i, 'status …', out));
  };
  let tools = 0;
  for (const E of [SHIP['orq-error'], ...ERRORS]) {
    const ship = as124(E);
    assert.equal(ship.by, E.by === 'orq' ? 'shipmaster' : E.by);
    for (const i of [PT, EN]) assert.equal(card(ship, i), card(E, i), i.locale + ' ' + E.code);
    if (E.by !== 'orq') {
      tools++;
      assert.match(card(ship, EN), /data-by/, 'a tool refusal still says who refused');
    }
  }
  assert.ok(tools > 0, 'a tool refusal is among the goldens');
});
