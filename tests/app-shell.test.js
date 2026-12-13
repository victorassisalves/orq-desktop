// The real app shell (src/js/app.js) in a real DOM (happy-dom) with an invoke that answers with
// the fixtures: the eight screens, loading and partial states, refusals, the queue field,
// language, a screen that throws, the fatal banner and the app log, and what a redraw keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { STATUS, PENDING, REPORT, clone } from './helpers.js';

const tick = () => new Promise((r) => setImmediate(r));
async function settle(n = 40) {
  for (let k = 0; k < n; k++) await tick();
}

const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div>';

/** A fresh window as the page globals, so each test starts from an empty page. */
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
const { createApp, SCREENS } = await import('../src/js/app.js');

const PROJECT = STATUS.projects[0].path;
const INFO = {
  queue: '~/queues/queue.toml',
  wsl: false,
  orq: '/x/orq',
  orq_error: null,
  config_file: '/x/config.json',
  config_error: null,
  front: 'abcdef0123456789',
};
const ok = (/** @type {any} */ doc) => Promise.resolve({ kind: 'ok', ms: 1, doc });
const happy = (/** @type {string} */ cmd, /** @type {any} */ a) =>
  cmd === 'app_info'
    ? Promise.resolve(INFO)
    : cmd === 'log_front'
      ? Promise.resolve(null)
      : a.sub === 'status'
        ? ok(STATUS)
        : a.sub === 'pending'
          ? ok(PENDING)
          : a.sub === 'report'
            ? ok(REPORT)
            : Promise.resolve({ kind: 'invalid_request' });

function boot(/** @type {(cmd: string, args: any) => Promise<any>} */ responder, store = /** @type {Record<string, string>} */ ({}), extra = {}) {
  const win = page();
  const calls = /** @type {[string, any][]} */ ([]);
  const app = createApp({
    invoke: (cmd, args) => {
      calls.push([cmd, args]);
      return responder(cmd, args || {});
    },
    storage: { get: (k) => store[k] ?? null, set: (k, v) => (store[k] = v) },
    languages: ['pt-BR'],
    ...extra,
  });
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.querySelector(sel)));
  const click = (/** @type {string} */ sel) => $(sel).click();
  return { app, win, calls, store, $, click, view: () => $('#view').innerHTML, nav: () => $('#nav').innerHTML };
}

test('the queue field shows the queue the app opened (it was empty before)', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#qf')).value, '~/queues/queue.toml');
  assert.ok(b.calls.some(([c, a]) => c === 'orq_read' && a.sub === 'status' && a.path === '~/queues/queue.toml'));
});

test('with no queue anywhere (WSL without one in config.json) the app asks for one and reads nothing', async () => {
  const b = boot((cmd, a) => (cmd === 'app_info' ? Promise.resolve({ ...INFO, queue: null, wsl: true }) : happy(cmd, a)));
  await b.app.start();
  await settle();
  assert.match(b.view(), /data-empty="queue"/);
  await b.app.cycle(); // the timer and the window's focus keep calling cycle()
  await b.app.cycle();
  await settle();
  assert.match(b.view(), /data-empty="queue"/);
  assert.ok(!b.calls.some(([c]) => c === 'orq_read'));
});

test('the eight screens open: "reading" before the report, data after, no false error', async () => {
  let release = () => {};
  const gate = new Promise((r) => (release = () => r(undefined)));
  const b = boot((cmd, a) => (a.sub === 'report' ? gate.then(() => ok(REPORT)) : happy(cmd, a)));
  await b.app.start();
  await settle();
  assert.match(b.view(), /data-col="done"/);
  for (const v of ['uso', 'agentes', 'runners', 'gargalos']) {
    b.app.go(v);
    assert.match(b.view(), /data-loading/, v + ' says it is reading');
    assert.doesNotMatch(b.view(), /data-kind=/, v);
  }
  release();
  await settle();
  for (const v of Object.keys(SCREENS)) {
    await b.app.go(v);
    await settle();
    assert.doesNotMatch(b.view(), /data-loading|data-kind=|data-partial/, v);
  }
  assert.ok(b.calls.some(([c, a]) => c === 'orq_read' && a.sub === 'report' && a.path === PROJECT));
});

test('a partial report says which projects are still being read; a queue with no project is ready and empty', async () => {
  const two = clone(STATUS);
  two.projects.push({ ...clone(STATUS.projects[0]), name: 'slow', path: '/slow' });
  const b = boot((cmd, a) => (a.sub === 'status' ? ok(two) : a.sub === 'report' && a.path === '/slow' ? new Promise(() => {}) : happy(cmd, a)));
  await b.app.start();
  b.app.go('uso');
  await settle();
  assert.match(b.view(), /data-partial/);
  assert.match(b.view(), /slow/);
  const none = clone(STATUS);
  none.projects = [];
  none.entries = [];
  const c = boot((cmd, a) => (a.sub === 'status' ? ok(none) : happy(cmd, a)));
  await c.app.start();
  await c.app.go('uso');
  await settle();
  assert.doesNotMatch(c.view(), /data-loading|data-partial/);
});

