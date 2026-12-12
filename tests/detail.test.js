// @ts-check
// Victor: the card stays short; its insides show when he clicks it ("Deixa só quando eu clicar
// no card, que aí eu vejo por dentro"). The real app.js in happy-dom, on the real status example.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { STATUS, PENDING, REPORT, SCREENS, ctx, clone, PT, EN } from './helpers.js';

const tick = () => new Promise((r) => setImmediate(r));
const settle = async (n = 40) => {
  for (let k = 0; k < n; k++) await tick();
};
const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div>';
function page() {
  const win = new Window({ url: 'http://localhost/' });
  win.document.body.innerHTML = PAGE;
  const g = /** @type {any} */ (globalThis);
  g.window = win;
  g.document = win.document;
  g.CSS = win.CSS;
  Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
  return win;
}
page();
const { createApp } = await import('../src/js/app.js');

/** The example's first Now entry with a lock, branches and a last row: orq 068. */
const E = STATUS.entries.find((/** @type {any} */ e) => e.list === 'now');
const IT = STATUS.projects.find((/** @type {any} */ p) => p.name === E.project).items.find((/** @type {any} */ it) => it.id === E.item);
const KEY = E.project + '/' + E.item;
const ok = (/** @type {any} */ doc) => Promise.resolve({ kind: 'ok', ms: 1, doc });

async function boot(lang = 'pt-BR', status = STATUS) {
  const win = page();
  const app = createApp({
    invoke: (cmd, a) =>
      cmd === 'app_info'
        ? Promise.resolve({ queue: '/q.toml', wsl: false, orq: '/x/orq', front: 'abcdef0' })
        : cmd === 'orq_read'
          ? ok(a.sub === 'status' ? status : a.sub === 'pending' ? PENDING : REPORT)
          : Promise.resolve(null),
    storage: { get: () => null, set: () => {} },
    languages: [lang],
  });
  await app.start();
  await settle();
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.querySelector(sel)));
  const card = () => $('[data-act="detail"][data-v="' + KEY + '"]');
  const drawer = () => $('.drawer');
  const key = (/** @type {string} */ k, el = win.document.activeElement || win.document.body) =>
    el.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const go = async (/** @type {string} */ v) => {
    $('[data-act="go"][data-v="' + v + '"]').click();
    await settle();
  };
  return { win, app, $, card, drawer, key, go };
}

test('the card is short: id, a badge and the reason line; no areas, no list, no raw text', () => {
  const s = clone(STATUS);
  const e = s.entries.find((/** @type {any} */ x) => x.list === 'now');
  e.state = 'waits';
  e.reason = 'same_area';
  e.text = 'waits: lock /a/b.lock held by pid 4242';
  for (const i of [PT, EN]) {
    const h = str(SCREENS.board.render(ctx({ status: s, i })));
    const c = h.slice(h.indexOf('data-entry="' + KEY + '"')).split('data-entry=')[1];
    assert.match(c, new RegExp(E.project + '[\\s\\S]*' + E.item));
    assert.doesNotMatch(c, /class="chip"/, 'no area chips');
    assert.ok(!c.includes(IT.areas), 'no areas');
    assert.ok(!c.includes('>' + i.label('list', 'now') + '<'), 'no list line');
    assert.ok(!c.includes('pid 4242'), 'no raw text');
    assert.match(c, /class="badge [a-z]*"[^>]*>/, 'a state badge');
    assert.match(c, new RegExp('data-reason>' + i.label('reason', 'same_area') + '<'));
    assert.match(c, /tabindex="0"/);
    assert.match(c, /role="button"/);
  }
});

test('a click on a board card opens the side panel with its fields; Esc closes it and the focus goes back to the card', async () => {
  const b = await boot();
  assert.equal(b.drawer(), null);
  b.card().click();
  await settle();
  const d = b.drawer();
  assert.ok(d, 'the panel opened');
  assert.equal(d.getAttribute('role'), 'dialog');
  assert.equal(d.getAttribute('data-detail'), KEY);
  const field = (/** @type {string} */ f) => (d.querySelector('[data-field="' + f + '"]') || { textContent: null }).textContent;
  for (const a of IT.areas.split(',')) assert.ok(field('areas')?.includes(a), 'area ' + a);
  assert.match(field('list') || '', new RegExp(PT.label('list', E.list)));
  assert.match(field('state') || '', new RegExp(PT.label('state', E.state)));
  assert.match(field('row') || '', new RegExp(PT.label('phase', IT.last_row.phase) + '.*' + PT.t('ui.attempt', { n: IT.last_row.attempt })));
  assert.match(field('row') || '', new RegExp(PT.t('detail.ended')));
  assert.match(field('lock') || '', new RegExp('pid ' + IT.item_lock.pid));
  assert.match(field('branches') || '', new RegExp(IT.branches[0]));
  assert.ok(d.querySelector('[data-field="worktree"]'));
  assert.match(field('card') || '', new RegExp(PT.t('roadmap.card_ok', { n: IT.card.criteria })));
  assert.equal(b.win.document.activeElement, d.querySelector('[data-act="detail-close"]'), 'focus on close');
  b.key('Escape');
  await settle();
  assert.equal(b.drawer(), null, 'Esc closed it');
  assert.equal(b.win.document.activeElement, b.card(), 'focus back on the card');
});

test('Enter on a focused card opens the panel; the close button closes it; English too', async () => {
  const b = await boot('en');
  b.card().focus();
  b.key('Enter', b.card());
  await settle();
  assert.ok(b.drawer(), 'Enter opened it');
  assert.match(b.drawer().textContent || '', new RegExp(EN.label('list', E.list)));
  assert.match(b.drawer().querySelector('[data-act="detail-close"]')?.getAttribute('aria-label') || '', /Close/);
  /** @type {HTMLElement} */ (b.drawer().querySelector('[data-act="detail-close"]')).click();
  await settle();
  assert.equal(b.drawer(), null);
});

test('the roadmap card opens the same panel, and the pending answer shows in it', async () => {
  const s = clone(STATUS);
  s.entries.find((/** @type {any} */ x) => x.project === E.project && x.item === E.item).answer = 'hold';
  const b = await boot('pt-BR', s);
  await b.go('roadmap');
  b.card().click();
  await settle();
  assert.ok(b.drawer());
  assert.match(b.drawer().querySelector('[data-field="answer"]')?.textContent || '', new RegExp(PT.label('choice', 'hold')));
  // Another screen closes it.
  await b.go('board');
  assert.equal(b.drawer(), null);
});
