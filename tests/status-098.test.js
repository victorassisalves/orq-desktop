// @ts-check
// orq item 098 (contract frozen, not on orq's main yet): each `projects[].items[]` of orq-status
// v1 gains `title` (string or null) and `step` (red, draft, green, fix, pr, merge_wait, or null;
// an unknown value reads as null). The app works with and without them: fixtures/
// status-098-keys.json is written by hand from status-real.json with the two keys, and
// status-real.json is the document without them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { str } from '../src/js/html.js';
import { docProblem } from '../src/js/contract.js';
import { makeI18n } from '../src/js/i18n.js';
import { stageOf, STAGES } from '../src/js/ui.js';
import { SCREENS, STATUS, ctx, clone, fx } from './helpers.js';

const KEYS = fx('status-098-keys.json');
const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const PT = makeI18n('pt-BR', { now: () => NOW });
const EN = makeI18n('en', { now: () => NOW });
const item = (/** @type {any} */ s, /** @type {string} */ id) => s.projects[0].items.find((/** @type {any} */ x) => x.id === id);
const entry = (/** @type {any} */ s, /** @type {string} */ id) => s.entries.find((/** @type {any} */ x) => x.item === id);
const card = (/** @type {string} */ h, /** @type {string} */ id) => h.slice(h.indexOf('data-entry="orq/' + id + '"')).split('data-entry=')[1];
const board = (/** @type {any} */ s, i = PT, detail = /** @type {string | null} */ (null)) => str(SCREENS.board.render(ctx({ status: s, i, detail })));

test('both documents are in the contract: with the two keys, without them, and with each odd value', () => {
  assert.equal(docProblem('status', STATUS), null, 'without the keys');
  assert.equal(docProblem('status', KEYS), null, 'with the keys');
  for (const [title, step] of [
    [null, null],
    ['', 'merge_wait'],
    ['t', 'a_step_from_a_later_v1'],
  ]) {
    const s = clone(KEYS);
    Object.assign(item(s, '070'), { title, step });
    assert.equal(docProblem('status', s), null, String(title) + ' / ' + step);
  }
});

test('the title shows under the id, cut with an ellipsis and whole in its tip; empty, null or absent shows nothing', () => {
  for (const i of [PT, EN]) {
    const h = board(KEYS, i);
    const t = item(KEYS, '070').title;
    assert.match(card(h, '070'), new RegExp('<div class="ttl" title="' + t + '" data-title>' + t + '</div>'));
    assert.doesNotMatch(card(h, '071'), /data-title/, 'empty title');
    assert.doesNotMatch(card(board(STATUS, i), '070'), /data-title/, 'no key');
    const n = clone(KEYS);
    item(n, '070').title = null;
    assert.doesNotMatch(card(board(n, i), '070'), /data-title/, 'null title');
  }
  // Escaped, and control characters are not drawn (orq does not clean them).
  const s = clone(KEYS);
  item(s, '070').title = 'a <b>\u0007‮b';
  const c = card(board(s), '070');
  assert.ok(c.includes('a &lt;b&gt;b<'), c.slice(0, 400));
  assert.ok(!c.includes('\u0007') && !c.includes('‮'));
});

test('the panel shows the whole title, and says none when there is none', () => {
  for (const i of [PT, EN]) {
    const h = board(KEYS, i, 'orq/070').replace(/>\s+</g, '><');
    assert.match(h, new RegExp('data-field="title"><dt>' + i.t('detail.title') + '</dt><dd>' + item(KEYS, '070').title + '</dd>'));
    const none = board(STATUS, i, 'orq/070').replace(/>\s+</g, '><');
    assert.match(none, new RegExp('data-field="title"><dt>' + i.t('detail.title') + '</dt><dd><span class="muted">' + i.t('common.none') + '</span>'));
  }
});

