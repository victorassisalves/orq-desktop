// @ts-check
// orq item 133 (feca3aa): each shipmaster-status entry gains `closure`, null or how a migration
// closed a done item: { at, by: "migration", evidence: { source, ref } }. The done card says
// "fechado na migração · PR 22" or "· trava <id>" (ADR-017, question b). fixtures/shipmaster-133/
// holds orq's real goldens, where every closure is null; the filled values are those of orq's own
// crates/shipmaster-cli/tests/status_closed.rs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { str } from '../src/js/html.js';
import { docProblem } from '../src/js/contract.js';
import { closureText } from '../src/js/ui.js';
import { SCREENS, PT, EN, ctx, clone, fx, fxText } from './helpers.js';

const GOLDEN = fx('shipmaster-133/shipmaster-status.json');
const AT = '2026-12-16T12:00:00.000Z';
const closure = (/** @type {string} */ source, /** @type {string} */ ref) => ({ at: AT, by: 'migration', evidence: { source, ref } });
/** The golden with its first entry in `state` and with `c` as its closure (undefined: no key). */
const withClosure = (/** @type {any} */ c, state = 'done') => {
  const s = clone(GOLDEN);
  const e = s.entries[0];
  Object.assign(e, { state, reason: null, start: null, closure: c });
  if (c === undefined) delete e.closure;
  return s;
};
const key = GOLDEN.entries[0].project + '/' + GOLDEN.entries[0].item;
const draw = (/** @type {'board' | 'roadmap'} */ screen, /** @type {any} */ status, i = PT, detail = /** @type {string | null} */ (null), boardBy = 'status') =>
  str(SCREENS[screen].render(ctx(/** @type {any} */ ({ status, i, detail, boardBy, pending: null, reports: [] }))));
const marks = (/** @type {string} */ h) => [...h.matchAll(/data-closure>([^<]*)</g)].map((m) => m[1]);

test('the real golden comes from feca3aa, has the key on every entry, all null, and reads', () => {
  assert.match(fxText('shipmaster-133/SOURCE'), /^commit feca3aa/);
  assert.equal(GOLDEN.entries.length, 5);
  for (const e of GOLDEN.entries) assert.equal(e.closure, null, e.item);
  assert.equal(docProblem('status', GOLDEN), null);
  for (const screen of /** @type {const} */ (['board', 'roadmap'])) assert.deepEqual(marks(draw(screen, GOLDEN)), []);
});

test('a missing key (0.47.0 and older) reads and draws as null', () => {
  const without = clone(GOLDEN);
  for (const e of without.entries) delete e.closure;
  assert.equal(docProblem('status', without), null);
  for (const i of [PT, EN])
    for (const screen of /** @type {const} */ (['board', 'roadmap'])) {
      assert.equal(draw(screen, without, i, key), draw(screen, GOLDEN, i, key), screen);
      assert.equal(draw(screen, withClosure(undefined), i, key), draw(screen, withClosure(null), i, key), screen + ' done');
    }
});

test('a done card, its roadmap row and its panel say how it was closed', () => {
  const cases = /** @type {const} */ ([
    [closure('pr', '22'), 'fechado na migração · PR 22', 'closed in the migration · PR 22'],
    [closure('shipcraft-report', '66a3beb6a1da'), 'fechado na migração · trava 66a3beb6a1da', 'closed in the migration · lock 66a3beb6a1da'],
    [closure('ledger', 'r-7'), 'fechado na migração · ledger r-7', 'closed in the migration · ledger r-7'],
  ]);
  for (const [c, pt, en] of cases) {
    const s = withClosure(c);
    assert.equal(docProblem('status', s), null);
    for (const [i, text] of /** @type {const} */ ([
      [PT, pt],
      [EN, en],
    ])) {
      assert.deepEqual(marks(draw('board', s, i)), [text]);
      assert.deepEqual(marks(draw('board', s, i, null, 'phase')), [text], 'by phase');
      assert.deepEqual(marks(draw('roadmap', s, i)), [text]);
      const panel = draw('board', s, i, key).split('data-field="closure"')[1];
      assert.ok(panel && panel.slice(0, 200).includes('<dd>' + text + '</dd>'), panel);
    }
  }
});

test('the closing time is never drawn: it is not the delivery date', () => {
  const other = closure('pr', '22');
  other.at = '2031-01-02T03:04:05.000Z';
  for (const screen of /** @type {const} */ (['board', 'roadmap']))
    assert.equal(draw(screen, withClosure(other), PT, key), draw(screen, withClosure(closure('pr', '22')), PT, key));
});

test('only a done entry shows it; partial or hostile evidence stays plain text', () => {
  for (const state of ['running', 'waits', 'waits_for_person', 'can_start'])
    assert.deepEqual(marks(draw('board', withClosure(closure('pr', '22'), state))), [], state);
  const t = (/** @type {any} */ c) => closureText(PT, { state: 'done', closure: c });
  assert.equal(t({ at: AT, by: 'migration', evidence: null }), 'fechado na migração');
  assert.equal(t({ by: 'migration', evidence: { source: 'pr', ref: null } }), 'fechado na migração · pr');
  assert.equal(t({ by: 'someone', evidence: { source: 'pr', ref: '22' } }), 'fechado · PR 22');
  const h = draw('board', withClosure(closure('<b>x</b>', '‮<i>1')));
  assert.ok(!h.includes('<b>x</b>') && !h.includes('<i>1') && !h.includes('‮'));
  assert.ok(h.includes('&lt;b&gt;x'));
});
