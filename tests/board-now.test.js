// @ts-check
// Victor: the board is the execution, so only Now; Next and Later are planning and live on the
// Roadmap, where each card also says where it is in the execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { str } from '../src/js/html.js';
import { makeI18n } from '../src/js/i18n.js';
import { SCREENS, STATUS, ctx, clone } from './helpers.js';

const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const PT = makeI18n('pt-BR', { now: () => NOW });
const EN = makeI18n('en', { now: () => NOW });
const at = (/** @type {number} */ minAgo) => new Date(NOW - minAgo * 60_000).toISOString();

/** [item, list, state, reason, last_row] in two projects. */
const ROWS = /** @type {[string, string, string, string | null, any][]} */ ([
  ['n-run', 'now', 'running', null, { phase: 'red', attempt: 1, kind: 'start', result: null, at: at(4) }],
  ['n-can', 'now', 'can_start', null, null],
  ['n-wait', 'now', 'waits', 'same_area', null],
  ['n-you', 'now', 'waits_for_person', 'session_refused', { phase: 'red', attempt: 1, kind: 'end', result: 'refused', at: at(30) }],
  ['n-done', 'now', 'done', null, { phase: 'green', attempt: 1, kind: 'end', result: 'ok', at: at(120) }],
  ['x-next', 'next', 'waits', 'not_in_now', null],
  ['x-next2', 'next', 'waits', 'not_in_now', null],
  ['x-later', 'later', 'waits', 'not_in_now', null],
]);

function status(/** @type {typeof ROWS} */ rows = ROWS) {
  const s = clone(STATUS);
  const p = s.projects[0];
  const base = p.items[0];
  const q = { ...clone(p), name: 'other', items: [] };
  p.items = rows.map(([id, , , , row]) => ({ ...clone(base), id, last_row: row }));
  q.items = [{ ...clone(base), id: 'o-later', last_row: null }];
  s.projects = [p, q];
  const e0 = s.entries[0];
  s.entries = rows.map(([id, list, state, reason]) => ({ ...clone(e0), project: p.name, item: id, list, state, reason, text: state }));
  s.entries.push({ ...clone(e0), project: 'other', item: 'o-later', list: 'later', state: 'waits', reason: 'not_in_now', text: 'waits' });
  return s;
}
const render = (/** @type {any} */ screen, /** @type {any} */ over) => str(screen.render(ctx(over)));

test('board: only Now items, and no Next and Later column, in both languages', () => {
  for (const i of [PT, EN]) {
    const h = render(SCREENS.board, { status: status(), i });
    for (const [id, list] of ROWS) assert.equal(h.includes('data-entry="orq/' + id + '"'), list === 'now', id);
    assert.ok(!h.includes('data-entry="other/o-later"'));
    assert.ok(!h.includes('data-col="out"'));
    const cols = [...h.matchAll(/data-col="([a-z_]+)"/g)].map((m) => m[1]);
    assert.deepEqual(cols, ['can_start', 'waits', 'running', 'waits_for_person', 'done']);
  }
});

test('board: a quiet line counts Next and Later, opens the Roadmap, follows the project filter and goes at zero', () => {
  const pt = render(SCREENS.board, { status: status(), i: PT });
  const line = (/** @type {string} */ h) => (h.match(/<p class="[^"]*" data-later="(\d+)">([\s\S]*?)<\/p>/) || []).slice(1);
  const [n, body] = line(pt);
  assert.equal(n, '4');
  assert.match(body, /4 itens em Next e Later/);
  assert.match(body, /<button class="btn link sm" data-act="go" data-v="roadmap">Ver no Roadmap<\/button>/);
  const en = line(render(SCREENS.board, { status: status(), i: EN }));
  assert.match(en[1], /4 items in Next and Later/);
  assert.match(en[1], />See on the Roadmap</);
  // The project filter: only this project's.
  assert.equal(line(render(SCREENS.board, { status: status(), i: PT, scope: 'other' }))[0], '1');
  assert.match(line(render(SCREENS.board, { status: status(), i: PT, scope: 'other' }))[1], /1 item em Next e Later/);
  // None in Next or Later: no line.
  const nowOnly = status(ROWS.filter((r) => r[1] === 'now'));
  nowOnly.entries = nowOnly.entries.filter((/** @type {any} */ e) => e.list === 'now');
  assert.doesNotMatch(render(SCREENS.board, { status: nowOnly, i: PT }), /data-later=/);
});

test('roadmap: Now, Next, Later and Done in that order, each card in its list with its execution badge; a done one in Done, with no badge', () => {
  for (const [i, want] of /** @type {const} */ ([
    [PT, { 'n-run': 'RED|tentativa 1 · há 4 min.', 'n-can': 'Pode começar', 'x-next': 'Espera' }],
    [EN, { 'n-run': 'RED|attempt 1 · 4 min. ago', 'n-can': 'Can start', 'x-next': 'Waits' }],
  ])) {
    const h = render(SCREENS.roadmap, { status: status(), i });
    const lanes = [...h.matchAll(/data-lane="([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(lanes, ['now', 'next', 'later', 'done']);
    const lane = (/** @type {string} */ id) => h.slice(h.indexOf('data-lane="' + id + '"')).split('data-lane=')[1];
    for (const [id, list] of ROWS) assert.ok(lane(id === 'n-done' ? 'done' : list).includes('data-entry="orq/' + id + '"'), id + ' in ' + list);
    assert.ok(lane('later').includes('data-entry="other/o-later"'));
    const card = (/** @type {string} */ id) => h.slice(h.indexOf('data-entry="orq/' + id + '"')).split('data-entry=')[1];
    assert.match(card('n-run'), /<span class="phase ph-red" data-phase="red"[^>]*>RED/);
    for (const [id, text] of Object.entries(want))
      assert.ok(
        card(id)
          .replace(/<[^>]+>/g, '|')
          .replace(/\s*\|[|\s]*/g, '|')
          .includes(text),
        id + ': ' + text,
      );
    assert.match(card('n-you'), /class="badge crit"/);
    assert.ok(!lane('now').includes('n-done') && !card('n-done').split('</section>')[0].includes('class="badge'));
    // The project filter.
    const only = render(SCREENS.roadmap, { status: status(), i, scope: 'other' });
    assert.ok(only.includes('data-entry="other/o-later"') && !only.includes('data-entry="orq/'));
  }
});
