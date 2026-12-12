// @ts-check
// Small rules the fourth review asked for: orq's median across projects, zero in plurals, the
// choice said in the person's language, the WSL hint in both languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PT, EN, fx } from './helpers.js';
import { outsideMedian } from '../src/js/ui.js';
import { outcomeCard } from '../src/js/screens/errors.js';
import { str } from '../src/js/html.js';

test('the outside-wait median across projects follows orq: merged, closed, dated items; even counts round down', () => {
  const it = (/** @type {number} */ ms, extra = {}) => ({ waited_ms: ms, open: 0, merge_waits_unknown: 0, outside_actions: { merges: 1 }, ...extra });
  assert.equal(outsideMedian([it(1), it(4)]), 2, 'mean of 1 and 4 is 2.5, rounded down');
  assert.equal(
    outsideMedian([it(10), it(1000, { open: 1 }), it(2000, { merge_waits_unknown: 1 }), it(3000, { outside_actions: { merges: 0 } }), it(30)]),
    20,
    'an open wait, an undated merge wait and an item with no merge are left out',
  );
  assert.equal(outsideMedian([]), null);
});

test('zero takes the other form: "0 itens", not "0 item"', () => {
  assert.equal(PT.t('roadmap.n_items', { n: 0 }), '0 itens');
  assert.equal(PT.t('roadmap.n_items', { n: 1 }), '1 item');
  assert.equal(EN.t('roadmap.n_items', { n: 0 }), '0 items');
});

test("a choice orq did not take is said in the person's language", () => {
  const d = fx('orq-error/answer-choice-not-taken.json');
  const out = { kind: 'refused', text: d.text, refusal: { ...d, why: d.why || null, next: d.next || null } };
  const h = str(outcomeCard(PT, 'orq answer', out));
  assert.ok(h.includes(PT.label('choice', d.args.choice)), h);
});

test('the WSL hint exists in both catalogs', () => {
  for (const i of [PT, EN]) assert.ok(i.has('setup.no_orq_wsl_hint'));
  assert.notEqual(PT.t('setup.no_orq_wsl_hint'), EN.t('setup.no_orq_wsl_hint'));
});
