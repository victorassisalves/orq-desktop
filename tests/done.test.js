// @ts-check
// Now, Next, Later and Done (Victor, 2026-12-15): Done is every done entry, whether its line is still
// in the queue file's Now or not, and the other lists hold only what is unfinished. Each case runs with
// the done items in `now` and with `now = []`, where orq lists them as `unlisted`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { str } from '../src/js/html.js';
import { emptyFilter, baseOf, doneOf } from '../src/js/filters.js';
import { chips } from '../src/js/screens/fbar.js';
import { PAGE } from '../src/js/screens/paged.js';
import { SCREENS, PT, EN, ctx, clone, fx } from './helpers.js';

const BASE = fx('shipmaster-135/shipmaster-status.json');
const closure = (/** @type {string} */ source, /** @type {string} */ ref) => ({ at: '2026-12-16T12:00:00.000Z', by: 'migration', evidence: { source, ref } });
const KEY = { b1: 'b1', a0: 'a0' };

/**
 * Two projects: 12 done in b1 (one closed by PR, one by lock), 1 done in a0, and, unfinished, one
 * running and one that waits for a person in Now, one in Next, one in Later.
 * @param {boolean} emptied the done lines were taken out of the file
 */
function status(emptied) {
  const s = clone(BASE);
  const e0 = { ...clone(BASE.entries[0]), reason: null, start: null, answer: null, closure: null, step: null };
  const it0 = { ...clone(BASE.projects[0].items[0]), display_id: null, areas: 'app', step: null };
  const p0 = { ...clone(BASE.projects[0]), in_progress: [], items: [] };
  s.projects = [KEY.b1, KEY.a0].map((name) => ({ ...clone(p0), name, path: '/' + name }));
  s.entries = [];
  const add = (/** @type {string} */ project, /** @type {string} */ item, over = {}) => {
    s.entries.push({ ...clone(e0), project, item, list: 'now', listed: true, state: 'can_start', ...over });
    s.projects.find((/** @type {any} */ p) => p.name === project).items.push({ ...clone(it0), id: item, title: 'Título ' + item });
  };
  const out = emptied ? { list: 'unlisted', listed: false } : {};
  for (let n = 1; n <= 12; n++)
    add('b1', String(n), { state: 'done', ...out, closure: n === 12 ? closure('pr', '21') : n === 11 ? closure('shipcraft-report', '66a3beb6a1da') : null });
  add('a0', '3', { state: 'done', ...out });
  add('b1', '50', { state: 'running' });
  add('b1', '51', { state: 'waits_for_person', reason: 'ok_end' });
  add('b1', '52', { list: 'next', state: 'waits', reason: 'not_in_now' });
  add('b1', '53', { list: 'later', state: 'waits', reason: 'not_in_now' });
  return s;
}
const DONE = ['a0/3', ...Array.from({ length: 12 }, (_, k) => 'b1/' + (12 - k))];
const FILES = /** @type {const} */ ([
  ['done lines in now', false],
  ['now without them', true],
]);
const over = (/** @type {any} */ s, o = {}) => ctx(/** @type {any} */ ({ status: s, pending: null, reports: null, filter: emptyFilter(), ...o }));
const draw = (/** @type {'board' | 'roadmap'} */ view, /** @type {any} */ s, o = {}) => str(SCREENS[view].render(over(s, { view, ...o })));
const keys = (/** @type {string} */ h) => [...h.matchAll(/data-entry="([^"]*)"/g)].map((m) => m[1]);
const lane = (/** @type {string} */ h, /** @type {string} */ id) => (h.split('data-lane="' + id + '"')[1] || '').split('</section>')[0];
const col = (/** @type {string} */ h, /** @type {string} */ id) => h.split('data-col="' + id + '"')[1].split('data-col=')[0];
const q = (/** @type {string} */ v) => ({ filter: { ...emptyFilter(), q: v } });

