// @ts-check
// A long Board list shows 10 cards and "Ver mais"; Concluído shows the newest first. The header
// keeps the whole count, and Rodando is never cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { emptyFilter } from '../src/js/filters.js';
import { PAGE } from '../src/js/screens/board.js';
import { SCREENS, EN, ctx, clone, fx } from './helpers.js';

const BASE = fx('shipmaster-135/shipmaster-status.json');
const P = BASE.projects[0].name;
/** A queue of `n` items in one state, numbered 1 to n in the file's order, and `out` closed in the migration. */
function queue(/** @type {number} */ n, /** @type {string} */ state, out = 0) {
  const s = clone(BASE);
  const e0 = { ...clone(BASE.entries[0]), reason: null, start: null, answer: null, closure: null, step: null };
  const it0 = clone(BASE.projects[0].items[0]);
  const closure = { at: '2026-12-16T12:00:00.000Z', by: 'migration', evidence: { source: 'pr', ref: '9' } };
  const make = (/** @type {number} */ k, /** @type {number} */ from, over = {}) => ({ ...clone(e0), item: String(from + k), list: 'now', state, ...over });
  s.entries = [
    ...Array.from({ length: n }, (_, k) => make(k, 1)),
    ...Array.from({ length: out }, (_, k) => make(k, 501, { list: 'unlisted', listed: false, state: 'done', closure })),
  ];
  s.projects = [
    {
      ...s.projects[0],
      in_progress: [],
      items: s.entries.map((/** @type {any} */ e) => ({ ...clone(it0), id: e.item, title: 'T' + e.item, display_id: null })),
    },
  ];
  return s;
}
const draw = (/** @type {any} */ status, over = {}) =>
  str(SCREENS.board.render(ctx({ status, pending: null, reports: null, view: 'board', filter: emptyFilter(), ...over })));
const col = (/** @type {string} */ h, /** @type {string} */ id) => h.split('data-col="' + id + '"')[1].split('data-col=')[0];
const ids = (/** @type {string} */ h) => [...h.matchAll(/data-entry="[^"/]*\/([^"]+)"/g)].map((m) => Number(m[1]));
const down = (/** @type {number} */ from, /** @type {number} */ n) => Array.from({ length: n }, (_, k) => from - k);

test('Concluído shows the 10 newest, the rest behind "Ver mais", and the header counts them all', () => {
  const d = col(draw(queue(44, 'done')), 'done');
  assert.deepEqual(ids(d), down(44, PAGE));
  assert.match(d, /<span class="n">44</);
  assert.match(d, /Ver mais 10 \(faltam 34\)/);
  assert.ok(!d.includes('Ver menos'));
  assert.match(col(draw(queue(44, 'done'), { i: EN }), 'done'), /Show 10 more \(34 left\)/);
  const last = col(draw(queue(44, 'done'), { more: { done: 40 } }), 'done');
  assert.equal(ids(last).length, 40);
  assert.match(last, /Ver mais 4 \(faltam 4\)/);
  const all = col(draw(queue(44, 'done'), { more: { done: 50 } }), 'done');
  assert.equal(ids(all).length, 44);
  assert.ok(!all.includes('data-act="more"') && all.includes('Ver menos'));
});

test('10 cards or fewer have no button; the other columns keep the file order; Rodando is never cut', () => {
  assert.ok(!draw(queue(PAGE, 'done')).includes('data-more='));
  const start = col(draw(queue(12, 'can_start')), 'can_start');
  assert.deepEqual(ids(start), down(10, 10).reverse());
  assert.match(start, /Ver mais 2 \(faltam 2\)/);
  const run = col(draw(queue(12, 'running')), 'running');
  assert.equal(ids(run).length, 12);
  assert.ok(!run.includes('data-more='));
});

test('a group outside the queue has its own "Ver mais", and By phase is cut too', () => {
  const over = { outOpen: { merged: true, migration: true } };
  const d = col(draw(queue(3, 'done', 48), over), 'done');
  assert.deepEqual(ids(d), [3, 2, 1, ...down(548, PAGE)]);
  assert.match(d, /data-more="out-migration"/);
  assert.match(d, /<span class="n">51</);
  assert.equal(ids(col(draw(queue(44, 'done'), { boardBy: 'phase' }), 'done')).length, PAGE);
});

const win = new Window({ url: 'http://localhost/' });
win.document.body.innerHTML =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div>';
const g = /** @type {any} */ (globalThis);
g.window = win;
g.document = win.document;
g.CSS = win.CSS;
Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
const { createApp } = await import('../src/js/app.js');

test('in the app: more, more, fewer; the focus stays on the buttons', async () => {
  const status = queue(25, 'done');
  const pending = { ...clone(fx('shipmaster-135/shipmaster-pending.json')), count: 0, entries: [] };
  const app = createApp(
    /** @type {any} */ ({
      invoke: (/** @type {string} */ cmd, /** @type {any} */ a) =>
        Promise.resolve(
          cmd === 'app_info' ? { queue: '/q.toml' } : cmd === 'orq_read' ? { kind: 'ok', ms: 1, doc: a.sub === 'status' ? status : pending } : null,
        ),
      storage: { get: () => null, set: () => {} },
      languages: ['pt-BR'],
    }),
  );
  const settle = async () => {
    for (let k = 0; k < 40; k++) await new Promise((r) => setImmediate(r));
  };
  await app.start();
  await settle();
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  const n = () => win.document.querySelectorAll('[data-col="done"] [data-entry]').length;
  const focus = () => /** @type {any} */ (win.document.activeElement).dataset.act;
  const press = async (/** @type {string} */ act) => {
    const b = $('[data-act="' + act + '"]');
    b.focus();
    b.click();
    await settle();
  };
  assert.equal(n(), 10);
  await press('more');
  assert.deepEqual([n(), focus()], [20, 'more']);
  await press('more');
  assert.deepEqual([n(), focus()], [25, 'less']);
  await press('less');
  assert.deepEqual([n(), focus()], [10, 'more']);
  assert.ok($('[data-entry="' + P + '/25"]'));
});
