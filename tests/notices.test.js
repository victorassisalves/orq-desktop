// @ts-check
// Notices of new pending entries. Which entries, and the reader that keeps going while the
// page sleeps, are the backend's (src-tauri/src/notices.rs, with its tests). Here, in the real
// app.js over happy-dom: the words and the on/off the page sends (notices_config) in both
// languages, the switch, the text beside it, and the click that opens "Needs you".
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { STATUS, PT, EN, fx, clone } from './helpers.js';
import { readFileSync, writeFileSync } from 'node:fs';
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

/** @param {{ lang?: string, store?: Record<string, string>, configFails?: boolean | (() => boolean) }} opts */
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
        if (typeof configFails === 'function' ? configFails() : configFails) throw new Error('backend gone');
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
    // The summary comes ready, by the catalog's plural rule: one for 1, other for 2.
    assert.equal(cfg.text.more[0], i.t('notice.more', { n: 1 }));
    assert.equal(cfg.text.more[1], i.t('notice.more', { n: 2 }));
    assert.notEqual(cfg.text.more[0].replace('1', ''), cfg.text.more[1].replace('2', ''), 'singular and plural');
    assert.equal(cfg.text.none, i.t('common.none'));
    assert.ok(cfg.text.more_many.length > 0);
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

test('a notices_config that fails: logged, said beside the switch, and sent again at the next cycle', async () => {
  let fails = true;
  const b = boot({ configFails: () => fails });
  await b.app.start();
  await settle();
  assert.ok(
    b.logs().some((m) => m.includes('notices_config failed') && m.includes('backend gone')),
    b.logs().join('\n'),
  );
  assert.equal(b.app.ui.fatal, null);
  assert.match(b.$('#noticestate').textContent, /avisos inativos/);
  fails = false;
  await b.app.cycle();
  await settle();
  assert.match(b.$('#noticestate').textContent, /ajustes de notificação do sistema/);
});

test("the page's payload is fixtures/notice-config.json, which the backend's NoticeConfig takes (a Rust test)", async () => {
  const b = boot();
  await b.app.start();
  await settle();
  const got = JSON.stringify(b.configs()[0], null, 2) + '\n';
  const path = new URL('../fixtures/notice-config.json', import.meta.url);
  if (process.env.ORQ_DESKTOP_WRITE_FIXTURES) writeFileSync(path, got);
  assert.equal(got, readFileSync(path, 'utf8'), 'stale: run with ORQ_DESKTOP_WRITE_FIXTURES=1');
});

test('the switch has its tip read by screen readers too, beside the state', async () => {
  const b = boot();
  await b.app.start();
  await settle();
  const ids = b.$('#noticebtn').getAttribute('aria-describedby').split(' ');
  assert.ok(ids.includes('noticetip'));
  assert.equal(b.$('#noticetip').textContent, PT.t('notice.toggle_tip'));
});

test('a clicked notice opens "Needs you" at once (the backend runs noticeClicked in the page)', async () => {
  const b = boot();
  await b.app.start();
  await b.app.go('board');
  await settle();
  b.app.ui.project = '/p/one'; // a project chosen: the new entry may be of another
  b.fake.clicked = true; // the backend also set its flag
  b.app.noticeClicked();
  assert.equal(b.app.ui.view, 'inbox', 'no cycle needed');
  assert.equal(b.app.ui.project, 'all', 'every project: the new entry is not filtered out');
  await settle();
  // The page took the flag: after the person moves on, a cycle does not pull them back.
  await b.app.go('board');
  await b.app.cycle();
  await settle();
  assert.equal(b.app.ui.view, 'board');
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