for (const [name, emptied] of FILES) {
  const S = status(emptied);

  test(name + ': the Roadmap has four lists, the done items only in Done, 10 at a time', () => {
    const h = draw('roadmap', S);
    assert.deepEqual(
      [...h.matchAll(/data-lane="([a-z]+)"/g)].map((m) => m[1]),
      ['now', 'next', 'later', 'done'],
    );
    assert.match(h, /class="lanes four"/);
    assert.deepEqual(keys(lane(h, 'now')), ['b1/50', 'b1/51']);
    assert.deepEqual(keys(lane(h, 'next')), ['b1/52']);
    assert.deepEqual(keys(lane(h, 'later')), ['b1/53']);
    assert.deepEqual(keys(lane(h, 'done')), DONE.slice(0, PAGE));
    assert.match(lane(h, 'done'), /13 itens/);
    assert.match(lane(h, 'done'), /data-v="roadmap-done"[^>]*>\s*Ver mais 3 \(faltam 3\)/);
    const all = lane(draw('roadmap', S, { more: { 'roadmap-done': 20 } }), 'done');
    assert.deepEqual(keys(all), DONE);
    assert.ok(all.includes('fechado na migração · PR 21') && all.includes('fechado na migração · trava 66a3beb6a1da'));
    const en = lane(draw('roadmap', S, { i: EN }), 'done');
    assert.ok(en.includes('delivered, from shipmaster’s history') && en.includes('Show 3 more (3 left)'));
    assert.deepEqual(keys(lane(draw('roadmap', S, { scope: 'a0' }), 'done')), ['a0/3']);
  });

  test(name + ': the Board has one Concluído, by project and from the highest number down', () => {
    for (const boardBy of ['state', 'phase']) {
      const h = draw('board', S, { boardBy });
      const d = col(h, 'done');
      assert.deepEqual(keys(d), DONE.slice(0, PAGE), boardBy);
      assert.match(d, /<span class="n">13</);
      assert.ok(d.includes('fechado na migração · PR 21') && d.includes('fechado na migração · trava 66a3beb6a1da'));
      assert.deepEqual(
        keys(h)
          .filter((k) => !DONE.includes(k))
          .sort(),
        ['b1/50', 'b1/51'],
        'the rest is Now’s, unfinished',
      );
      assert.match(h, /data-later="2"/);
    }
    assert.ok(!str(chips(over(S, { view: 'board' }))).includes('only-queue'));
  });

  test(name + ': only the search applies to Done; any other filter hides it, and no menu counts it', () => {
    for (const view of /** @type {const} */ (['board', 'roadmap'])) {
      const part = (/** @type {string} */ h) => (view === 'board' ? col(h, 'done') : lane(h, 'done'));
      assert.deepEqual(keys(draw(view, S, q('titulo 12'))), ['b1/12'], view);
      assert.match(part(draw(view, S, q('titulo 12'))), /1 de 13/);
      assert.match(draw(view, S, q('nada disso')), /data-empty="filters"/);
      for (const f of [{ areas: ['app'] }, { reasons: ['_none'] }])
        assert.deepEqual(keys(part(draw(view, S, { filter: { ...emptyFilter(), ...f } }))), [], view + JSON.stringify(f));
      assert.equal(baseOf(S, 'all', view).length, view === 'board' ? 2 : 4);
      const menu = str(chips(over(S, { view, fOpen: 'reasons' })));
      assert.match(menu, /value="_none"[\s\S]*?<span class="n">1</, 'only the running one has no reason');
    }
  });

  test(name + ': the empty message shows only with nothing in Now and nothing in Done', () => {
    const only = (/** @type {(e: any) => boolean} */ f) => ({ ...clone(S), entries: S.entries.filter(f) });
    assert.ok(
      !draw(
        'board',
        only((e) => e.state === 'done'),
      ).includes('data-empty='),
    );
    assert.ok(
      !draw(
        'board',
        only((e) => e.item === '50'),
      ).includes('data-empty='),
    );
    assert.match(
      draw(
        'board',
        only((e) => e.list === 'next'),
      ),
      /data-empty="board"/,
    );
  });

  test(name + ': the panel says Done for a done item, and the file’s list for the others', () => {
    const list = (/** @type {string} */ k, i = PT) =>
      (draw('board', S, { detail: k, i }).split('data-field="list"')[1] || '').split('</div>')[0].replace(/<[^>]+>/g, ' ');
    assert.match(list('b1/12'), /Done/);
    assert.match(list('b1/12', EN), /Done/);
    assert.match(list('b1/50'), /Now/);
  });
}

test('taking the done lines out of the file changes neither screen', () => {
  assert.deepEqual(
    doneOf(status(true), 'all').map((e) => e.project + '/' + e.item),
    DONE,
  );
  for (const view of /** @type {const} */ (['board', 'roadmap']))
    for (const i of [PT, EN]) assert.equal(draw(view, status(true), { i }), draw(view, status(false), { i }), view);
});
