// @ts-check
// orq item 135 (a8dc923): shipmaster-status also
// has entries for items outside the queue file (`listed` false, `list` "unlisted", and the
// reason "not_listed"), `projects[].items` has the journal's items, and shipmaster-report has
// `delivered` and items with no attempt. The Board shows the done ones in two groups at the end
// of Concluído (ADR-017, question c); the Roadmap lists the unfinished ones; no number grows.
// Without `listed` (0.47.0 and older) every entry is the queue's. fixtures/shipmaster-135/ holds
// orq's real goldens, where every `listed` is true and every `delivered` null; the items outside
// the file are added here, with the values of orq's crates/shipmaster-cli/tests/status_unlisted.rs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { docProblem, isListed, isHistory, quietWait, columnOf, attempted } from '../src/js/contract.js';
import { emptyFilter, baseOf, historyOf } from '../src/js/filters.js';
import { chips } from '../src/js/screens/fbar.js';
import { usage } from '../src/js/screens/uso.js';
import { SCREENS, PT, EN, ctx, clone, fx, fxText } from './helpers.js';

/** Item 133's status, which has no `listed`. */
const BASE = fx('shipmaster-133/shipmaster-status.json');
const LISTED = fx('shipmaster-135/shipmaster-status.json');
const REPORT = fx('shipmaster-135/shipmaster-report.json');
const PENDING = fx('shipmaster-135/shipmaster-pending.json');
const P1 = BASE.projects[0].name;
const closure = (/** @type {string} */ ref) => ({ at: '2026-12-16T12:00:00.000Z', by: 'migration', evidence: { source: 'pr', ref } });

/** The same queue with history outside its file, in two projects; `title` null when there is no item file. */
const FULL = clone(LISTED);
FULL.projects.push({ ...clone(FULL.projects[0]), name: 'a0', path: '/a0', in_progress: [], items: [] });
const out = (/** @type {string} */ project, /** @type {string} */ item, /** @type {string | null} */ title, over = {}) => {
  const p = FULL.projects.find((/** @type {any} */ x) => x.name === project);
  const row = { phase: 'green', attempt: 1, kind: 'end', result: 'ok', at: '2026-12-01T12:00:00.000Z' };
  p.items.push({ ...clone(BASE.projects[0].items[0]), id: item, title, display_id: null, areas: 'old', last_row: row });
  FULL.entries.push({
    ...clone(BASE.entries[0]),
    project,
    item,
    list: 'unlisted',
    listed: false,
    state: 'done',
    reason: null,
    start: null,
    answer: null,
    closure: null,
    ...over,
  });
};
out(P1, '99', 'Noventa e nove');
out(P1, '100', null);
out(P1, '21', 'Vinte e um', { closure: closure('21') });
out(P1, '800', 'Parado', { state: 'waits_for_person', reason: 'ok_end' });
out(P1, '801', 'Quieto', { state: 'waits', reason: 'not_listed' });
out(P1, '802', 'Rodando fora', { state: 'running' });
out('a0', '7', 'Sete');
out('a0', '22', 'Vinte e dois', { closure: closure('22') });

const draw = (/** @type {keyof typeof SCREENS} */ screen, /** @type {any} */ status, over = {}) =>
  str(
    SCREENS[screen].render(
      ctx(
        /** @type {any} */ ({ status, pending: PENDING, reports: [{ project: P1, path: '/p1', doc: REPORT }], view: screen, filter: emptyFilter(), ...over }),
      ),
    ),
  );
const bar = (/** @type {any} */ status, over = {}) =>
  str(chips(ctx(/** @type {any} */ ({ status, pending: PENDING, view: 'board', filter: emptyFilter(), ...over }))));
const keys = (/** @type {string} */ h) => [...h.matchAll(/data-entry="([^"]*)"/g)].map((m) => m[1]);
const group = (/** @type {string} */ h, /** @type {string} */ g) => (h.split('data-out="' + g + '"')[1] || '').split('</section>')[0];
const lane = (/** @type {string} */ h, /** @type {string} */ id) => (h.split('data-lane="' + id + '"')[1] || '').split('</section>')[0];
const col = (/** @type {string} */ h, /** @type {string} */ id) => h.split('data-col="' + id + '"')[1].split('data-col=')[0];
const headN = (/** @type {string} */ h) => (h.match(/<span class="n">([^<]*)</) || [])[1];

