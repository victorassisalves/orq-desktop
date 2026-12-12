// @ts-check
// The app's one write, in the real app.js over happy-dom: the Inbox's answer buttons come from
// the entry's `answers`, a click asks for confirmation with the exact command, the button shows
// it is busy, success rereads status and pending, and each refusal shows as it should. The
// documents are the real orq's (fixtures/answer/, from scripts/make-answer-queue.sh).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { STATUS, fx, clone } from './helpers.js';

const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div>';
/** @type {any} */
let win;
/** A fresh window as the page globals (as tests/app-shell.test.js does). */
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

const settle = async (n = 40) => {
  for (let k = 0; k < n; k++) await new Promise((r) => setImmediate(r));
};
const Q = '/fixture/queues/q.toml';
const ID = 'p1/901/refused/red-1';
const PENDING = fx('answer/pending-before.json');
const INFO = { queue: null, wsl: false, orq: '/usr/local/bin/orq', front: 'x', platform: 'macos' };

/** @param {(choice: string) => Promise<any>} answerWith @param {any} pending */
function boot(answerWith, pending = PENDING) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  let gate = /** @type {Promise<any> | null} */ (null);
  const app = createApp({
    invoke: (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'app_info') return Promise.resolve(INFO);
      if (cmd === 'log_front') return Promise.resolve(null);
      if (cmd === 'orq_answer') return gate || answerWith(String(args?.choice));
      const doc = args?.sub === 'status' ? STATUS : pending;
      return Promise.resolve({ kind: 'ok', ms: 1, doc });
    },
    storage: { get: (k) => (k === 'queue' ? Q : null), set: () => {} },
    languages: ['pt-BR'],
  });
  const $ = (/** @type {string} */ s) => /** @type {HTMLElement | null} */ (/** @type {unknown} */ (win.document.querySelector(s)));
  const reads = (/** @type {string} */ sub) => calls.filter(([c, a]) => c === 'orq_read' && a.sub === sub).length;
  const answers = () => calls.filter(([c]) => c === 'orq_answer');
  return { app, calls, $, reads, answers, hold: (/** @type {Promise<any>} */ p) => (gate = p), view: () => $('#view')?.innerHTML || '' };
}
const ok = () => Promise.resolve({ kind: 'ok', ms: 1, doc: fx('answer/answer-hold.json') });
/** @param {string} name */
const refusedBy = (name) => {
  const d = fx('answer/' + name + '.json');
  return Promise.resolve({
    kind: 'refused',
    text: d.text,
    refusal: { what: d.what, why: d.why || null, next: d.next || null, code: d.code, by: d.by, args: d.args },
  });
};

async function inbox(/** @type {ReturnType<typeof boot>} */ b) {
  await b.app.start();
  await b.app.go('inbox');
  await settle();
}

test("the buttons are the entry's own answers; none when it lists none; disabled for an orq before 082", async () => {
  let b = boot(ok);
  await inbox(b);
  assert.deepEqual(
    [...win.document.querySelectorAll('[data-act="answer"]')].map((e) => e.getAttribute('data-v')),
    ['retry', 'hold'],
  );
  const onlyHold = clone(PENDING);
  onlyHold.entries[0].answers = ['hold'];
  b = boot(ok, onlyHold);
  await inbox(b);
  assert.deepEqual(
    [...win.document.querySelectorAll('[data-act="answer"]')].map((e) => e.getAttribute('data-v')),
    ['hold'],
  );
  const none = clone(PENDING);
  none.entries[0].answers = [];
  b = boot(ok, none);
  await inbox(b);
  assert.equal(win.document.querySelectorAll('[data-answer]').length, 0);
  const old = clone(PENDING);
  delete old.entries[0].answers;
  b = boot(ok, old);
  await inbox(b);
  assert.equal(win.document.querySelectorAll('[data-act="answer"]').length, 0);
  assert.equal(win.document.querySelectorAll('button[disabled]').length >= 2, true);
});

