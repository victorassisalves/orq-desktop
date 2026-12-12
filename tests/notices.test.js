// @ts-check
// Notices of new pending entries: which ids (notices.js, orq item 070's rule) and, in the real
// app.js over happy-dom, the system permission, both languages, the off switch and the click.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { STATUS, PT, EN, fx, clone } from './helpers.js';
import { createNotices } from '../src/js/notices.js';

const BEFORE = fx('answer/pending-before.json');
/** A pending with these entries (from the real one), by id, with optional overrides. */
const pending = (/** @type {Record<string, any>[]} */ entries) => ({ ...clone(BEFORE), entries: entries.map((e) => ({ ...clone(BEFORE.entries[0]), ...e })) });

test('the first read of a queue only learns; later reads notify each new id once', () => {
  const n = createNotices();
  assert.deepEqual(n.see('/a', pending([{ id: 'a1' }])), [], 'first read after opening: nothing');
  assert.deepEqual(
    n.see('/a', pending([{ id: 'a1' }, { id: 'a2' }])).map((e) => e.id),
    ['a2'],
  );
  assert.deepEqual(n.see('/a', pending([{ id: 'a1' }, { id: 'a2' }])), [], 'the same ids again: nothing');
});

test('held and merge entries get no notice', () => {
  const n = createNotices();
  n.see('/a', pending([]));
  const fresh = n.see(
    '/a',
    pending([
      { id: 'h', held: true },
      { id: 'm', action: 'merge' },
      { id: 'p', item: null, action: 'fix_base', reason: 'stale_base' },
    ]),
  );
  assert.deepEqual(
    fresh.map((e) => e.id),
    ['p'],
    'a project wait is notified, as orq does',
  );
});

test('an id that leaves and comes back is not notified again (orq item 070 choice 5)', () => {
  const n = createNotices();
  n.see('/a', pending([]));
  assert.equal(n.see('/a', pending([{ id: 'x' }])).length, 1);
  assert.equal(n.see('/a', pending([])).length, 0);
  assert.equal(n.see('/a', pending([{ id: 'x' }])).length, 0);
});

test('a queue change only learns the new queue; coming back to a queue notifies only what is new there', () => {
  const n = createNotices();
  n.see('/a', pending([{ id: 'a1' }]));
  assert.deepEqual(n.see('/b', pending([{ id: 'b1' }])), [], 'first read of /b');
  assert.deepEqual(n.see('/a', pending([{ id: 'a1' }, { id: 'a2' }])), [], 'back on /a: a first read again, it learns a2');
  assert.deepEqual(
    n.see('/a', pending([{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }])).map((e) => e.id),
    ['a3'],
  );
});

// ---- in the app ----

const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><main id="view" tabindex="-1"></main></div></div><div id="toasts" role="status" aria-live="polite"></div>';
/** @type {any} */
let win;
function page() {
  win = new Window({ url: 'http://localhost/' });
  win.document.body.innerHTML = PAGE;
  const g = /** @type {any} */ (globalThis);
  g.window = win;
  g.document = win.document;
  g.CSS = win.CSS;
  Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
}
page();
const { createApp } = await import('../src/js/app.js');
const settle = async (n = 60) => {
  for (let k = 0; k < n; k++) await new Promise((r) => setImmediate(r));
};

/**
 * @param {{ granted?: boolean | null, request?: string, lang?: string, store?: Record<string, string> }} opts
 */
