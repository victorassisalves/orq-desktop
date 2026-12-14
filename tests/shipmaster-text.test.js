// @ts-check
// The binary is shipmaster since orq item 123 (orq f1c720b): its text says "shipmaster: …",
// "shipmaster refused: …", "shipmaster pending …", while the schemas stay orq-* v1 and `by`
// stays "orq" (item 124 changes those). fixtures/shipmaster-v1/ holds orq's five v1 examples
// from that commit (scripts/sync-orq-fixtures.sh … fixtures/shipmaster-v1); fixtures/orq-v1/
// holds them as the orq binary still prints them. Nothing in the app may depend on the "orq"
// prefix in a text value (`text`, `next`, `refusal`, the report's sentences): each screen and
// the refusal card drawn from the shipmaster examples must be the one drawn from the orq
// examples, with only those text values changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { str, escape } from '../src/js/html.js';
import { docProblem } from '../src/js/contract.js';
import { outcomeCard } from '../src/js/screens/errors.js';
import { SCREENS, PT, EN, ctx } from './helpers.js';

const SCHEMAS = ['orq-status', 'orq-pending', 'orq-report', 'orq-error', 'orq-answer'];
const load = (/** @type {string} */ dir) =>
  Object.fromEntries(SCHEMAS.map((s) => [s, JSON.parse(readFileSync(new URL('../fixtures/' + dir + '/' + s + '.json', import.meta.url), 'utf8'))]));
const ORQ = load('orq-v1');
const SHIP = load('shipmaster-v1');

/** Every leaf where the two documents differ; they must differ only by a string value. */
function diffs(/** @type {any} */ a, /** @type {any} */ b, path = '') {
  /** @type {[string, string, string][]} */
  const out = [];
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || (a === null) !== (b === null)) throw new Error('type differs at ' + path);
  if (a && typeof a === 'object') {
    const ka = Object.keys(a);
    assert.deepEqual(ka, Object.keys(b), 'keys at ' + path);
    for (const k of ka) out.push(...diffs(a[k], b[k], path + '/' + k));
  } else if (a !== b) {
    if (typeof a !== 'string') throw new Error('a non-string value differs at ' + path);
    out.push([path, a, b]);
  }
  return out;
}

/** The text changes, line by line (a refusal's text has its why and next on lines of their own). */
function swaps() {
  /** @type {[string, string][]} */
  const out = [];
  for (const s of SCHEMAS)
    for (const [, a, b] of diffs(ORQ[s], SHIP[s])) {
      const la = a.split('\n');
      const lb = b.split('\n');
      assert.equal(la.length, lb.length);
      la.forEach((x, k) => x !== lb[k] && out.push([x, lb[k]]));
    }
  // Longest first, so a line is swapped whole before a shorter line inside it.
  return out.sort((x, y) => y[0].length - x[0].length);
}

test('SOURCE: the shipmaster examples come from orq item 123 (f1c720b) or later', () => {
  const src = readFileSync(new URL('../fixtures/shipmaster-v1/SOURCE', import.meta.url), 'utf8');
  assert.match(src, /^commit [0-9a-f]{40}$/m);
  assert.match(src, /^path crates\/shipmaster-cli\/tests\/fixtures\/json-v1$/m);
});

test('the shipmaster examples differ from the orq ones only by text values that say shipmaster', () => {
  const all = SCHEMAS.flatMap((s) => diffs(ORQ[s], SHIP[s]).map(([p, a, b]) => [s + p, a, b]));
  assert.ok(all.length >= 17, 'orq f1c720b changed 17 lines: ' + all.length);
  for (const [p, a, b] of all) {
    assert.match(a, /\borq\b/, p);
    assert.match(b, /\bshipmaster\b/, p);
  }
  // What item 124 changes, not item 123: the schemas and `by`.
  for (const s of SCHEMAS) assert.equal(SHIP[s].schema, s);
  assert.equal(SHIP['orq-error'].by, 'orq');
  for (const kind of /** @type {const} */ (['status', 'pending', 'report'])) assert.equal(docProblem(kind, SHIP['orq-' + kind]), null, kind);
});

/** The orq drawing with only the text values swapped. */
function swapped(/** @type {string} */ h) {
  for (const [a, b] of swaps()) h = h.split(escape(a)).join(escape(b));
  return h;
}

test('each screen draws the shipmaster examples as it draws the orq ones, only the text changed, in both languages', () => {
  const docs = (/** @type {any} */ D, /** @type {any} */ i) => ({
    i,
    status: D['orq-status'],
    pending: D['orq-pending'],
    reports: [{ project: 'p1', path: '/p1', doc: D['orq-report'] }],
  });
  let changed = 0;
  for (const i of [PT, EN])
    for (const [name, m] of Object.entries(SCREENS)) {
      const before = str(m.render(ctx(docs(ORQ, i))));
      const after = str(m.render(ctx(docs(SHIP, i))));
      assert.equal(after, swapped(before), i.locale + ' ' + name);
      if (after !== before) changed++;
    }
  assert.ok(changed > 0, 'some screen shows a changed text (so the swap is really checked)');
});

test('the refusal card reads the same from "shipmaster refused:" as from "orq refused:"', () => {
  const card = (/** @type {any} */ E, /** @type {any} */ i) => {
    const args = Object.fromEntries(Object.entries(E.args).filter(([, v]) => typeof v === 'string'));
    const out = { kind: 'refused', text: E.text, refusal: { what: E.what, why: E.why, next: E.next, code: E.code, by: E.by, args } };
    return str(outcomeCard(i, 'answer …', out));
  };
  for (const i of [PT, EN]) {
    const before = card(ORQ['orq-error'], i);
    const after = card(SHIP['orq-error'], i);
    assert.equal(after, swapped(before), i.locale);
    assert.match(after, /data-code="answer_choice_not_taken"/);
  }
});