test('the real goldens come from 5a1c276 (0.48.0) and differ from item 133’s only by listed (true) and delivered (null)', () => {
  assert.match(fxText('shipmaster-135/SOURCE'), /^commit 5a1c276/);
  const s = clone(LISTED);
  for (const e of s.entries) {
    assert.equal(e.listed, true, e.item);
    delete e.listed;
  }
  assert.deepEqual(s, BASE);
  const r = clone(REPORT);
  for (const it of r.items) {
    assert.equal(it.delivered, null, it.item);
    delete it.delivered;
  }
  // orq may reword the "not measured" sentences: they are its text, not the contract.
  const old = { ...fx('shipmaster-133/shipmaster-report.json'), not_measured: REPORT.not_measured };
  assert.deepEqual(r, old);
  assert.equal(docProblem('report', REPORT), null);
  for (const i of [PT, EN])
    for (const name of /** @type {(keyof typeof SCREENS)[]} */ (Object.keys(SCREENS)))
      assert.equal(draw(name, LISTED, { i }), draw(name, BASE, { i, reports: [{ project: P1, path: '/p1', doc: old }] }), name);
});

test('the contract: listed and delivered are optional; a missing listed is true; not_listed is a quiet wait', () => {
  for (const s of [BASE, LISTED, FULL]) assert.equal(docProblem('status', s), null);
  const bad = clone(FULL);
  bad.entries[0].listed = 'no';
  assert.match(docProblem('status', bad) || '', /listed/);
  const rep = clone(REPORT);
  for (const [n, it] of rep.items.entries()) it.delivered = [null, 'merged', 'closed'][n % 3];
  assert.equal(docProblem('report', rep), null);
  assert.ok(isListed({}) && isListed({ listed: true }) && !isListed({ listed: false }));
  assert.ok(isHistory({ listed: false, state: 'done' }) && !isHistory({ state: 'done' }) && !isHistory({ listed: false, state: 'waits' }));
  assert.ok(quietWait({ reason: 'not_listed' }) && quietWait({ reason: 'not_in_now' }) && !quietWait({ reason: 'area_held' }));
  assert.equal(columnOf({ state: 'waits', reason: 'not_listed' }), 'out');
  assert.equal(PT.label('reason', 'not_listed'), 'fora da fila');
});

test('no history: every screen and the bar are the same with listed true as without the key', () => {
  for (const i of [PT, EN]) {
    for (const s of /** @type {(keyof typeof SCREENS)[]} */ (Object.keys(SCREENS))) assert.equal(draw(s, LISTED, { i }), draw(s, BASE, { i }), s);
    for (const view of ['board', 'roadmap', 'inbox']) assert.equal(bar(LISTED, { i, view }), bar(BASE, { i, view }), view);
  }
  assert.ok(!bar(BASE).includes('only-queue') && !draw('board', BASE).includes('data-out='));
  const done = clone(BASE);
  Object.assign(done.entries[0], { state: 'done', reason: null });
  assert.ok(!draw('board', done).includes('data-out='), 'a done entry without the key is the queue’s');
});

test('Board: two groups at the end of Concluído, by project and from the highest number down; the migration one is folded', () => {
  for (const boardBy of ['state', 'phase']) {
    const h = draw('board', FULL, { boardBy });
    const done = col(h, 'done');
    assert.deepEqual(keys(group(done, 'merged')), ['a0/7', P1 + '/100', P1 + '/99']);
    assert.match(group(done, 'merged'), /aria-expanded="true"/);
    assert.match(group(done, 'migration'), /aria-expanded="false"/);
    assert.deepEqual(keys(group(done, 'migration')), []);
    assert.equal(headN(group(done, 'migration')), '2');
    const inFile = BASE.entries.filter((/** @type {any} */ e) => e.list === 'now' && e.state === 'done').length;
    assert.equal(headN(done), String(inFile + 5), 'the header counts what the column holds');
    for (const id of ['800', '801', '802']) assert.ok(!keys(h).includes(P1 + '/' + id), id + ' is the Roadmap’s');
  }
  const open = group(draw('board', FULL, { outOpen: { merged: false, migration: true } }), 'migration');
  assert.deepEqual(keys(open), ['a0/22', P1 + '/21']);
  assert.ok(open.includes('fechado na migração · PR 22'));
});

