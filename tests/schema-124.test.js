// @ts-check
// orq item 124 (orq b7326b5, PR 168): the six documents are named shipmaster-status, -pending,
// -report, -error, -answer and -watch, each a new schema at version 1 with no key, type or other
// value changed, and the program's own refusals say "by":"shipmaster" (a tool's by, shipcraft,
// git or gh, stays). The binary prints only the new names. fixtures/shipmaster-124/ holds orq's
// real goldens from that commit (scripts/sync-orq-fixtures.sh … b7326b5 fixtures/shipmaster-124).
// For one release the app also takes the orq-* names: fixtures/shipmaster-v1/ (item 123, the
// same documents named orq-*) and fixtures/orq-watch/ stay as that compatibility case. Every
// screen, refusal card and watch check must read both the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { str } from '../src/js/html.js';
import { docProblem, schemaIs, isSelf } from '../src/js/contract.js';
import { outcomeCard } from '../src/js/screens/errors.js';
import { SCREENS, PT, EN, ctx } from './helpers.js';

const read = (/** @type {string} */ p) => JSON.parse(readFileSync(new URL('../fixtures/' + p, import.meta.url), 'utf8'));
const DOCS = ['status', 'pending', 'report', 'error', 'answer'];
const STATES = ['live', 'finished', 'dead', 'no-run', 'paged'];
/** Item 124's real goldens, by bare name. */
const NEW = Object.fromEntries([...DOCS, ...STATES.map((s) => 'watch-' + s)].map((n) => [n, read('shipmaster-124/shipmaster-' + n + '.json')]));
/** The same documents under the orq-* names (item 123, and the watch goldens of orq 3152a17). */
const OLD = Object.fromEntries([
  ...DOCS.map((n) => [n, read('shipmaster-v1/orq-' + n + '.json')]),
  ...STATES.map((s) => ['watch-' + s, read('orq-watch/orq-watch-' + s + '.json')]),
]);

/** What item 124 changed: the schema's prefix, and the program's own `by`. */
const as124 = (/** @type {any} */ d) => {
  const v = JSON.parse(JSON.stringify(d));
  v.schema = String(d.schema).replace(/^orq-/, 'shipmaster-');
  if (v.by === 'orq') v.by = 'shipmaster';
  return v;
};

test('SOURCE: the shipmaster-* goldens come from orq item 124 (b7326b5)', () => {
  const src = readFileSync(new URL('../fixtures/shipmaster-124/SOURCE', import.meta.url), 'utf8');
  assert.match(src, /^commit b7326b5[0-9a-f]{33}$/m);
  assert.match(src, /^path crates\/shipmaster-cli\/tests\/fixtures\/json-v1$/m);
});

test("the real goldens differ from the orq-* ones only by the schema prefix and the program's by", () => {
  for (const n of Object.keys(NEW)) {
    assert.equal(NEW[n].schema, 'shipmaster-' + n.replace(/-(live|finished|dead|no-run|paged)$/, ''), n);
    assert.deepEqual(NEW[n], as124(OLD[n]), n);
  }
  assert.equal(OLD.error.by, 'orq');
  assert.equal(NEW.error.by, 'shipmaster');
});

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

test('both names pass the check; a wrong kind or version under the new name fails', () => {
  for (const kind of /** @type {const} */ (['status', 'pending', 'report'])) {
    assert.equal(docProblem(kind, NEW[kind]), null, kind);
    assert.equal(docProblem(kind, OLD[kind]), null, kind + ' (orq name)');
    assert.equal(docProblem(kind, { ...NEW[kind], version: 2 }), 'version 2 of orq-' + kind + '; this app reads version 1 only');
  }
  for (const s of STATES) {
    assert.equal(docProblem('watch', NEW['watch-' + s]), null, s);
    assert.equal(docProblem('watch', OLD['watch-' + s]), null, s + ' (orq name)');
  }
  assert.match(docProblem('pending', NEW.status) || '', /schema "shipmaster-status", expected "orq-pending" or "shipmaster-pending"/);
});

test('"orq" and "shipmaster" are both the program; a tool is not', () => {
  assert.ok(isSelf('orq') && isSelf('shipmaster'));
  for (const by of ['shipcraft', 'git', 'gh', 'Shipmaster', '', null]) assert.ok(!isSelf(by), String(by));
});

test('each screen draws the real shipmaster-* goldens exactly as the orq-* ones, in both languages', () => {
  const docs = (/** @type {any} */ D, /** @type {any} */ i) => ({
    i,
    status: D.status,
    pending: D.pending,
    reports: [{ project: 'p1', path: '/p1', doc: D.report }],
  });
  for (const i of [PT, EN])
    for (const [name, m] of Object.entries(SCREENS)) {
      const before = str(m.render(ctx(docs(OLD, i))));
      assert.equal(str(m.render(ctx(docs(NEW, i)))), before, i.locale + ' ' + name);
      assert.doesNotMatch(before, /data-kind="(bad|error)"|class="card err/, i.locale + ' ' + name + ' reads');
    }
});

test('the refusal card reads the same from "by":"shipmaster" as from "by":"orq"; a tool still shows as passed on', () => {
  const card = (/** @type {any} */ E, /** @type {any} */ i) => {
    const args = Object.fromEntries(Object.entries(E.args || {}).filter(([, v]) => typeof v === 'string'));
    const out = { kind: 'refused', text: E.text, refusal: { what: E.what, why: E.why || null, next: E.next || null, code: E.code, by: E.by, args } };
    return str(outcomeCard(i, 'answer …', out));
  };
  for (const i of [PT, EN]) {
    const h = card(NEW.error, i);
    assert.equal(h, card(OLD.error, i), i.locale);
    assert.match(h, /data-code="answer_choice_not_taken"/);
    assert.doesNotMatch(h, /data-by/, i.locale + ': the program itself is never "passed on"');
  }
  const tool = read('orq-error/report-refused-by-shipcraft.json');
  assert.equal(tool.by, 'shipcraft');
  assert.match(card(tool, EN), /data-by[^>]*>shipcraft refused; shipmaster passed it on/);
});