function boot({ granted = true, request = 'granted', lang = 'pt-BR', store = {} } = {}) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  const fake = { pending: pending([{ id: 'p1/901/refused/red-1' }]), clicked: false };
  const st = { queue: '/q.toml', locale: lang, ...store };
  const app = createApp({
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'app_info') {
        const c = fake.clicked;
        fake.clicked = false;
        return { queue: null, wsl: false, front: 'x', platform: 'macos', notice_clicked: c };
      }
      if (cmd === 'log_front') return null;
      if (cmd === 'plugin:notification|is_permission_granted') return granted;
      if (cmd === 'plugin:notification|request_permission') return request;
      if (cmd === 'plugin:notification|notify') return null;
      return { kind: 'ok', ms: 1, doc: args?.sub === 'status' ? STATUS : clone(fake.pending) };
    },
    storage: { get: (k) => st[/** @type {keyof typeof st} */ (k)] ?? null, set: (k, v) => (st[/** @type {keyof typeof st} */ (k)] = v) },
    languages: [lang],
  });
  const sent = () => calls.filter(([c]) => c === 'plugin:notification|notify').map(([, a]) => a.options);
  const asked = () => calls.filter(([c]) => c === 'plugin:notification|request_permission').length;
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  /** A new entry appears and the app reads pending again. */
  const arrive = async (/** @type {Record<string, any>[]} */ more) => {
    fake.pending = pending([{ id: 'p1/901/refused/red-1' }, ...more]);
    await app.cycle();
    await settle();
  };
  return { app, calls, fake, st, sent, asked, $, arrive };
}

test("a new entry: a notice in the person's language, with project, item and the reason by its code", async () => {
  for (const [lang, title, body] of [
    ['pt-BR', 'orq: precisa de você', /^p1 902: .+/],
    ['en', 'orq: needs you', /^p1 902: .+/],
  ]) {
    const b = boot({ lang: String(lang) });
    await b.app.start();
    await settle();
    assert.equal(b.sent().length, 0, 'the first read notifies nothing');
    await b.arrive([{ id: 'p1/902/refused/red-1', item: '902', reason: 'refused' }]);
    const s = b.sent();
    assert.equal(s.length, 1, String(lang));
    assert.equal(s[0].title, title);
    assert.match(s[0].body, /** @type {RegExp} */ (body));
    const i = String(lang) === 'en' ? EN : PT;
    assert.equal(s[0].body, 'p1 902: ' + i.label('reason', 'refused'), "the reason by its code, in the person's language");
  }
});

test('permission refused by the system: no notice, the state shown beside the language, never asked again', async () => {
  const b = boot({ granted: null, request: 'denied' });
  await b.app.start();
  await settle();
  await b.arrive([{ id: 'n1', item: '1' }]);
  assert.equal(b.asked(), 1, 'asked the first time there is something to say');
  assert.equal(b.sent().length, 0);
  assert.match(b.$('#noticestate').textContent, /não permite/);
  await b.arrive([
    { id: 'n1', item: '1' },
    { id: 'n2', item: '2' },
  ]);
  assert.equal(b.asked(), 1, 'not asked again');
  assert.equal(b.sent().length, 0);
  // Already denied in the system: no prompt at all.
  const d = boot({ granted: false });
  await d.app.start();
  await settle();
  await d.arrive([{ id: 'n1', item: '1' }]);
  assert.equal(d.asked(), 0);
  assert.equal(d.sent().length, 0);
});

test('notices off: none sent, ids still learned, so turning them on brings no burst; the switch is kept', async () => {
  const b = boot({ store: { notices: 'off' } });
  await b.app.start();
  await settle();
  assert.equal(b.$('#noticebtn').getAttribute('aria-pressed'), 'false');
  await b.arrive([{ id: 'n1', item: '1' }]);
  assert.equal(b.sent().length, 0);
  b.$('#noticebtn').click();
  await settle();
  assert.equal(b.st.notices, 'on');
  assert.equal(b.$('#noticebtn').getAttribute('aria-pressed'), 'true');
  await b.arrive([
    { id: 'n1', item: '1' },
    { id: 'n2', item: '2' },
  ]);
  assert.equal(b.sent().length, 1, 'only n2');
});

test('many new entries: three notices and one summary', async () => {
  const b = boot();
  await b.app.start();
  await settle();
  await b.arrive([1, 2, 3, 4, 5].map((k) => ({ id: 'n' + k, item: String(k) })));
  const s = b.sent();
  assert.equal(s.length, 4);
  assert.match(s[3].body, /E mais 2 pendências novas/);
});

test('a clicked notice brings "Needs you" when the window comes back', async () => {
  const b = boot();
  await b.app.start();
  await b.app.go('board');
  await settle();
  b.fake.clicked = true; // the backend saw the click and brought the window to the front
  await b.app.cycle(); // the window's focus starts a cycle, which reads app_info
  await settle();
  assert.equal(b.app.ui.view, 'inbox');
});
