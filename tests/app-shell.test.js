// The real app shell (src/js/app.js) over a small stand-in DOM and an invoke that answers with
// the fixtures: the eight screens, loading states, refusals, typing, language, a screen that
// throws, and markup written only when it changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS, PENDING, REPORT, clone } from './helpers.js';

const tick = () => new Promise((r) => setImmediate(r));
async function settle(n = 40) {
  for (let k = 0; k < n; k++) await tick();
}

/** A stand-in document: elements by id, innerHTML writes counted, listeners kept. */
function fakeDom() {
  /** @type {Record<string, any>} */
  const els = {};
  const writes = /** @type {Record<string, number>} */ ({});
  const handlers = /** @type {Record<string, Function>} */ ({});
  const el = (/** @type {string} */ id) => {
    if (els[id]) return els[id];
    let html = '';
    const e = {
      id,
      dataset: /** @type {Record<string, string>} */ ({}),
      textContent: '',
      scrollTop: 0,
      disabled: false,
      value: '',
      get innerHTML() {
        return html;
      },
      set innerHTML(v) {
        html = v;
        writes[id] = (writes[id] || 0) + 1;
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      contains: () => false,
      appendChild() {},
    };
    return (els[id] = e);
  };
  const INSIDE_TOP = ['qf', 'lang', 'readstate', 'reloadbtn'];
  const document = {
    hidden: false,
    activeElement: null,
    documentElement: { dataset: {}, lang: '' },
    getElementById(/** @type {string} */ id) {
      if (INSIDE_TOP.includes(id) && !el('top').innerHTML.includes('id="' + id + '"')) return null;
      return el(id);
    },
    createElement: () => ({ remove() {}, className: '', textContent: '' }),
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => (handlers[t] = f),
  };
  return { document, el, writes, handlers };
}

/** @type {any} */ (globalThis).window = { __ORQ_TEST__: true };
/** @type {any} */ (globalThis).CSS = { escape: (/** @type {string} */ s) => s };
const { createApp, SCREENS } = await import('../src/js/app.js');

const PROJECT = STATUS.projects[0].path;
const INFO = {
  queue: '~/queues/queue.toml',
  orq: '/x/orq',
  orq_error: null,
  config_file: '/x/config.json',
  config_error: null,
  front: 'abcdef0123456789',
  platform: 'macos',
};
const ok = (/** @type {any} */ doc) => Promise.resolve({ kind: 'ok', ms: 1, doc });

function boot(/** @type {(cmd: string, args: any) => Promise<any>} */ responder, store = /** @type {Record<string, string>} */ ({})) {
  const dom = fakeDom();
  /** @type {any} */ (globalThis).document = dom.document;
  const calls = /** @type {[string, any][]} */ ([]);
  const app = createApp({
    invoke: (cmd, args) => {
      calls.push([cmd, args]);
      return responder(cmd, args || {});
    },
    storage: { get: (k) => store[k] ?? null, set: (k, v) => (store[k] = v) },
    languages: ['pt-BR'],
  });
  const click = (/** @type {string} */ act, /** @type {string} */ v) =>
    dom.handlers.click({ target: { closest: () => ({ dataset: { act, v }, disabled: false }) } });
  return { app, dom, calls, click, store, view: () => dom.el('view').innerHTML, nav: () => dom.el('nav').innerHTML };
}

const happy = (/** @type {string} */ cmd, /** @type {any} */ a) =>
  cmd === 'app_info'
    ? Promise.resolve(INFO)
    : a.sub === 'status'
      ? ok(STATUS)
      : a.sub === 'pending'
        ? ok(PENDING)
        : a.sub === 'report'
          ? ok(REPORT)
          : Promise.resolve({ kind: 'invalid_request' });

test('the eight screens open: "reading" before the report, data after, no false error', async () => {
  let releaseReport = () => {};
  const gate = new Promise((r) => (releaseReport = () => r(undefined)));
  const b = boot((cmd, a) => (a.sub === 'report' ? gate.then(() => ok(REPORT)) : happy(cmd, a)));
  await b.app.start();
  await settle();
  assert.match(b.view(), /data-col="done"/);
  assert.ok(b.calls.some(([c, a]) => c === 'orq_read' && a.sub === 'status' && a.path === '~/queues/queue.toml'));
  for (const v of ['uso', 'agentes', 'runners', 'gargalos']) {
    b.app.go(v);
    assert.match(b.view(), /data-loading/, v + ' says it is reading');
    assert.doesNotMatch(b.view(), /data-kind=/, v);
  }
  releaseReport();
  await settle();
  for (const v of Object.keys(SCREENS)) {
    b.app.go(v);
    await settle();
    assert.doesNotMatch(b.view(), /data-loading|data-kind=/, v);
  }
  assert.ok(b.calls.some(([c, a]) => c === 'orq_read' && a.sub === 'report' && a.path === PROJECT));
});

test('the app only ever asks for app_info and orq_read', async () => {
  const b = boot(happy);
  await b.app.start();
  for (const v of Object.keys(SCREENS)) await b.app.go(v);
  b.click('reload', '');
  await settle();
  assert.deepEqual([...new Set(b.calls.map(([c]) => c))].sort(), ['app_info', 'orq_read']);
  assert.ok(!b.view().includes('data-act="answer"'));
});

test('a refused status shows on every screen, Usage and Agents too, with no endless "reading"', async () => {
  const refused = { kind: 'refused', refusal: { what: 'queue file /q cannot be read', why: '/q does not exist', next: 'give orq a queue file' }, stderr: '' };
  const b = boot((cmd, a) => (cmd === 'app_info' ? Promise.resolve(INFO) : a.sub === 'status' ? Promise.resolve(refused) : ok(PENDING)));
  await b.app.start();
  await settle();
  for (const v of ['board', 'roadmap', 'runners', 'gargalos', 'uso', 'projetos', 'agentes']) {
    await b.app.go(v);
    await settle();
    assert.match(b.view(), /data-kind="refused"/, v);
    assert.doesNotMatch(b.view(), /data-loading/, v);
  }
});

test('a refresh does not wipe what is typed in the queue field', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  b.dom.el('qf').value = '/typing/half';
  b.click('reload', '');
  await settle();
  assert.equal(b.dom.el('qf').value, '/typing/half');
});

