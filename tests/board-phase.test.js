// @ts-check
// The board's Running column, split by where each run is (Victor: "como é que eu sei onde
// exatamente está?"), and the card text that must stay inside the card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { str } from '../src/js/html.js';
import { makeI18n } from '../src/js/i18n.js';
import { stageOf, STAGES } from '../src/js/ui.js';
import { SCREENS, STATUS, ctx, clone } from './helpers.js';

const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const PT = makeI18n('pt-BR', { now: () => NOW });
const EN = makeI18n('en', { now: () => NOW });
const at = (/** @type {number} */ minAgo) => new Date(NOW - minAgo * 60_000).toISOString();

/** The six cases: the item id says which stage it should land in. */
const ROWS = /** @type {[string, any][]} */ ([
  ['spec', { phase: 'draft', attempt: 1, kind: 'start', result: null, at: at(2) }],
  ['red', { phase: 'red', attempt: 1, kind: 'start', result: null, at: at(3) }],
  ['green', { phase: 'green', attempt: 1, kind: 'start', result: null, at: at(3) }],
  ['green-failed', { phase: 'green', attempt: 2, kind: 'end', result: 'failed', at: at(5) }],
  ['fix', { phase: 'fix', attempt: 1, kind: 'start', result: null, at: at(7) }],
  ['pr', { phase: 'green', attempt: 1, kind: 'end', result: 'ok', at: at(90) }],
  ['none', null],
]);

/** A status with one running entry per case, in one project, plus one done entry. */
function runningStatus() {
  const s = clone(STATUS);
  const p = s.projects[0];
  const base = p.items[0];
  p.items = ROWS.map(([id, row]) => ({ ...clone(base), id, areas: 'agent,arch,ci,journal,links,platform', last_row: row }));
  p.items.push({ ...clone(base), id: 'shipped', last_row: { phase: 'green', attempt: 1, kind: 'end', result: 'ok', at: at(600) } });
  const e0 = s.entries[0];
  s.entries = ROWS.map(([id]) => ({
    ...clone(e0),
    project: p.name,
    item: id,
    state: 'running',
    reason: null,
    text: 'running ' + id + ' /a/very/long/path/without/spaces/item-' + id,
  }));
  s.entries.push({ ...clone(e0), project: p.name, item: 'shipped', state: 'done', text: 'done' });
  return s;
}

test('stageOf: the six cases, and only a running entry is ever in PR and CI', () => {
  assert.deepEqual(STAGES, ['spec', 'red', 'green', 'fix', 'pr', 'merge_wait', 'none']);
  for (const [id, row] of ROWS) assert.equal(stageOf({ state: 'running' }, row), id === 'green-failed' ? 'green' : id, id);
  assert.equal(stageOf({ state: 'running' }, { phase: 'green', kind: 'end', result: 'ok' }), 'pr');
  assert.equal(stageOf({ state: 'running' }, {}), 'none', 'a row with no phase');
  assert.equal(stageOf({ state: 'running' }, { phase: 'review' }), 'none', 'a phase orq does not have');
  assert.equal(stageOf({ state: 'done' }, { phase: 'green', kind: 'end', result: 'ok' }), 'green', 'done: the row, no inferred PR stage');
});

test('board: Running is split by stage, in order, with a header and a count, in both languages', () => {
  const s = runningStatus();
  for (const [i, names] of /** @type {const} */ ([
    [PT, ['Spec', 'RED', 'GREEN', 'Fix', 'PR e CI', 'Sem fase']],
    [EN, ['Spec', 'RED', 'GREEN', 'Fix', 'PR and CI', 'No phase']],
  ])) {
    const h = str(SCREENS.board.render(ctx({ status: s, i })));
    const col = h.slice(h.indexOf('data-col="running"'), h.indexOf('</section>\n          </div>', h.indexOf('data-col="running"')) + 1 || undefined);
    const order = [...col.matchAll(/data-stage="([a-z]+)"/g)].map((m) => m[1]);
    // merge_wait comes only from orq's step (item 098), which this document has not.
    assert.deepEqual(
      order,
      STAGES.filter((s) => s !== 'merge_wait'),
      'every stage with a card, in order',
    );
    for (const [k, stage] of STAGES.filter((s) => s !== 'merge_wait').entries()) {
      const head = new RegExp(
        'data-stage="' + stage + '"[^>]*>\\s*<header><span>' + names[k] + '</span><span class="n">' + (stage === 'green' ? 2 : 1) + '</span>',
      );
      assert.match(col.replace(/>\s+</g, '><'), head, stage);
    }
    for (const [id] of ROWS) {
      const want = id === 'green-failed' ? 'green' : id;
      const sec = col.slice(col.indexOf('data-stage="' + want + '"'));
      assert.ok(sec.slice(0, sec.indexOf('</section>')).includes('data-entry="orq/' + id + '"'), id + ' in ' + want);
    }
    assert.doesNotMatch(h.slice(h.indexOf('data-col="done"')), /data-stage=/, 'only Running is split');
  }
});