test('the app only asks for app_info, orq_read, orq_watch (the running cards\' "ao vivo") and notices_config when nothing fails; answers have no click', async () => {
  const b = boot(happy);
  await b.app.start();
  for (const v of Object.keys(SCREENS)) await b.app.go(v);
  b.click('#reloadbtn');
  await settle();
  assert.deepEqual([...new Set(b.calls.map(([c]) => c))].sort(), ['app_info', 'notices_config', 'orq_read', 'orq_watch']);
  assert.ok(!b.view().includes('data-act="answer"'));
});

test('a refused status shows on every screen, Usage and Agents too, with no endless "reading"', async () => {
  const refused = { kind: 'refused', refusal: { what: 'queue file /q cannot be read', why: '/q does not exist', next: 'give orq a queue file' }, text: '' };
  const b = boot((cmd, a) => (a.sub === 'status' ? Promise.resolve(refused) : happy(cmd, a)));
  await b.app.start();
  await settle();
  for (const v of ['board', 'roadmap', 'runners', 'gargalos', 'uso', 'projetos', 'agentes']) {
    await b.app.go(v);
    await settle();
    assert.match(b.view(), /data-kind="refused"/, v);
    assert.doesNotMatch(b.view(), /data-loading/, v);
  }
});

test('a draft in the queue field survives refreshes and a language change; opening it reads it', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  const qf = /** @type {HTMLInputElement} */ (b.$('#qf'));
  qf.value = '/typing/half';
  qf.dispatchEvent(new b.win.Event('input', { bubbles: true }));
  b.click('#reloadbtn');
  await settle();
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#qf')).value, '/typing/half');
  b.app.setLocale('en');
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#qf')).value, '/typing/half');
  b.$('form[data-form="queue"]').dispatchEvent(new b.win.Event('submit', { bubbles: true, cancelable: true }));
  await settle();
  assert.equal(b.store.queue, '/typing/half');
  assert.ok(b.calls.some(([c, a]) => c === 'orq_read' && a.path === '/typing/half'));
});

test('the language switch redraws everything in English and remembers the choice', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  assert.match(b.nav(), />\s*Quadro\s*</);
  b.app.setLocale('en');
  assert.match(b.nav(), />\s*Board\s*</);
  assert.match(b.view(), /Can start|Done|Running/);
  assert.equal(b.store.locale, 'en');
  assert.equal(b.win.document.documentElement.lang, 'en');
});

test('a screen that throws shows an error card and reaches the log; the rest carries on', async () => {
  const b = boot(happy);
  const saved = SCREENS.roadmap.render;
  SCREENS.roadmap.render = () => {
    throw new Error('boom in roadmap');
  };
  try {
    await b.app.start();
    await settle();
    await b.app.go('roadmap');
    assert.match(b.view(), /data-kind="screen_error"/);
    assert.ok(b.calls.some(([c, a]) => c === 'log_front' && a.level === 'error' && /boom in roadmap/.test(a.message)));
    await b.app.go('board');
    assert.match(b.view(), /data-col="done"/);
  } finally {
    SCREENS.roadmap.render = saved;
  }
});

test('the fatal banner shows and reaches the log; it stays a while, then a clean read cycle clears it', async () => {
  let t = 1000;
  const b = boot(happy, {}, { now: () => t, fatalMs: 60_000 });
  await b.app.start();
  await settle();
  b.app.fatal(new TypeError('x is undefined'));
  assert.match(b.view(), /data-kind="app_error"/);
  assert.ok(b.calls.some(([c, a]) => c === 'log_front' && /x is undefined/.test(a.message)));
  await b.app.cycle(); // the person comes back right away: the banner is still there
  await settle();
  assert.match(b.view(), /data-kind="app_error"/);
  t += 60_000;
  await b.app.cycle();
  await settle();
  assert.doesNotMatch(b.view(), /data-kind="app_error"/);
});

test('a screen that keeps throwing is logged once, not on every redraw', async () => {
  const b = boot(happy);
  const saved = SCREENS.roadmap.render;
  SCREENS.roadmap.render = () => {
    throw new Error('same boom');
  };
  try {
    await b.app.start();
    await b.app.go('roadmap');
    for (let k = 0; k < 5; k++) b.app.render();
    await b.app.cycle();
    await settle();
    assert.equal(b.calls.filter(([c, a]) => c === 'log_front' && /same boom/.test(a.message)).length, 1);
  } finally {
    SCREENS.roadmap.render = saved;
  }
});

