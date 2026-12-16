// @ts-check
// The filter bar of Quadro, Roadmap and Precisa de você, as the prototype validated it (README
// "2026-12-12, fiel ao app e proposta de filtros"): search, "Precisa de mim", Área and Motivo
// with facet counts, "Ficha incompleta", the empty state, the board banner that is never
// filtered, and the bar in the real app.js (the "/" shortcut, Escape, state kept across screens).
// Also the three text fixes found when the prototype was synced to the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { emptyFilter, norm, words, passes, pendingPasses, meSet, facet, areaFacet, baseOf, areasOf, reasonOf, isActive } from '../src/js/filters.js';
import { SCREENS, ctx, clone, STATUS, REPORT, EN } from './helpers.js';
import { chips } from '../src/js/screens/fbar.js';
const chipsOf = (/** @type {any} */ over) => chips(ctx(over));

const flat = (/** @type {string} */ h) => h.replace(/\s+>/g, '>').replace(/>\s+</g, '><').replace(/\s+/g, ' ');

/** One item of orq status: a display id, a title, areas and a card. */
function item(/** @type {string} */ id, /** @type {string} */ display, /** @type {string} */ title, /** @type {string} */ areas, complete = true) {
  return {
    ...clone(STATUS.projects[0].items[0]),
    id,
    display_id: display,
    title,
    areas,
    card: { complete, criteria: complete ? 3 : 0, gaps: complete ? [] : ['criteria'], text: '' },
  };
}
const proj = (/** @type {string} */ name, /** @type {any[]} */ items) => ({ ...clone(STATUS.projects[0]), name, in_progress: [], items });
const entry = (/** @type {string} */ project, /** @type {string} */ id, list = 'now', state = 'waits', reason = /** @type {string | null} */ (null)) => ({
  project,
  item: id,
  list,
  state,
  reason,
  text: project + ' ' + id,
});
/** A queue: two projects, every list, accents in titles, "*" as an area, two incomplete cards. */
const S = {
  ...clone(STATUS),
  projects: [
    proj('orq', [
      item('101', 'SM-101', 'Fila retoma sozinha depois do erro', 'queue,cli'),
      item('102', 'SM-102', 'Ação de merge na fila', 'ui', false),
      item('103', 'SM-103', 'Relatório de custo', '*'),
      item('104', 'SM-104', 'Próximo passo', 'queue'),
    ]),
    proj('loja', [item('201', 'LOJA-201', 'Carrinho', 'ui,cli', false), item('202', 'LOJA-202', 'Depois', 'ui')]),
  ],
  entries: [
    entry('orq', '101', 'now', 'waits_for_person', 'refused'),
    entry('orq', '102', 'now', 'waits', 'area_held'),
    entry('orq', '103', 'now', 'running'),
    entry('loja', '201', 'now', 'waits_for_person', 'ok_end'),
    entry('orq', '104', 'next', 'waits', 'not_in_now'),
    entry('loja', '202', 'later', 'waits', 'not_in_now'),
  ],
};
const pe = (/** @type {string} */ project, /** @type {string | null} */ id, held = false, why = 'the RED refused') => ({
  id: project + '/' + (id || 'project') + '/x',
  project,
  item: id,
  held,
  reason: 'refused',
  action: 'rerun',
  why,
  next: 'look',
  answers: [],
  command: { text: '' },
  evidence: {},
});
/** orq pending: orq 101 waits for the person, loja 201 is held, and one project entry. */
const P = {
  schema: 'orq-pending',
  version: 1,
  file: '/q.toml',
  count: 3,
  held: 1,
  entries: [pe('orq', '101'), pe('loja', '201', true), pe('loja', null, false, 'base is stale')],
};

const scopeWith = (/** @type {Partial<import('../src/js/filters.js').Filter>} */ f) => ({ f: { ...emptyFilter(), ...f }, status: S, me: meSet(P) });
const keys = (/** @type {any[]} */ l) => l.map((e) => e.project + ' ' + e.item);
const now = baseOf(S, 'all', 'board');
const pick = (/** @type {Partial<import('../src/js/filters.js').Filter>} */ f, base = now) => keys(base.filter((e) => passes(scopeWith(f), e)));
const draw = (/** @type {string} */ view, /** @type {Partial<import('../src/js/filters.js').Filter>} */ f = {}, over = {}) =>
  flat(str(SCREENS[view].render(ctx({ status: S, pending: P, view, filter: { ...emptyFilter(), ...f }, ...over }))));

