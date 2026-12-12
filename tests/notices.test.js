// @ts-check
// Notices of new pending entries. Which entries, and the reader that keeps going while the
// page sleeps, are the backend's (src-tauri/src/notices.rs, with its tests). Here, in the real
// app.js over happy-dom: the words and the on/off the page sends (notices_config) in both
// languages, the switch, the text beside it, and the click that opens "Needs you".
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { STATUS, PT, EN, fx, clone } from './helpers.js';
import { CODES } from '../src/js/contract.js';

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

/** @param {{ lang?: string, store?: Record<string, string>, configFails?: boolean }} opts */
function boot({ lang = 'pt-BR', store = {}, configFails = false } = {}) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  const fake = { clicked: false };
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
      if (cmd === 'notices_config') {
        if (configFails) throw new Error('backend gone');
        return null;
      }
      if (cmd.startsWith('plugin:')) throw new Error('not allowed by the capability: ' + cmd);
      return { kind: 'ok', ms: 1, doc: args?.sub === 'status' ? STATUS : clone(fx('answer/pending-before.json')) };
    },
    storage: { get: (k) => st[/** @type {keyof typeof st} */ (k)] ?? null, set: (k, v) => (st[/** @type {keyof typeof st} */ (k)] = v) },
    languages: [lang],
  });
  const configs = () => calls.filter(([c]) => c === 'notices_config').map(([, a]) => a.config);
  const logs = () => calls.filter(([c]) => c === 'log_front').map(([, a]) => String(a.message));
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  return { app, calls, fake, st, configs, logs, $ };
}

test("at start the page sends notices on and their words in the person's language, every reason by its code", async () => {
  for (const i of [PT, EN]) {
    const b = boot({ lang: i.locale });
    await b.app.start();
    await settle();
    const [cfg] = b.configs();
    assert.ok(cfg, i.locale);
    assert.equal(cfg.on, true);
    assert.equal(cfg.text.title, i.t('notice.title'));
    assert.match(cfg.text.body, /\{project\} \{item\}: \{reason\}/, 'templates: the backend fills them');
    assert.match(cfg.text.more_one, /\{n\}/);
    assert.match(cfg.text.more_other, /\{n\}/);
    assert.notEqual(cfg.text.more_one, cfg.text.more_other, 'singular and plural');
    for (const code of CODES.reason) assert.equal(cfg.text.reasons[code], i.label('reason', code), code);
    assert.equal(b.calls.filter(([c]) => c.startsWith('plugin:')).length, 0, 'the page calls no plugin: the backend sends the notices');
  }
});

test('the switch: one fixed label, the state in aria-pressed, kept like the language, and sent to the backend', async () => {
  const b = boot();
  await b.app.start();
  await settle();
  const btn = b.$('#noticebtn');
  const label = btn.textContent.trim();
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  assert.match(b.$('#noticestate').textContent, /ajustes de notificação do sistema/);
  btn.click();
  await settle();
  assert.equal(b.$('#noticebtn').getAttribute('aria-pressed'), 'false');
  assert.equal(b.$('#noticebtn').textContent.trim(), label);
  assert.equal(b.st.notices, 'off');
  assert.equal(b.configs().at(-1).on, false);
  assert.equal(b.$('#noticestate').textContent, '');
  // Kept: a new app starts with them off.
  const again = boot({ store: { notices: 'off' } });
  await again.app.start();
  await settle();
  assert.equal(again.configs()[0].on, false);
});

test('a language change sends the words again, in the new language', async () => {
  const b = boot();
  await b.app.start();
  await settle();
  b.app.setLocale('en');
  await settle();
  assert.equal(b.configs().at(-1).text.title, EN.t('notice.title'));
});

test('a notices_config that fails only goes to the log', async () => {
  const b = boot({ configFails: true });
  await b.app.start();
  await settle();
  assert.ok(
    b.logs().some((m) => m.includes('notices_config failed') && m.includes('backend gone')),
    b.logs().join('\n'),
  );
  assert.equal(b.app.ui.fatal, null);
});

test('a clicked notice opens "Needs you" at once (the backend runs noticeClicked in the page)', async () => {
  const b = boot();
  await b.app.start();
  await b.app.go('board');
  await settle();
  b.app.noticeClicked();
  assert.equal(b.app.ui.view, 'inbox', 'no cycle needed');
});

test('a clicked notice also opens "Needs you" through app_info (a page not loaded at the click)', async () => {
  const b = boot();
  await b.app.start();
  await b.app.go('board');
  await settle();
  b.fake.clicked = true;
  await b.app.cycle();
  await settle();
  assert.equal(b.app.ui.view, 'inbox');
});