test('Board: without a closure the card says only "fora da fila", and without a title only the number', () => {
  const m = group(draw('board', FULL), 'merged');
  assert.equal((m.match(/data-left>fora da fila</g) || []).length, 3);
  assert.ok(!/PR \d/.test(m));
  const c = m.split('data-entry="' + P1 + '/100"')[1].split('data-entry=')[0];
  assert.ok(c.includes('<span class="mono">' + P1 + ' 100</span></div>'), c);
});

test('Board: "Só esta fila" hides both groups and their count, and stays on the bar to undo it', () => {
  assert.match(bar(FULL), /data-act="only-queue"[^>]*aria-pressed="false"/);
  assert.match(bar(FULL, { onlyQueue: true }), /data-act="only-queue"[^>]*aria-pressed="true"/);
  assert.ok(!bar(FULL, { view: 'roadmap' }).includes('only-queue'));
  const h = draw('board', FULL, { onlyQueue: true });
  assert.ok(!h.includes('data-out='));
  assert.equal(headN(col(h, 'done')), headN(col(draw('board', BASE), 'done')));
  assert.deepEqual(keys(draw('board', FULL, { scope: 'a0' })), ['a0/7'], 'follows the project');
  assert.match(draw('board', FULL, { scope: 'a0', onlyQueue: true }), /data-empty="board"/);
});

test('Board: only the search applies to them, and one that finds something opens the group', () => {
  const q = (/** @type {string} */ v) => draw('board', FULL, { filter: { ...emptyFilter(), q: v } });
  assert.deepEqual(keys(q('vinte e dois')), ['a0/22']);
  assert.match(group(q('vinte e dois'), 'migration'), /aria-expanded="true"/);
  assert.equal(headN(col(q('vinte e dois'), 'done')).split(' ')[0], '1');
  assert.match(q('nada disso'), /data-empty="filters"/);
  for (const f of [{ me: true }, { areas: ['old'] }, { reasons: ['_none'] }, { cardOpen: true }])
    assert.ok(!draw('board', FULL, { filter: { ...emptyFilter(), ...f } }).includes('data-out='), JSON.stringify(f));
});

test('Roadmap: no done item outside the queue, and the unfinished ones in a list of their own', () => {
  const h = draw('roadmap', FULL);
  assert.deepEqual(keys(lane(h, 'unlisted')), [P1 + '/800', P1 + '/801', P1 + '/802']);
  assert.ok(lane(h, 'unlisted').includes('Fora da fila, sem terminar'));
  assert.ok(!lane(h, 'unlisted').includes('data-reason>fora da fila'), 'not_listed is quiet, as not_in_now');
  assert.equal(lane(h, 'other'), '');
  for (const e of historyOf(FULL, 'all')) assert.ok(!keys(h).includes(e.project + '/' + e.item));
  const odd = clone(FULL);
  odd.entries[0].list = 'someday';
  assert.equal(keys(lane(draw('roadmap', odd), 'other')).length, 1, 'a list the app does not know still shows');
  assert.match(draw('roadmap', FULL, { filter: { ...emptyFilter(), q: 'vinte e dois' } }), /data-empty="filters"/);
});

test('the filters count no history: the Board’s menus are the same, the Roadmap’s add only the unfinished', () => {
  assert.deepEqual(baseOf(FULL, 'all', 'board'), baseOf(LISTED, 'all', 'board'));
  assert.equal(baseOf(FULL, 'all', 'roadmap').length, BASE.entries.length + 3);
  const menu = bar(FULL, { view: 'roadmap', fOpen: 'reasons' });
  assert.ok(!menu.includes('value="not_listed"'));
});