test('the search ignores case and accents, needs every word, and finds by title, number, display id and project', () => {
  assert.equal(norm('Ação ÉRRO'), 'acao erro');
  assert.deepEqual(words('  Fila   ERRO '), ['fila', 'erro']);
  assert.deepEqual(pick({ q: 'acao' }), ['orq 102']);
  assert.deepEqual(pick({ q: 'ACAO merge' }), ['orq 102']);
  assert.deepEqual(pick({ q: 'fila erro' }), ['orq 101'], 'every word, in any field');
  assert.deepEqual(pick({ q: 'fila carrinho' }), [], 'two items, one word each: none');
  assert.deepEqual(pick({ q: 'sm-103' }), ['orq 103']);
  assert.deepEqual(pick({ q: '201' }), ['loja 201']);
  assert.deepEqual(pick({ q: 'loja' }), ['loja 201'], 'by project, Now only on the board');
  assert.deepEqual(pick({ q: 'orq 101' }), ['orq 101']);
  assert.deepEqual(pick({ q: 'orq/102' }), ['orq 102']);
  assert.equal(isActive({ ...emptyFilter(), q: '   ' }, 'board'), false, 'blank search is no filter');
});

test('"Precisa de mim" is what orq pending lists for you, held ones left out; Ficha incompleta is complete false', () => {
  assert.deepEqual([...meSet(P)], ['orq/101']);
  assert.deepEqual(pick({ me: true }), ['orq 101']);
  assert.deepEqual(pick({ cardOpen: true }), ['orq 102', 'loja 201']);
});

test('Área and Motivo: one value is enough within a menu, menus combine by AND; a "*" item passes any area; "sem motivo" is a value', () => {
  assert.deepEqual(pick({ areas: ['ui', 'cli'] }), ['orq 101', 'orq 102', 'orq 103', 'loja 201']);
  assert.deepEqual(pick({ areas: ['ui', 'cli'], reasons: ['area_held'] }), ['orq 102']);
  assert.deepEqual(pick({ areas: ['queue'] }), ['orq 101', 'orq 103'], 'orq 103 (area "*") passes any area');
  assert.deepEqual(pick({ areas: ['*'] }), ['orq 103'], '"todas (*)" shows only the "*" items');
  assert.deepEqual(pick({ areas: ['queue'], reasons: ['refused'] }), ['orq 101'], 'still AND with the other menus');
  assert.deepEqual(pick({ reasons: ['_none'] }), ['orq 103']);
  assert.deepEqual(pick({ areas: ['ui'], q: 'carrinho', cardOpen: true }), ['loja 201'], 'search and filters by AND');
  assert.equal(reasonOf({ reason: null }), '_none');
  assert.deepEqual(areasOf(S, { project: 'orq', item: '101' }), ['queue', 'cli']);
});

test('a menu counts each option without its own filter, and keeps a chosen value at 0', () => {
  const s = scopeWith({ reasons: ['refused'], areas: ['ui'] });
  const areas = facet(s, now, 'areas', (e) => areasOf(S, e));
  // Motivo refused leaves orq 101 (queue, cli); Área's own choice is left out of its counts; "ui" stays at 0.
  assert.deepEqual(
    areas.sort((a, b) => a.v.localeCompare(b.v)),
    [
      { v: 'cli', n: 1 },
      { v: 'queue', n: 1 },
      { v: 'ui', n: 0 },
    ],
  );
  const reasons = facet(s, now, 'reasons', (e) => [reasonOf(e)]);
  // Área ui leaves orq 102 (area_held), orq 103 ("*", no reason) and loja 201 (ok_end); "refused" is chosen, so it stays at 0.
  assert.deepEqual(
    reasons.sort((a, b) => a.v.localeCompare(b.v)),
    [
      { v: '_none', n: 1 },
      { v: 'area_held', n: 1 },
      { v: 'ok_end', n: 1 },
      { v: 'refused', n: 0 },
    ],
  );
  // Área's own counts: a "*" item counts under every area, once even if it lists that area; "todas (*)" counts only them.
  const star = clone(S);
  star.projects[0].items[2].areas = '*,ui';
  const sStar = { f: { ...emptyFilter() }, status: star, me: meSet(P) };
  const byV = Object.fromEntries(areaFacet(sStar, baseOf(star, 'all', 'board')).map((o) => [o.v, o.n]));
  assert.deepEqual(byV, { queue: 2, cli: 3, ui: 3, '*': 1 });
  const plain = Object.fromEntries(areaFacet({ f: { ...emptyFilter(), reasons: ['refused'] }, status: S, me: meSet(P) }, now).map((o) => [o.v, o.n]));
  assert.deepEqual(plain, { queue: 1, cli: 1 }, 'a "*" item that fails another filter is not counted');
  // The roadmap's base is every list; the board's is Now.
  assert.equal(baseOf(S, 'all', 'roadmap').length, 6);
  assert.equal(baseOf(S, 'loja', 'roadmap').length, 2);
});