test('a click asks for confirmation in the app with the exact command; cancel and Escape send nothing', async () => {
  const b = boot(ok);
  await inbox(b);
  b.$('[data-act="answer"][data-v="hold"]')?.click();
  await settle();
  assert.equal(b.$('[data-answer-command]')?.textContent, 'orq answer ' + Q + ' ' + ID + ' hold --json');
  assert.equal(win.document.activeElement?.getAttribute('data-act'), 'answer-confirm', 'the confirm button has the focus');
  assert.equal(b.answers().length, 0);
  b.$('[data-act="answer-cancel"]')?.click();
  await settle();
  assert.equal(b.$('[data-confirm]'), null);
  b.$('[data-act="answer"][data-v="retry"]')?.click();
  await settle();
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
  await settle();
  assert.equal(b.$('[data-confirm]'), null);
  assert.equal(b.answers().length, 0);
});

test('confirmed: the button is busy during the call, then a notice and status and pending read again', async () => {
  const b = boot(ok);
  await inbox(b);
  /** @type {(v: any) => void} */
  let release = () => {};
  b.hold(new Promise((r) => (release = r)));
  const [s0, p0] = [b.reads('status'), b.reads('pending')];
  b.$('[data-act="answer"][data-v="hold"]')?.click();
  await settle();
  b.$('[data-act="answer-confirm"]')?.click();
  await settle();
  assert.deepEqual(b.answers()[0][1], { queue: Q, id: ID, choice: 'hold' });
  const busy = b.$('[data-busy]');
  assert.ok(busy && busy.hasAttribute('disabled') && busy.getAttribute('aria-busy') === 'true');
  assert.equal(win.document.querySelectorAll('[data-act="answer"]').length, 0, 'no other answer while one runs');
  release({ kind: 'ok', ms: 1, doc: fx('answer/answer-hold.json') });
  await settle();
  assert.match(b.$('#toasts')?.textContent || '', /Respondido: p1\/901\/refused\/red-1, Segurar/);
  assert.ok(b.reads('status') > s0 && b.reads('pending') > p0);
  assert.equal(b.$('[data-busy]'), null);
});

test('an id orq no longer lists, or a choice it does not take: the refusal, and pending read again', async () => {
  for (const name of ['answer-unknown-id']) {
    const b = boot(() => refusedBy(name));
    await inbox(b);
    const p0 = b.reads('pending');
    b.$('[data-act="answer"][data-v="hold"]')?.click();
    await settle();
    b.$('[data-act="answer-confirm"]')?.click();
    await settle();
    assert.match(b.view(), /data-code="answer_id_unknown"/);
    assert.match(b.view(), /data-reread/);
    assert.ok(b.reads('pending') > p0, 'pending read again');
  }
  const d = fx('orq-error/answer-choice-not-taken.json');
  const b = boot(() => Promise.resolve({ kind: 'refused', text: d.text, refusal: { ...d } }));
  await inbox(b);
  b.$('[data-act="answer"][data-v="hold"]')?.click();
  await settle();
  b.$('[data-act="answer-confirm"]')?.click();
  await settle();
  assert.match(b.view(), /data-code="answer_choice_not_taken"/);
  assert.match(b.view(), /data-reread/);
});

test('answers_unusable offers one more try; the app\'s own refusal says no "passed on by orq"', async () => {
  let n = 0;
  const b = boot(() => (++n === 1 ? refusedBy('answer-unusable') : ok()));
  await inbox(b);
  b.$('[data-act="answer"][data-v="retry"]')?.click();
  await settle();
  b.$('[data-act="answer-confirm"]')?.click();
  await settle();
  assert.match(b.view(), /data-code="answers_unusable"/);
  b.$('[data-act="answer-again"]')?.click();
  await settle();
  assert.equal(b.answers().length, 2);
  assert.deepEqual(b.answers()[1][1], { queue: Q, id: ID, choice: 'retry' });
  assert.equal(b.$('[data-answer-result]'), null, 'gone after the retry went through');

  const app = boot(() =>
    Promise.resolve({
      kind: 'refused',
      text: '',
      refusal: { what: 'x', why: 'y', next: 'z', code: 'answer_not_offered', by: 'orq-desktop', args: { id: ID, choice: 'hold' } },
    }),
  );
  await inbox(app);
  app.$('[data-act="answer"][data-v="hold"]')?.click();
  await settle();
  app.$('[data-act="answer-confirm"]')?.click();
  await settle();
  assert.match(app.view(), /data-code="answer_not_offered"/);
  assert.match(app.view(), /não oferece Segurar|não oferece segurar/);
  assert.doesNotMatch(app.view(), /data-by/);
});