test('the queue field is never rewritten while it has focus, even emptied', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  const qf = /** @type {HTMLInputElement} */ (b.$('#qf'));
  qf.focus();
  qf.value = '';
  qf.dispatchEvent(new b.win.Event('input', { bubbles: true }));
  await b.app.cycle();
  await settle();
  assert.equal(/** @type {HTMLInputElement} */ (b.$('#qf')).value, '');
});

test('a missing orq shows how to point at it', async () => {
  const b = boot((cmd) =>
    cmd === 'app_info'
      ? Promise.resolve({ ...INFO, orq: null, orq_error: 'orq not found on PATH' })
      : Promise.resolve({ kind: 'not_found', detail: 'orq not found' }),
  );
  await b.app.start();
  await settle();
  assert.match(b.view(), /orq not found on PATH/);
  assert.match(b.view(), /config\.json/);
});

test('a refresh that changes nothing writes nothing; a change replaces only its region', async () => {
  const b = boot(happy);
  await b.app.start();
  await b.app.go('inbox');
  await settle();
  const screen = b.$('#view [data-region="screen"]');
  const setup = b.$('#view [data-region="setup"]');
  b.app.render();
  assert.equal(b.$('#view [data-region="screen"]'), screen, 'same node: nothing written');
  b.app.fatal('one banner');
  assert.notEqual(b.$('#view [data-region="setup"]'), setup, 'the setup region changed');
  assert.equal(b.$('#view [data-region="screen"]'), screen, 'the screen region was kept');
});

test('a redraw of the inbox keeps a section the person closed', async () => {
  const pend = clone(PENDING);
  pend.entries[0].held = true;
  let doc = pend;
  const b = boot((cmd, a) => (a.sub === 'pending' ? ok(doc) : happy(cmd, a)));
  await b.app.start();
  await b.app.go('inbox');
  await settle();
  const before = b.$('#view [data-region="screen"]');
  const details = /** @type {HTMLDetailsElement} */ (/** @type {unknown} */ (b.$('#view details[data-key="held"]')));
  assert.ok(details.open);
  details.open = false;
  doc = clone(pend);
  doc.count = 7; // a change: the screen region is written again
  await b.app.cycle();
  await settle();
  assert.notEqual(b.$('#view [data-region="screen"]'), before, 'the region was replaced');
  assert.equal(/** @type {HTMLDetailsElement} */ (/** @type {unknown} */ (b.$('#view details[data-key="held"]'))).open, false, 'closed stays closed');
});

test('the chosen project falls back to all when the queue no longer has it', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  b.app.ui.project = 'gone';
  b.app.render();
  assert.equal(b.app.ui.project, 'all');
});

test('Bottlenecks waits for the pending too, and shows its error', async () => {
  const refused = { kind: 'refused', refusal: { what: 'pending refused', why: 'w', next: 'n' }, text: '' };
  const b = boot((cmd, a) => (a.sub === 'pending' ? Promise.resolve(refused) : happy(cmd, a)));
  await b.app.start();
  await b.app.go('gargalos');
  await settle();
  assert.match(b.view(), /data-region="err-pending"/);
  assert.doesNotMatch(b.view(), /data-region="screen"/, 'no screen drawn without the pending');
});

test('Usage keeps its data when a later status fails, and says how old it is', async () => {
  let fail = false;
  const refused = { kind: 'refused', refusal: { what: 'status refused', why: 'w', next: 'n' }, text: '' };
  const b = boot((cmd, a) => (a.sub === 'status' && fail ? Promise.resolve(refused) : happy(cmd, a)));
  await b.app.start();
  await b.app.go('uso');
  await settle();
  fail = true;
  await b.app.cycle();
  await settle();
  assert.match(b.view(), /data-region="err-status"/);
  assert.match(b.view(), /data-stale/, 'the age of what is still shown');
  assert.match(b.view(), /data-region="screen"/);
});

test('app_info failing is its own message, not "orq not found", and reaches the log', async () => {
  const b = boot((cmd, a) => (cmd === 'app_info' ? Promise.reject(new Error('ipc down')) : happy(cmd, a)));
  await b.app.start();
  await settle();
  assert.match(b.view(), /data-kind="info_error"/);
  assert.doesNotMatch(b.view(), /data-kind="not_found"/);
  assert.ok(b.calls.some(([c, a]) => c === 'log_front' && /app_info failed: Error: ipc down/.test(a.message)));
});

test('a document the contract refuses goes to the log as well as to the screen', async () => {
  const bad = clone(STATUS);
  bad.limits = 'x';
  const b = boot((cmd, a) => (a.sub === 'status' ? ok(bad) : happy(cmd, a)));
  await b.app.start();
  await settle();
  assert.match(b.view(), /data-kind="bad_json"/);
  assert.ok(b.calls.some(([c, a]) => c === 'log_front' && a.level === 'warn' && /refuses the document: limits is not an object/.test(a.message)));
});

