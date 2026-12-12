// @ts-check
// orq's own examples of its five v1 documents (orq item 085; fixtures/orq-v1/, copied by
// scripts/sync-orq-fixtures.sh, commit in fixtures/orq-v1/SOURCE). orq's rule (ADR-012,
// json-snapshots amendment): they change only by a new key or a text value; a key is never
// renamed, removed, or given another type. So each must pass SHAPES and draw every screen
// with no error, as it is and with a new key anywhere. If SHAPES refuses a real example, the
// app is wrong. orq-error and orq-answer are read by the backend: src-tauri checks them too
// (orq.rs, commands.rs); here the refusal is drawn as the backend passes it on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { str } from '../src/js/html.js';
import { docProblem, CODES } from '../src/js/contract.js';
import { outcomeCard } from '../src/js/screens/errors.js';
import { SCREENS, PT, EN, ctx, clone, inject } from './helpers.js';

const v1 = (/** @type {string} */ schema) => JSON.parse(readFileSync(new URL('../fixtures/orq-v1/' + schema + '.json', import.meta.url), 'utf8'));
const STATUS = v1('orq-status');
const PENDING = v1('orq-pending');
const REPORT = v1('orq-report');
const ERROR = v1('orq-error');
const ANSWER = v1('orq-answer');

test('SOURCE names the orq commit the examples came from', () => {
  const src = readFileSync(new URL('../fixtures/orq-v1/SOURCE', import.meta.url), 'utf8');
  assert.match(src, /^commit [0-9a-f]{40}$/m);
});

test("SHAPES takes each of orq's real v1 examples, as it is and with a new key anywhere", () => {
  for (const [kind, doc] of /** @type {const} */ ([
    ['status', STATUS],
    ['pending', PENDING],
    ['report', REPORT],
  ])) {
    assert.equal(docProblem(kind, doc), null, kind);
    assert.equal(docProblem(kind, inject(clone(doc))), null, kind + ' with new keys');
  }
});

test("the eight screens draw orq's real examples with no error, in both languages", () => {
  const reports = [{ project: 'p1', path: '/p1', doc: REPORT }];
  for (const i of [PT, EN])
    for (const [name, m] of Object.entries(SCREENS)) {
      for (const over of [
        { i, status: STATUS, pending: PENDING, reports },
        { i, status: inject(clone(STATUS)), pending: inject(clone(PENDING)), reports: [{ ...reports[0], doc: inject(clone(REPORT)) }] },
      ]) {
        const h = str(m.render(ctx(over)));
        assert.ok(h.length > 100, name);
        assert.ok(!h.includes('data-kind="bad_doc"') && !h.includes('class="card refusal"'), name + ': an error card');
        assert.ok(
          !h.includes('undefined') && !h.includes('[object Object]') && !h.includes('NaN'),
          name + ': ' + h.match(/.{40}(undefined|\[object Object\]|NaN).{40}/)?.[0],
        );
      }
    }
});

test("every code in the real examples has the app's label", () => {
  const missing = [];
  for (const e of STATUS.entries) if (!CODES.state.includes(e.state)) missing.push('state ' + e.state);
  for (const e of PENDING.entries) if (e.reason != null && !CODES.reason.includes(e.reason)) missing.push('reason ' + e.reason);
  assert.ok(CODES.refusal_code.includes(ERROR.code), 'refusal_code ' + ERROR.code);
  assert.deepEqual(missing, []);
});

test("orq's real refusal, as the backend passes it on, is a sentence in both languages", () => {
  // orq.rs parse_error_doc: what, why, next, code, by, and the args that are strings.
  const args = Object.fromEntries(Object.entries(ERROR.args).filter(([, v]) => typeof v === 'string'));
  const out = { kind: 'refused', text: ERROR.text, refusal: { what: ERROR.what, why: ERROR.why, next: ERROR.next, code: ERROR.code, by: ERROR.by, args } };
  for (const i of [PT, EN]) {
    const h = str(outcomeCard(i, 'orq answer …', out));
    assert.match(h, new RegExp('data-code="' + ERROR.code + '"'));
    assert.ok(!h.includes('refusal_code.' + ERROR.code), i.locale + ': no missing key');
    assert.ok(!h.includes('{'), i.locale + ': every argument filled: ' + h.match(/.{30}\{.{30}/)?.[0]);
  }
});

test('orq-answer: the fields the backend checks are there, with their types', () => {
  assert.equal(ANSWER.schema, 'orq-answer');
  assert.equal(ANSWER.version, 1);
  assert.equal(typeof ANSWER.file, 'string');
  for (const k of ['id', 'choice', 'at', 'at_row']) assert.equal(typeof ANSWER.answer[k], 'string', k);
  assert.ok(['retry', 'hold'].includes(ANSWER.answer.choice));
});

test('the real examples reach the screens: every Now entry on the board, every entry on the roadmap, every pending entry in the inbox', () => {
  const board = str(SCREENS.board.render(ctx({ status: STATUS, pending: PENDING })));
  const roadmap = str(SCREENS.roadmap.render(ctx({ status: STATUS, pending: PENDING })));
  for (const e of STATUS.entries) {
    const key = 'data-entry="' + e.project + '/' + e.item + '"';
    assert.equal(board.includes(key), e.list === 'now', 'board: ' + e.project + '/' + e.item);
    assert.ok(roadmap.includes(key), 'roadmap: ' + e.project + '/' + e.item);
  }
  const inbox = str(SCREENS.inbox.render(ctx({ status: STATUS, pending: PENDING })));
  for (const e of PENDING.entries) assert.ok(inbox.includes('data-id="' + e.id + '"'), e.id);
});