test('step decides the stage of a running item; absent, null or unknown falls back to the last row', () => {
  assert.deepEqual(STAGES, ['spec', 'red', 'green', 'fix', 'pr', 'merge_wait', 'none']);
  const running = { state: 'running' };
  const row = { phase: 'green', attempt: 1, kind: 'start', result: null, at: '2026-12-12T11:53:00.000Z' };
  for (const [step, want] of [
    ['draft', 'spec'],
    ['red', 'red'],
    ['green', 'green'],
    ['fix', 'fix'],
    ['pr', 'pr'],
    ['merge_wait', 'merge_wait'],
    [null, 'green'],
    [undefined, 'green'],
    ['ci', 'green'],
    ['merge', 'green'],
    ['a_step_from_a_later_v1', 'green'],
  ])
    assert.equal(stageOf(running, row, step), want, String(step));
  // A step on an entry that is not running is not a stage (liveness is the state, never the step).
  assert.equal(stageOf({ state: 'done' }, { phase: 'fix', kind: 'end', result: 'ok' }, 'merge_wait'), 'fix');
  // A step with no row at all.
  assert.equal(stageOf(running, null, 'pr'), 'pr');
});

test('board: Running groups by step and the badge says it, in both languages; time and attempt stay from the last row', () => {
  const names = {
    'pt-BR': { draft: 'Spec', red: 'RED', green: 'GREEN', fix: 'Fix', pr: 'PR e CI', merge_wait: 'Esperando merge' },
    en: { draft: 'Spec', red: 'RED', green: 'GREEN', fix: 'Fix', pr: 'PR and CI', merge_wait: 'Waiting for merge' },
  };
  const stage = /** @type {Record<string, string>} */ ({ draft: 'spec', red: 'red', green: 'green', fix: 'fix', pr: 'pr', merge_wait: 'merge_wait' });
  for (const i of [PT, EN]) {
    for (const step of Object.keys(stage)) {
      const s = clone(KEYS);
      item(s, '070').step = step;
      item(s, '070').last_row = { phase: 'green', attempt: 2, kind: 'start', result: null, at: new Date(NOW - 7 * 60_000).toISOString() };
      const h = board(s, i);
      const want = stage[step];
      assert.match(
        h,
        new RegExp('data-stage="' + want + '"[^>]*>\\s*<header><span>' + names[/** @type {'en'} */ (i.locale)][/** @type {'pr'} */ (step)] + '</span>'),
        step,
      );
      const c = card(h, '070');
      assert.match(
        c,
        new RegExp(
          '<span class="phase ph-' + want + '" data-phase="' + want + '"[^>]*>' + names[/** @type {'en'} */ (i.locale)][/** @type {'pr'} */ (step)] + '</span>',
        ),
        step,
      );
      assert.match(c, new RegExp('data-phase-meta>' + i.t('ui.attempt', { n: 2 }) + ' · ' + i.ago(new Date(NOW - 7 * 60_000).toISOString(), true) + '<'), step);
    }
    // Unknown and null: the last row's stage (GREEN started).
    for (const step of ['a_step_from_a_later_v1', null]) {
      const s = clone(KEYS);
      item(s, '070').step = step;
      assert.match(card(board(s, i), '070'), /data-phase="green"/, String(step));
    }
  }
  // Without the keys, as before.
  assert.match(card(board(STATUS), '070'), /data-phase="green"/);
});

test('the roadmap card shows the title and the step badge too', () => {
  const s = clone(KEYS);
  item(s, '070').step = 'merge_wait';
  const h = str(SCREENS.roadmap.render(ctx({ status: s, i: PT })));
  const c = card(h, '070');
  assert.match(c, /data-title>orq queue --notify/);
  assert.match(c, /data-phase="merge_wait"[^>]*>Esperando merge</);
  assert.equal(entry(s, '070').state, 'running');
});

test('a held item lock with a step and no queue entry: every screen draws, no card on the board, the item on Projects', () => {
  const s = clone(KEYS);
  const p = s.projects[0];
  p.items.push({ ...clone(item(s, '070')), id: '099', title: 'a bare item', step: 'pr', item_lock: { ...item(s, '070').item_lock, held: true } });
  assert.equal(docProblem('status', s), null);
  for (const i of [PT, EN])
    for (const [name, screen] of Object.entries(SCREENS)) {
      const h = str(/** @type {any} */ (screen).render(ctx({ status: s, i })));
      // A screen that throws fails here: drawing is the check.
      if (name === 'board' || name === 'roadmap') assert.ok(!h.includes('data-entry="orq/099"'), name + ': no entry, no card');
    }
  assert.match(str(SCREENS.projetos.render(ctx({ status: s, i: PT }))), /099/);
});