test('the board keeps its horizontal scroll when the status changes', async () => {
  let doc = clone(STATUS);
  const b = boot((cmd, a) => (a.sub === 'status' ? ok(doc) : happy(cmd, a)));
  await b.app.start();
  await settle();
  const wrap = b.$('#view [data-key="board-columns"]');
  wrap.scrollLeft = 140;
  doc = clone(STATUS);
  doc.entries[0].reason = 'same_area';
  await b.app.cycle();
  await settle();
  const again = b.$('#view [data-key="board-columns"]');
  assert.notEqual(again, wrap, 'the board was written again');
  assert.equal(again.scrollLeft, 140);
});

test('switching the language keeps the focus on the language selector', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  b.$('#lang').focus();
  b.app.setLocale('en');
  assert.equal(b.win.document.activeElement, b.$('#lang'));
});

test('a project with no runs yet shows as such on Usage, not as an error', async () => {
  const noRuns = {
    kind: 'refused',
    text: '',
    refusal: { code: 'journal_missing', what: 'no journal', why: null, next: null, by: 'orq', args: { journal: '/j' } },
  };
  const b = boot((cmd, a) => (a.sub === 'report' ? Promise.resolve(noRuns) : happy(cmd, a)));
  await b.app.start();
  await b.app.go('uso');
  await settle();
  assert.match(b.view(), /data-no-runs/);
  assert.doesNotMatch(b.view(), /data-kind="refused"|data-loading/);
});

test('focus and visibility firing together start one read cycle, not two', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  const before = b.calls.filter(([c, a]) => c === 'orq_read' && a.sub === 'status').length;
  await Promise.all([b.app.cycle(), b.app.cycle()]);
  await settle();
  const after = b.calls.filter(([c, a]) => c === 'orq_read' && a.sub === 'status').length;
  assert.equal(after - before, 1);
});

test('Usage keeps the horizontal scroll of its wide table (the key is on the box that scrolls)', async () => {
  let rep = clone(REPORT);
  const b = boot((cmd, a) => (a.sub === 'report' ? ok(rep) : happy(cmd, a)));
  await b.app.start();
  await b.app.go('uso');
  await settle();
  const box = b.$('#view .scrollx[data-key]');
  assert.ok(box, 'the scrolling box has a key');
  box.scrollLeft = 90;
  rep = clone(REPORT);
  rep.items[0].attempts[0].wall_ms = 1;
  b.app.sched.wantReports(true, true);
  await settle();
  const again = b.$('#view .scrollx[data-key]');
  assert.notEqual(again, box);
  assert.equal(again.scrollLeft, 90);
});

test('no screen has two elements with the same data-key, with two report errors showing', async () => {
  const two = clone(STATUS);
  two.projects = [
    { ...clone(STATUS.projects[0]), name: 'a', path: '/a' },
    { ...clone(STATUS.projects[0]), name: 'b', path: '/b' },
  ];
  const refused = (/** @type {string} */ p) => ({
    kind: 'refused',
    text: 'orq refused: ' + p + '\nWhy: w\nNext: n\nmore',
    refusal: { what: p, why: 'w', next: 'n', code: 'git_failed', by: 'orq', args: {} },
  });
  const b = boot((cmd, a) => (a.sub === 'status' ? ok(two) : a.sub === 'report' ? Promise.resolve(refused(a.path)) : happy(cmd, a)));
  await b.app.start();
  for (const v of ['board', 'inbox', 'roadmap', 'runners', 'gargalos', 'uso', 'projetos', 'agentes']) {
    await b.app.go(v);
    await settle();
    const keys = [...b.win.document.querySelectorAll('#view [data-key]')].map((e) => e.getAttribute('data-key'));
    assert.deepEqual(
      keys.filter((k, n) => keys.indexOf(k) !== n),
      [],
      v,
    );
  }
});

test('a cycle asked while one is still reading runs once more after it, not lost', async () => {
  /** @type {(v: any) => void} */
  let release = () => {};
  let hold = false;
  const b = boot((cmd, a) => {
    if (a.sub === 'status' && hold) {
      hold = false;
      return new Promise((r) => (release = r));
    }
    return happy(cmd, a);
  });
  await b.app.start();
  await settle();
  const statusReads = () => b.calls.filter(([c, a]) => c === 'orq_read' && a.sub === 'status').length;
  hold = true;
  const running = b.app.cycle(); // its status read is held
  await new Promise((r) => setTimeout(r, 5)); // a later tick: not the same moment
  const before = statusReads();
  const late = b.app.cycle();
  release({ kind: 'ok', ms: 1, doc: STATUS });
  await Promise.all([running, late]);
  await settle();
  assert.ok(statusReads() > before, 'the late cycle read the queue again');
});