/** As the real queue of 2026-12-15: 46 old items outside the file that wait for `shipmaster close`. */
const OLD = clone(LISTED);
for (let n = 14; n < 60; n++) {
  const id = String(n).padStart(3, '0');
  OLD.projects[0].items.push({ ...clone(BASE.projects[0].items[0]), id, title: 'Antigo ' + id, display_id: null });
  OLD.entries.push({
    ...clone(BASE.entries[0]),
    item: id,
    list: 'unlisted',
    listed: false,
    state: 'waits_for_person',
    reason: 'ok_end',
    start: null,
    answer: null,
    closure: null,
  });
}

test('Gargalos: outside the queue only an item that holds a slot counts', () => {
  assert.equal(OLD.entries.length, BASE.entries.length + 46);
  for (const i of [PT, EN]) {
    const before = draw('gargalos', LISTED, { i });
    assert.equal(draw('gargalos', OLD, { i }), before, '46 old ones change nothing');
    const one = clone(OLD);
    one.projects[0].in_progress = [...(one.projects[0].in_progress || []), '020'];
    const h = draw('gargalos', one, { i });
    assert.notEqual(h, before);
    const tips = [...h.matchAll(/data-group="waits_for_person:ok_end"\s+title="([^"]*)"/g)].map((m) => m[1]).join();
    assert.ok(tips.includes(P1 + ' 020') && !tips.includes(P1 + ' 021'), tips);
    const elsewhere = clone(OLD);
    elsewhere.projects.push({ ...clone(OLD.projects[0]), name: 'zz', items: [], in_progress: ['020'] });
    assert.ok(!draw('gargalos', elsewhere, { i }).includes(P1 + ' 020'), 'the same id in progress in another project is not it');
  }
  assert.ok(!draw('gargalos', FULL).includes('not_listed'));
});

test('46 old items: all on the Roadmap, none on the Board nor in what waits for the person', () => {
  const h = draw('roadmap', OLD);
  assert.equal(keys(lane(h, 'unlisted')).length, 46);
  assert.ok(lane(h, 'unlisted').includes('46 itens'));
  for (const s of /** @type {const} */ (['board', 'inbox'])) assert.equal(draw(s, OLD), draw(s, LISTED), s);
  assert.equal(bar(OLD), bar(LISTED), 'the Board’s bar');
  const none = { ...clone(PENDING), count: 0, held: 0, entries: [] };
  assert.match(bar(OLD, { view: 'roadmap', pending: none }), /Precisa de mim \(0\)/);
});