test('board: each card has a short coloured phase badge, and the attempt and time on a small line under it', () => {
  const s = runningStatus();
  const pt = str(SCREENS.board.render(ctx({ status: s, i: PT })));
  const en = str(SCREENS.board.render(ctx({ status: s, i: EN })));
  const card = (/** @type {string} */ h, /** @type {string} */ id) => h.slice(h.indexOf('data-entry="orq/' + id + '"')).split('data-entry=')[1];
  const badge = (/** @type {string} */ h, /** @type {string} */ id) => {
    const m = card(h, id).match(/<span class="phase ph-([a-z]+)" data-phase="[a-z]+"[^>]*>([^<]*)<\/span>/);
    return m ? [m[1], m[2]] : null;
  };
  const meta = (/** @type {string} */ h, /** @type {string} */ id) => (card(h, id).match(/data-phase-meta>([^<]*)</) || [])[1] || null;
  assert.deepEqual(badge(pt, 'green'), ['green', 'GREEN']);
  assert.equal(meta(pt, 'green'), 'tentativa 1 · há 3 min.');
  assert.deepEqual(badge(en, 'green'), ['green', 'GREEN']);
  assert.equal(meta(en, 'green'), 'attempt 1 · 3 min. ago');
  assert.deepEqual(badge(pt, 'green-failed'), ['green', 'GREEN']);
  assert.equal(meta(pt, 'green-failed'), 'tentativa 2 · ' + PT.label('result', 'failed') + ' · há 5 min.');
  assert.deepEqual(badge(pt, 'pr'), ['pr', 'PR e CI']);
  assert.equal(meta(pt, 'pr'), 'tentativa 1 · há 1 h');
  assert.deepEqual(badge(en, 'spec'), ['spec', 'Spec']);
  assert.equal(meta(en, 'spec'), 'attempt 1 · 2 min. ago');
  // No row: the state badge and no meta line; a done card has its state badge.
  assert.equal(badge(pt, 'none'), null, 'no row, no phase badge');
  assert.equal(meta(pt, 'none'), null);
  assert.match(card(pt, 'none'), /class="badge info">Rodando</);
  assert.equal(badge(pt, 'shipped'), null, 'a done card has its state badge');
  // The raw "GREEN 1 ok 03:23" line stays only in the badge's title, for the exact time.
  assert.doesNotMatch(card(pt, 'green').replace(/title="[^"]*"/g, ''), /GREEN 1/);
  assert.match(card(pt, 'green'), /data-phase="green" title="GREEN 1 /);
});

test('areas are chips that wrap, each with its whole text in title, in the card panel only', () => {
  const card = str(SCREENS.board.render(ctx({ status: runningStatus(), i: PT })));
  assert.doesNotMatch(card.slice(card.indexOf('data-entry="orq/red"')).split('data-entry=')[1], /class="chip"/);
  const h = str(SCREENS.board.render(ctx({ status: runningStatus(), i: PT, detail: 'orq/red' })));
  const c = h.slice(h.indexOf('data-field="areas"'));
  const chips = [...c.matchAll(/<span class="chip" title="([^"]*)">([^<]*)<\/span>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(
    chips.map((x) => x[1]),
    ['agent', 'arch', 'ci', 'journal', 'links', 'platform'],
  );
  for (const [t, v] of chips) assert.equal(t, v);
  assert.doesNotMatch(c, /agent,arch/);
});

test('layout: the card text wraps inside the card, and the board scrolls instead of being cut', () => {
  const css = readFileSync(new URL('../src/css/app.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const rule = (/** @type {string} */ sel) => {
    const m = css.match(new RegExp('(?:^|})\\s*' + sel.replace(/[.#()]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
    return m ? m[1] : '';
  };
  // #view is a flex child: without min-width:0 a wide board widens it past the window, and
  // #app's overflow:hidden cut the Done column off.
  assert.match(rule('#view'), /min-width:\s*0/);
  assert.match(rule('.col'), /min-width:\s*0/);
  assert.match(rule('.kc'), /min-width:\s*0/);
  assert.match(rule('.kc'), /overflow-wrap:\s*anywhere/);
  assert.match(rule('.kc .m'), /flex-wrap:\s*wrap/);
  assert.match(rule('.chip'), /overflow-wrap:\s*anywhere|text-overflow:\s*ellipsis/);
  // macOS hides overlay scrollbars: the board's own is always drawn.
  assert.match(rule('.boardwrap::-webkit-scrollbar'), /height:/);
  assert.match(rule('.boardwrap::-webkit-scrollbar-thumb'), /background/);
});
