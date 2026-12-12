// The contract with orq's v1 documents: envelope, field types, codes, answer rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { docProblem, actionCode, offeredAnswers, columnOf, COLUMNS, dict, arr, obj } from '../src/js/contract.js';
import { STATUS, STATUS_LOJA, PENDING, PENDING_EMPTY, REPORT, clone, inject } from './helpers.js';

const ALL = /** @type {const} */ ([
  ['status', STATUS],
  ['status', STATUS_LOJA],
  ['pending', PENDING_EMPTY],
  ['pending', PENDING],
  ['report', REPORT],
]);

test('the real fixtures pass the envelope and type checks', () => {
  for (const [kind, doc] of ALL) assert.equal(docProblem(kind, doc), null, kind);
});

test('unknown keys at any depth do not make a document bad', () => {
  for (const [kind, doc] of ALL) assert.equal(docProblem(kind, inject(clone(doc))), null, kind);
});

test('wrong schema, version 2 and a non-object are refused', () => {
  assert.match(docProblem('pending', STATUS), /schema "orq-status", expected "orq-pending"/);
  const v2 = clone(PENDING);
  v2.version = 2;
  assert.match(docProblem('pending', v2), /version 2/);
  assert.match(docProblem('report', []), /not a JSON object/);
  assert.match(docProblem('status', null), /not a JSON object/);
});

test('a field with the wrong type is a bad document, not an empty screen', () => {
  const cases = [
    ['status', (d) => (d.entries = null), /entries is not an array/],
    ['status', (d) => (d.entries = {}), /entries is not an array/],
    ['status', (d) => (d.entries[0].state = 3), /entries\[0\]\.state has the wrong type/],
    ['status', (d) => (d.entries[0] = 'x'), /entries\[0\] is not an object/],
    ['status', (d) => (d.limits = []), /limits is not an object/],
    ['status', (d) => (d.projects[0].name = null), /projects\[0\]\.name/],
    ['status', (d) => (d.projects[0].items = 'x'), /projects\[0\]\.items is not an array/],
    ['pending', (d) => (d.count = '2'), /count has the wrong type/],
    ['pending', (d) => (d.entries[0].action = ['merge']), /entries\[0\]\.action/],
    ['report', (d) => (d.items = 'x'), /items is not an array/],
    ['report', (d) => (d.items[0].attempts[0].cost_usd = '1.2'), /attempts\[0\]\.cost_usd/],
    ['report', (d) => (d.items[0].attempts[0].wall_ms = Infinity), /wall_ms/],
    ['status', (d) => (d.entries[0].answer = { choice: 'retry' }), /entries\[0\]\.answer has the wrong type/],
    ['status', (d) => (d.projects[0].card_gate = 'yes'), /projects\[0\]\.card_gate has the wrong type/],
    ['status', (d) => (d.limits.wip.used = '2'), /limits\.wip\.used/],
    ['status', (d) => (d.slots.sessions[0].state = 1), /slots\.sessions\[0\]\.state/],
    ['status', (d) => (d.projects[0].items[0].card.gaps = 'x'), /card\.gaps is not an array/],
    ['pending', (d) => (d.entries[0].pr = { number: '80' }), /entries\[0\]\.pr\.number/],
    ['pending', (d) => (d.entries[0].command = 'orq run'), /entries\[0\]\.command is not an object/],
    ['report', (d) => (d.items[0].total.results.ok = '3'), /total\.results\.ok/],
    ['report', (d) => (d.shipcraft.items.find((x) => x.prs.length).prs[0].first_round_approved = 'no'), /first_round_approved/],
    ['report', (d) => (d.outside_waits.items[0].waits = {}), /waits is not an array/],
  ];
  const base = { status: STATUS_LOJA, pending: PENDING, report: REPORT };
  for (const [kind, mutate, want] of cases) {
    const d = clone(base[kind]);
    mutate(d);
    assert.match(String(docProblem(kind, d)), want, String(want));
  }
});

test('optional fields may be null or missing', () => {
  const d = clone(PENDING);
  d.entries[0].item = null;
  d.entries[0].why = null;
  delete d.count;
  assert.equal(docProblem('pending', d), null);
});

test("an unknown action reads as read_status; the answers offered are the entry's own answers", () => {
  assert.equal(actionCode('merge'), 'merge');
  assert.equal(actionCode('new_action'), 'read_status');
  assert.equal(actionCode(undefined), 'read_status');
  // orq's `answers` is the rule (item 082): read as given, unknown words dropped, none guessed.
  assert.deepEqual(offeredAnswers({ answers: ['retry', 'hold'] }), ['retry', 'hold']);
  assert.deepEqual(offeredAnswers({ answers: ['hold'] }), ['hold']);
  assert.deepEqual(offeredAnswers({ answers: [] }), []);
  assert.deepEqual(offeredAnswers({ answers: ['retry', '__proto__', 'later_choice', null] }), ['retry']);
  assert.equal(offeredAnswers({}), null, 'an orq before 082: no answers offered');
  assert.equal(offeredAnswers(null), null);
});

test('every entry falls in exactly one board column; an unknown state goes to other', () => {
  for (const doc of [STATUS, STATUS_LOJA]) for (const e of doc.entries) assert.equal(COLUMNS.filter((c) => c.test(e)).length, 1, e.item);
  assert.equal(columnOf({ state: 'paused_new' }), 'other');
  assert.equal(columnOf({ state: 'waits', reason: 'not_in_now' }), 'out');
  assert.equal(columnOf({ state: 'waits', reason: 'area_held' }), 'waits');
});

test('dict has no prototype, so document text cannot reach Object.prototype', () => {
  const d = dict();
  d['__proto__'] = 1;
  d['constructor'] = 2;
  assert.equal(Object.getPrototypeOf(d), null);
  assert.equal(d['__proto__'], 1);
  assert.equal(/** @type {any} */ ({}).polluted, undefined);
  assert.deepEqual(arr('x'), []);
  assert.deepEqual(obj([1]), {});
});