test('the language switch redraws everything in English and remembers the choice', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  assert.match(b.nav(), />\s*Quadro\s*</);
  b.app.setLocale('en');
  await settle();
  assert.match(b.nav(), />\s*Board\s*</);
  assert.match(b.view(), /Can start|Done|Running/);
  assert.equal(b.store.locale, 'en');
  assert.match(b.dom.el('top').innerHTML, /English/);
  assert.equal(globalThis.document.documentElement.lang, 'en');
});

test('a screen that throws shows an error card; the rest of the app carries on', async () => {
  const b = boot(happy);
  const saved = SCREENS.roadmap.render;
  const savedError = console.error;
  console.error = () => {};
  SCREENS.roadmap.render = () => {
    throw new Error('boom in roadmap');
  };
  try {
    await b.app.start();
    await settle();
    await b.app.go('roadmap');
    assert.match(b.view(), /data-kind="screen_error"/);
    assert.match(b.view(), /boom in roadmap/);
    await b.app.go('board');
    assert.match(b.view(), /data-col="done"/);
  } finally {
    SCREENS.roadmap.render = saved;
    console.error = savedError;
  }
});

test('a refresh that changes nothing writes no markup', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  const before = { ...b.dom.writes };
  b.app.render();
  b.app.render();
  assert.equal(b.dom.writes.view, before.view);
  assert.equal(b.dom.writes.nav, before.nav);
});

test('a global error shows as a banner; a missing orq shows how to point at it', async () => {
  const b = boot((cmd) =>
    cmd === 'app_info'
      ? Promise.resolve({ ...INFO, orq: null, orq_error: 'orq not found on PATH' })
      : Promise.resolve({ kind: 'not_found', detail: 'orq not found' }),
  );
  await b.app.start();
  await settle();
  assert.match(b.view(), /orq not found on PATH/);
  assert.match(b.view(), /config\.json/);
  b.app.fatal('TypeError: x is undefined');
  assert.match(b.view(), /data-kind="app_error"/);
});

test('the chosen project falls back to all when the queue no longer has it', async () => {
  const b = boot(happy);
  await b.app.start();
  await settle();
  b.click('project', 'gone');
  await settle();
  b.app.render();
  assert.equal(b.app.ui.project, 'all');
  const s = clone(STATUS);
  assert.ok(s.projects.length >= 1);
});