test('the board: cards and column counts narrow, "N of M"; the empty state is the filters\' own, never the queue\'s', () => {
  const h = draw('board', { q: 'carrinho' });
  assert.ok(h.includes('data-entry="loja/201"') && !h.includes('data-entry="orq/101"'), h);
  assert.match(h, /data-col="waits_for_person"><header><span>Espera você<\/span><span class="n">1 de 2<\/span>/);
  const none = draw('board', { q: 'zzz' });
  assert.ok(none.includes('data-empty="filters"') && none.includes('Nenhum item com “zzz”. Busca por título ou número'), none);
  assert.ok(!none.includes('A fila está vazia') && !none.includes('data-col='));
  const many = draw('board', { areas: ['ui'], reasons: ['refused'] });
  assert.ok(many.includes('<b>Nenhum item com estes filtros.</b><ul class="small"><li>Área: ui</li><li>Motivo: sessão recusou</li></ul>'), many);
  assert.ok(many.includes('data-act="f-clear"') && many.includes('Limpar filtros'));
  const me = draw('board', { me: true, q: 'carrinho' });
  assert.ok(me.includes('Nenhum item com estes filtros.'));
  assert.ok(draw('board', { me: true, cardOpen: true }).includes('Nenhum item com estes filtros.'));
  assert.ok(draw('board', {}, { scope: 'loja' }).includes('data-entry="loja/201"'));
  // With nothing in Now at all, the queue's own empty state, filters or not.
  const empty = { ...S, entries: S.entries.filter((e) => e.list !== 'now') };
  assert.ok(draw('board', { q: 'x' }, { status: empty }).includes('data-empty="board"'));
});

test('the board\'s "N itens esperam você" is never filtered: it says how many the filters hid, with "Mostrar"', () => {
  const plain = draw('board');
  assert.ok(plain.includes('2 itens esperam você') && !plain.includes('data-hidden-by-filters'));
  const one = draw('board', { q: 'carrinho' });
  assert.ok(one.includes('2 itens esperam você') && one.includes('data-hidden-by-filters="1"') && one.includes('1 escondido pelos filtros'), one);
  const all = draw('board', { q: 'zzz' });
  assert.ok(all.includes('2 itens esperam você') && all.includes('2 escondidos pelos filtros') && all.includes('>Mostrar</button>'));
  assert.ok(
    flat(str(SCREENS.board.render(ctx({ i: EN, status: S, pending: P, view: 'board', filter: { ...emptyFilter(), q: 'zzz' } })))).includes(
      '2 hidden by the filters',
    ),
  );
});

test('the roadmap filters every list, each with "N of M" and its own empty line', () => {
  const h = draw('roadmap', { q: 'proximo' });
  assert.ok(h.includes('data-entry="orq/104"') && !h.includes('data-entry="orq/101"'));
  assert.ok(h.includes('data-lane="next"><div class="row"><b class="grow">'), h);
  assert.ok(h.includes('1 de 1 item'), h);
  assert.ok(h.includes('Nenhum item desta lista com estes filtros.'));
  assert.ok(draw('roadmap', { areas: ['ui'] }).includes('data-entry="loja/202"'), 'Área applies to Next and Later too');
  const none = draw('roadmap', { q: 'zzz' });
  assert.ok(none.includes('data-empty="filters"'));
  const plain = draw('roadmap');
  assert.ok(!plain.includes('data-empty="filters"') && plain.includes('>4 itens</span>') && !plain.includes('itens</span> de'), 'no "of" without filters');
});

