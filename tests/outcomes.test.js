// @ts-check
// fixtures/outcomes.json is written by the Rust test every_outcome_kind_matches_the_front_fixture
// from orq.rs's own `Outcome`: one value of each kind, as the front receives it. These tests tie
// the front's types (OUTCOME_KEYS, types/shapes.d.ts) and its card to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fx, PT, EN } from './helpers.js';
import { OUTCOME_KEYS, outcomeCard } from '../src/js/screens/errors.js';
import { str } from '../src/js/html.js';

const ALL = fx('outcomes.json');

test('every outcome kind the backend sends has the keys the front types say, and no others', () => {
  assert.deepEqual(ALL.map((/** @type {any} */ o) => o.kind).sort(), Object.keys(OUTCOME_KEYS).sort(), 'the same kinds');
  for (const o of ALL) {
    const keys = Object.keys(o)
      .filter((k) => k !== 'kind')
      .sort();
    assert.deepEqual(keys, [...OUTCOME_KEYS[/** @type {keyof typeof OUTCOME_KEYS} */ (o.kind)]].sort(), o.kind);
  }
  const refused = ALL.find((/** @type {any} */ o) => o.kind === 'refused');
  assert.deepEqual(Object.keys(refused.refusal).sort(), ['args', 'by', 'code', 'next', 'what', 'why'], 'Refusal in shapes.d.ts');
});

test('every outcome kind renders a titled card in both languages, with no placeholder left', () => {
  for (const o of ALL) {
    if (o.kind === 'ok') continue;
    for (const i of [PT, EN]) {
      const h = str(outcomeCard(i, 'orq x', o));
      assert.match(h, new RegExp('data-kind="' + o.kind + '"'));
      assert.doesNotMatch(h, /\{[a-z_]+\}|undefined|\[object Object\]/, o.kind);
    }
  }
});