test('Projetos: history is a line under the table, never rows; WIP is orq’s number', () => {
  const h = draw('projetos', FULL);
  const rows = [...h.matchAll(/data-item="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(rows.length, BASE.projects[0].items.length + 3);
  assert.ok(rows.includes(P1 + '/800') && !rows.includes(P1 + '/99') && !rows.includes('a0/7'));
  assert.ok(h.includes('data-history="3"') && h.includes('Mais 3 prontos fora da fila, no Quadro.'));
  assert.ok(!draw('projetos', BASE).includes('data-history'));
});

test('report: items with no attempt change no screen, and never give NaN or Infinity', () => {
  const zero = (/** @type {string} */ id) => ({
    item: id,
    attempts: [],
    ci_fix_rounds: 0,
    review_fix_rounds: 0,
    rounds: [],
    total: { attempts: 0, cost_usd: null, cost_known: 0, wall_ms: 0, results: {}, tokens: [] },
    delivered: 'merged',
  });
  const more = clone(REPORT);
  for (let n = 0; n < 30; n++) more.items.push(zero(String(500 + n)));
  if (more.shipcraft && Array.isArray(more.shipcraft.items) && more.shipcraft.items.length)
    for (let n = 0; n < 30; n++) more.shipcraft.items.push({ item: String(500 + n), prs: [] });
  assert.equal(docProblem('report', more), null);
  assert.equal(attempted(more.items).length, REPORT.items.length);
  assert.equal(usage([{ project: P1, doc: more }]).items.length, REPORT.items.length);
  const only = { ...clone(more), items: more.items.slice(REPORT.items.length) };
  for (const s of /** @type {const} */ (['uso', 'gargalos', 'agentes', 'runners'])) {
    const r = (/** @type {any} */ doc) => draw(s, LISTED, { reports: [{ project: P1, path: '/p1', doc }] });
    assert.equal(r(more), r(REPORT), s);
    assert.doesNotMatch(r(only), /NaN|Infinity|∞|undefined/, s);
  }
});

// ---- In the real app.js (happy-dom).
const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => {
  for (let k = 0; k < 30; k++) await tick();
};
function pageWin() {
  const win = new Window({ url: 'http://localhost/' });
  win.document.body.innerHTML =
    '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><div id="fbar" hidden></div><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div><div id="wlive"></div>';
  const g = /** @type {any} */ (globalThis);
  g.window = win;
  g.document = win.document;
  g.CSS = win.CSS;
  Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
  return win;
}
pageWin();
const { createApp } = await import('../src/js/app.js');

test('the app: 46 old items add nothing to the sidebar’s "Precisa de você"', async () => {
  const need = async (/** @type {any} */ status, /** @type {any} */ pending) => {
    const win = pageWin();
    const app = createApp({
      invoke: (cmd, a) => {
        if (cmd === 'app_info') return Promise.resolve({ queue: '/q.toml' });
        if (cmd === 'orq_read') return Promise.resolve({ kind: 'ok', ms: 1, doc: a.sub === 'status' ? status : a.sub === 'pending' ? pending : REPORT });
        return Promise.resolve(null);
      },
      storage: { get: () => null, set: () => {} },
      languages: ['pt-BR'],
      watchPollMs: 0,
    });
    await app.start();
    await settle();
    return /** @type {any} */ (win.document.querySelector('#nav')).innerHTML;
  };
  for (const pending of [PENDING, { ...clone(PENDING), count: 0, held: 0, entries: [] }]) assert.equal(await need(OLD, pending), await need(LISTED, pending));
});

test('the app: a group folds and opens, its card opens the panel, and "Só esta fila" survives "Limpar filtros"', async () => {
  const win = pageWin();
  const app = createApp({
    invoke: (cmd, a) => {
      if (cmd === 'app_info') return Promise.resolve({ queue: '/q.toml' });
      if (cmd === 'orq_read') return Promise.resolve({ kind: 'ok', ms: 1, doc: a.sub === 'status' ? FULL : a.sub === 'pending' ? PENDING : REPORT });
      if (cmd === 'orq_watch') return Promise.resolve({ kind: 'usage', refusal: null, text: 'usage' });
      return Promise.resolve(null);
    },
    storage: { get: () => null, set: () => {} },
    languages: ['pt-BR'],
    watchPollMs: 0,
  });
  await app.start();
  await settle();
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.querySelector(sel)));
  const click = async (/** @type {string} */ sel) => {
    $(sel).click();
    await settle();
  };
  await app.go('board');
  await settle();
  assert.ok(!$('[data-entry="a0/22"]'));
  await click('[data-out="migration"] .outh');
  assert.ok($('[data-entry="a0/22"]'));
  await click('[data-out="merged"] .outh');
  assert.ok(!$('[data-entry="a0/7"]') && $('[data-out="merged"]'));
  const fq = /** @type {HTMLInputElement} */ ($('#fq'));
  fq.value = 'sete';
  fq.dispatchEvent(/** @type {any} */ (new win.Event('input', { bubbles: true })));
  await settle();
  assert.ok($('[data-entry="a0/7"]'), 'the search opens it');
  await click('[data-out="merged"] .outh');
  await click('[data-act="f-clear"]');
  assert.ok(!$('[data-entry="a0/7"]'), 'and the fold is as the person left it');
  await click('[data-entry="a0/22"]');
  assert.ok($('[data-detail="a0/22"] [data-field="closure"]'));
  await click('[data-act="only-queue"]');
  assert.ok(!$('[data-out]'));
  assert.equal($('[data-act="only-queue"]').getAttribute('aria-pressed'), 'true');
});