test('on Precisa de você only the search applies, by title, number, project, id or why', () => {
  const noSearch = draw('inbox', { me: true, areas: ['ui'], cardOpen: true });
  assert.ok(noSearch.includes('data-count="3"') && !noSearch.includes('data-empty="filters"'), 'the other filters are ignored');
  const h = draw('inbox', { q: 'carrinho' });
  assert.ok(h.includes('data-id="loja/201/x"') && !h.includes('data-id="orq/101/x"'), h);
  assert.ok(h.includes('data-count="1"'), 'counts follow the list');
  assert.ok(draw('inbox', { q: 'stale' }).includes('data-id="loja/project/x"'), 'by why');
  assert.ok(draw('inbox', { q: 'sm-101' }).includes('data-id="orq/101/x"'), 'by display id');
  const none = draw('inbox', { q: 'zzz' });
  assert.ok(none.includes('data-empty="filters"') && none.includes('Nenhum item com “zzz”'));
  assert.equal(pendingPasses({ ...emptyFilter(), me: true }, S, pe('x', '9')), true);
});

// ---- The bar in the real app.js (happy-dom).
const tick = () => new Promise((r) => setImmediate(r));
const settle = async (n = 30) => {
  for (let k = 0; k < n; k++) await tick();
};
const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><div id="fbar" hidden></div><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div><div id="wlive"></div>';
function pageWin() {
  const win = new Window({ url: 'http://localhost/' });
  win.document.body.innerHTML = PAGE;
  const g = /** @type {any} */ (globalThis);
  g.window = win;
  g.document = win.document;
  g.CSS = win.CSS;
  Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
  return win;
}
pageWin();
const { createApp } = await import('../src/js/app.js');

async function boot() {
  const win = pageWin();
  const app = createApp({
    invoke: (cmd, a) => {
      if (cmd === 'app_info') return Promise.resolve({ queue: '/q.toml' });
      if (cmd === 'orq_read') return Promise.resolve({ kind: 'ok', ms: 1, doc: a.sub === 'status' ? S : a.sub === 'pending' ? P : REPORT });
      if (cmd === 'orq_watch') return Promise.resolve({ kind: 'usage', refusal: null, text: 'orq: usage: orq run' });
      return Promise.resolve(null);
    },
    storage: { get: () => null, set: () => {} },
    languages: ['pt-BR'],
    watchPollMs: 0,
  });
  await app.start();
  await settle();
  const doc = win.document;
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (/** @type {unknown} */ (doc.querySelector(sel)));
  const key = (/** @type {string} */ k, target = doc.activeElement || doc.body) =>
    target.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const type = async (/** @type {string} */ v) => {
    const fq = /** @type {HTMLInputElement} */ ($('#fq'));
    fq.value = v;
    fq.dispatchEvent(new win.Event('input', { bubbles: true }));
    await settle();
  };
  return { app, doc, $, key, type, win };
}

test('the bar shows on Quadro, Roadmap and Precisa de você only, with no "proposal" seal; Prontidão and Feature are off with "sem campo"', async () => {
  const b = await boot();
  assert.equal(b.$('#fbar').hidden, false);
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#fq')).placeholder, 'Buscar por título ou número');
  const bar = flat(b.$('#fbar').innerHTML);
  assert.ok(bar.includes('Precisa de mim (1)') && bar.includes('Ficha incompleta (2)'), bar);
  assert.ok(bar.includes('Prontidão ▾</button><span class="badge seal"') && bar.includes('ainda sem back · sem campo'), bar);
  assert.ok(!/proposta/i.test(bar));
  await b.app.go('inbox');
  assert.equal(b.$('#fbar').hidden, false);
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#fq')).placeholder, 'Buscar por título, número ou motivo');
  assert.ok(!b.$('#fbar').innerHTML.includes('data-act="f-me"'), 'only the search on Precisa de você');
  await b.app.go('uso');
  assert.equal(b.$('#fbar').hidden, true);
});

test('"/" focuses the search; typing filters; the search survives switching screens; Escape clears, then lets go', async () => {
  const b = await boot();
  b.key('/', b.doc.body);
  assert.equal(b.doc.activeElement, b.$('#fq'));
  await b.type('carrinho');
  assert.ok(b.$('[data-entry="loja/201"]') && !b.$('[data-entry="orq/101"]'));
  assert.equal(b.doc.activeElement, b.$('#fq'), 'the field keeps the focus across the redraw');
  assert.equal(b.$('#fqx').hidden, false);
  await b.app.go('roadmap');
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#fq')).value, 'carrinho');
  assert.ok(b.$('[data-entry="loja/201"]') && !b.$('[data-entry="orq/101"]'), 'kept across screens');
  b.$('#fq').focus();
  b.key('Escape');
  await settle();
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#fq')).value, '');
  assert.ok(b.$('[data-entry="orq/101"]'), 'cleared');
  assert.equal(b.doc.activeElement, b.$('#fq'));
  b.key('Escape');
  assert.notEqual(b.doc.activeElement, b.$('#fq'), 'empty: lets the focus go');
  // "/" while typing in a field is just a character.
  const qf = b.$('#qf');
  qf.focus();
  b.key('/');
  assert.equal(b.doc.activeElement, qf);
});

test('the Área menu opens with counts, a checkbox filters, a click outside closes it; "Limpar filtros" clears everything', async () => {
  const b = await boot();
  /** @type {HTMLElement} */ (b.$('[data-act="f-open"][data-v="areas"]')).click();
  await settle();
  const menu = flat(b.$('.fmenu').outerHTML);
  assert.ok(menu.includes('todas (*)</span><span class="n">1</span>') && menu.includes('>ui</span><span class="n">3</span>'), menu);
  const ui = /** @type {HTMLInputElement} */ (b.$('input[data-fkey="areas"][value="ui"]'));
  ui.checked = true;
  ui.dispatchEvent(new b.win.Event('change', { bubbles: true }));
  await settle();
  assert.ok(b.$('[data-entry="orq/102"]') && !b.$('[data-entry="orq/101"]'));
  assert.equal(b.$('[data-act="f-open"][data-v="areas"]').textContent?.trim(), 'Área: ui');
  assert.ok(b.$('.fmenu'), 'stays open while choosing');
  b.$('h1').click();
  await settle();
  assert.equal(b.$('.fmenu'), null, 'a click outside closes it');
  /** @type {HTMLElement} */ (b.$('[data-act="f-me"]')).click();
  await settle();
  assert.ok(b.$('[data-empty="filters"]'), 'ui AND me: nothing');
  /** @type {HTMLElement} */ (b.$('[data-empty="filters"] [data-act="f-clear"]')).click();
  await settle();
  assert.ok(b.$('[data-entry="orq/101"]') && b.$('[data-entry="loja/201"]'));
  assert.equal(b.app.ui.f.me, false);
  assert.deepEqual(b.app.ui.f.areas, []);
});

test('text fixes: Gargalos says "Você: <motivo>", Uso spaces its two lead sentences, Agentes separates the effort with " · "', () => {
  const g = flat(str(SCREENS.gargalos.render(ctx({ status: S, pending: P }))));
  assert.ok(g.includes('Você: sessão recusou'), g.slice(0, 2000));
  assert.ok(!/Você[^:\s]/.test(g));
  const two = [
    { project: 'orq', path: '/p/orq', doc: REPORT },
    { project: 'loja', path: '/p/loja', doc: REPORT },
  ];
  const u = flat(str(SCREENS.uso.render(ctx({ reports: two }))));
  assert.ok(u.includes('do shipmaster report. Somando 2 projetos.'), u.slice(0, 600));
  const a = flat(str(SCREENS.agentes.render(ctx())));
  assert.match(a, /<div class="d mono">[^<]+ · esforço /);
});

test('under a search, Precisa de você never says nothing waits: an emptied section says the search hid it, and the count is not green', () => {
  const h = draw('inbox', { q: 'carrinho' });
  assert.ok(h.includes('data-filtered>Nenhuma pendência desta seção com esta busca.'), h);
  assert.ok(
    h.includes('data-filtered') && !/data-group="agent">[\s\S]*Nada aqui agora[\s\S]*data-group/.test(h),
    'not the empty text of a group that has entries',
  );
  const none = draw('inbox', { q: 'zzz' });
  assert.ok(none.includes('<span class="badge " data-count="0">'), none.slice(0, 900));
});

test('the roadmap numbers rows by their place in the queue file, filters or not; "Precisa de mim" is off until orq pending is read', () => {
  const h = draw('roadmap', { q: 'acao' });
  assert.match(h, /data-entry="orq\/102"[^>]*><span class="muted small">2<\/span>/);
  const chips = flat(str(chipsOf({ status: S, pending: null, view: 'board', filter: emptyFilter() })));
  assert.match(chips, /data-act="f-me"[^>]*disabled/);
  assert.ok(chips.includes('ainda não dá para saber'));
});

test("opening another queue clears the filters: its areas and reasons are another queue's", async () => {
  const b = await boot();
  await b.type('carrinho');
  b.app.ui.f.areas.push('ui');
  await b.app.openQueue('/other.toml');
  assert.deepEqual(b.app.ui.f, emptyFilter());
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#fq')).value, '');
});
