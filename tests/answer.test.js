// @ts-check
// The app's one write, in the real app.js over happy-dom, with the real orq's documents
// (fixtures/answer/, from scripts/make-answer-queue.sh). The fake backend's pending changes
// after an answer as orq's does (the entry held), so a reread shows something new: counting
// reads is not the proof, what the screen shows is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { STATUS, fx, clone } from './helpers.js';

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
const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const Q = '/fixture/queues/q.toml';
const Q2 = '/fixture/queues/other.toml';
const ID = 'p1/901/refused/red-1';
const BEFORE = fx('answer/pending-before.json');
const HELD = fx('answer/pending-held.json');
const ACK = fx('answer/answer-hold.json');
const INFO = { queue: null, wsl: false, orq: '/usr/local/bin/orq', front: 'x', platform: 'macos' };

/** What orq refused, as the backend passes it on. @param {string} name */
const refusal = (name) => {
  const d = fx(name);
  return { kind: 'refused', text: d.text, refusal: { what: d.what, why: d.why || null, next: d.next || null, code: d.code, by: d.by, args: d.args } };
};

/**
 * The app on a fake backend. `onAnswer` answers each orq_answer; after an `ok`, pending becomes
 * the held one (as orq's does). `pendingFails` makes the next pending reads fail.
 * @param {(n: number, args: any) => any} onAnswer
 */
function boot(onAnswer, { pending = BEFORE, lang = 'pt-BR' } = {}) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  const fake = { pending: clone(pending), pendingFails: false, answers: 0 };
  const app = createApp({
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'app_info') return INFO;
      if (cmd === 'log_front') return null;
      if (cmd === 'orq_answer') {
        const out = await onAnswer(++fake.answers, args);
        if (out && out.kind === 'ok') fake.pending = clone(HELD);
        return out;
      }
      if (args?.sub === 'status') return { kind: 'ok', ms: 1, doc: STATUS };
      if (fake.pendingFails) return { kind: 'timeout', after_ms: 20000 };
      const doc = clone(fake.pending);
      if (args?.path === Q2) doc.file = Q2;
      return { kind: 'ok', ms: 1, doc };
    },
    storage: { get: (k) => (k === 'queue' ? Q : k === 'locale' ? lang : null), set: () => {} },
    languages: [lang],
    answerBusyMs: 1,
    unusableWaitMs: 5,
  });
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  const $$ = (/** @type {string} */ s) => [...win.document.querySelectorAll(s)];
  const answers = () => calls.filter(([c]) => c === 'orq_answer');
  const click = async (/** @type {string} */ s) => {
    $(s)?.click();
    await settle();
  };
  /** Opens the confirmation for `choice` and confirms it. */
  const confirm = async (choice = 'hold') => {
    await click('[data-act="answer"][data-v="' + choice + '"]');
    await click('[data-act="answer-confirm"]');
  };
  return { app, calls, fake, $, $$, answers, click, confirm, view: () => $('#view')?.innerHTML || '' };
}
const ok = () => ({ kind: 'ok', ms: 1, doc: ACK });

async function inbox(/** @type {ReturnType<typeof boot>} */ b) {
  await b.app.start();
  await b.app.go('inbox');
  await settle();
}

test("the buttons are the entry's answers; none when it lists none; disabled before orq 082", async () => {
  let b = boot(ok);
  await inbox(b);
  assert.deepEqual(
    b.$$('[data-act="answer"]').map((e) => e.getAttribute('data-v')),
    ['retry', 'hold'],
  );
  const none = clone(BEFORE);
  none.entries[0].answers = [];
  b = boot(ok, { pending: none });
  await inbox(b);
  assert.equal(b.$$('[data-answer]').length, 0);
  const old = clone(BEFORE);
  delete old.entries[0].answers;
  b = boot(ok, { pending: old });
  await inbox(b);
  assert.equal(b.$$('[data-act="answer"]').length, 0);
  assert.ok(b.$$('button[disabled]').length >= 2);
});

test("the confirmation is a dialog with the command the backend runs (orq's canonical file), Cancel first, focus back on close", async () => {
  const pending = clone(BEFORE);
  pending.file = '/private/fixture/queues/q.toml'; // what orq printed, not the path as asked
  const b = boot(ok, { pending });
  await inbox(b);
  await b.click('[data-act="answer"][data-v="hold"]');
  const dialog = b.$('[data-confirm]');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(b.$('[data-answer-command]').textContent, 'orq answer /private/fixture/queues/q.toml ' + ID + ' hold --json');
  assert.equal(win.document.activeElement?.getAttribute('data-act'), 'answer-cancel', 'Cancel has the focus: a stray Enter sends nothing');
  await b.click('[data-act="answer-cancel"]');
  assert.equal(b.$('[data-confirm]'), null);
  assert.equal(win.document.activeElement?.getAttribute('data-v'), 'hold', 'the focus is back on the button');
  await b.click('[data-act="answer"][data-v="retry"]');
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
  await settle();
  assert.equal(b.$('[data-confirm]'), null);
  assert.equal(win.document.activeElement?.getAttribute('data-v'), 'retry');
  assert.equal(b.answers().length, 0);
});

test('success: busy while it runs, a double click sends one answer, the notice is announced, and the reread shows the entry held', async () => {
  /** @type {(v: any) => void} */
  let release = () => {};
  const b = boot(() => new Promise((r) => (release = r)));
  await inbox(b);
  await b.click('[data-act="answer"][data-v="hold"]');
  b.$('[data-act="answer-confirm"]')?.click();
  b.$('[data-act="answer-confirm"]')?.click(); // a double click: the second finds no button, or is dropped
  await settle();
  assert.equal(b.answers().length, 1);
  assert.deepEqual(b.answers()[0][1], { queue: Q, id: ID, choice: 'hold' });
  const busy = b.$('[data-busy]');
  assert.ok(busy && busy.hasAttribute('disabled') && busy.getAttribute('aria-busy') === 'true');
  assert.equal(b.$$('[data-act="answer"]').length, 0, 'no other answer while one runs');
  release(ok());
  await settle();
  assert.equal(b.answers().length, 1);
  assert.equal(b.$('#toasts').getAttribute('aria-live'), 'polite');
  assert.match(b.$('#toasts').textContent, /Respondido: p1\/901\/refused\/red-1, Segurar/);
  assert.match(b.view(), /respondida: segurar/i, 'the reread pending shows the entry held, with its answer');
});

test('the buttons stay off after an answer until a good pending read', async () => {
  const b = boot(ok);
  await inbox(b);
  b.fake.pendingFails = true;
  await b.confirm('hold');
  assert.equal(b.$$('[data-act="answer"]').length, 0, 'the old pending is spent: no button on it');
  assert.ok(b.$('[data-locked]'));
  b.fake.pendingFails = false;
  await b.app.cycle();
  await settle();
  assert.equal(b.$('[data-locked]'), null);
  assert.deepEqual(
    b.$$('[data-act="answer"]').map((e) => e.getAttribute('data-v')),
    ['retry', 'hold'],
    'back after a good read',
  );
});

test('a timeout after orq wrote reads as an uncertain result, and the reread decides', async () => {
  const b = boot(() => ({ kind: 'uncertain', reason: 'timeout', detail: 'timeout after 20000 ms' }));
  await inbox(b);
  b.fake.pending = clone(HELD); // orq wrote before the deadline
  await b.confirm('hold');
  assert.match(b.view(), /data-kind="uncertain"/);
  assert.match(b.view(), /data-uncertain/);
  assert.match(b.view(), /data-reread="ok"/);
  assert.match(b.view(), /respondida: segurar/i, 'the reread shows what orq wrote');
  // A mismatched document is uncertain too (the backend's check): same card.
  const m = boot(() => ({ kind: 'uncertain', reason: 'mismatch', detail: 'orq-answer answer.choice is "retry"' }));
  await inbox(m);
  await m.confirm('hold');
  assert.match(m.view(), /data-kind="uncertain"/);
});

test('the reread message follows the reread: failed when pending could not be read', async () => {
  const b = boot(() => refusal('answer/answer-unknown-id.json'));
  await inbox(b);
  b.fake.pendingFails = true;
  await b.confirm('hold');
  assert.match(b.view(), /data-code="answer_id_unknown"/);
  assert.match(b.view(), /data-reread="failed"/);
  assert.doesNotMatch(b.view(), /data-reread="ok"/);
});

test('a choice orq does not take: the refusal, then the buttons from the reread pending only', async () => {
  const b = boot(() => refusal('orq-error/answer-choice-not-taken.json'));
  await inbox(b);
  const onlyHold = clone(BEFORE);
  onlyHold.entries[0].answers = ['hold'];
  b.fake.pending = onlyHold;
  await b.confirm('retry');
  assert.match(b.view(), /data-code="answer_choice_not_taken"/);
  assert.match(b.view(), /data-reread="ok"/);
  assert.deepEqual(
    b.$$('[data-act="answer"]').map((e) => e.getAttribute('data-v')),
    ['hold'],
  );
});

test('answers_unusable is tried once more after a short wait, then its text shows, with no endless retry', async () => {
  let b = boot(() => refusal('answer/answer-unusable.json'));
  await inbox(b);
  await b.confirm('hold');
  await wait(20);
  await settle();
  assert.equal(b.answers().length, 2, 'one more try, not more');
  assert.match(b.view(), /data-code="answers_unusable"/);
  assert.match(b.view(), /data-tried-again/);
  assert.equal(b.$('[data-act="answer-again"]'), null);
  // A passing clash: the one retry goes through.
  b = boot((n) => (n === 1 ? refusal('answer/answer-unusable.json') : ok()));
  await inbox(b);
  await b.confirm('hold');
  await wait(20);
  await settle();
  assert.equal(b.answers().length, 2);
  assert.equal(b.$('[data-answer-result]'), null);
});

test('busy (a read holds the slot) is tried again, not shown as a failure', async () => {
  const b = boot((n) => (n < 3 ? { kind: 'busy' } : ok()));
  await inbox(b);
  await b.confirm('hold');
  await wait(20);
  await settle();
  assert.equal(b.answers().length, 3);
  assert.equal(b.$('[data-answer-result]'), null);
  assert.match(b.$('#toasts').textContent, /Respondido/);
});

test('a result that comes back after the queue changed is dropped; nothing shows on the new queue', async () => {
  /** @type {(v: any) => void} */
  let release = () => {};
  const b = boot(() => new Promise((r) => (release = r)));
  await inbox(b);
  await b.confirm('hold');
  await b.app.openQueue(Q2);
  await settle();
  release(refusal('answer/answer-unusable.json'));
  await wait(20);
  await settle();
  assert.equal(b.answers().length, 1, 'no retry on the new queue');
  assert.equal(b.$('[data-answer-result]'), null);
  assert.equal(b.$('[data-busy]'), null);
  assert.equal(b.$('#toasts').textContent, '');
});

test("the app's own refusals are in the person's language, in both catalogs", async () => {
  for (const [lang, re] of [
    ['pt-BR', /O último pending lido é de outra fila/],
    ['en', /The last pending read is of another queue/],
  ]) {
    const b = boot(
      () => ({
        kind: 'refused',
        text: 'orq-desktop refused: …',
        refusal: {
          what: 'x does not offer hold',
          why: 'the last orq pending read another queue',
          next: 'n',
          code: 'answer_not_offered',
          by: 'orq-desktop',
          args: { id: ID, choice: 'hold', reason: 'other_queue' },
        },
      }),
      { lang: String(lang) },
    );
    await inbox(b);
    await b.confirm('hold');
    assert.match(b.view(), re, String(lang));
    assert.doesNotMatch(b.view(), /the last orq pending read another queue/, 'not the English why');
    assert.doesNotMatch(b.view(), /data-by/);
  }
  const s = boot(() => ({
    kind: 'refused',
    text: '',
    refusal: { what: 'w', why: 'y', next: 'n', code: 'answer_in_agent_session', by: 'orq-desktop', args: {} },
  }));
  await inbox(s);
  await s.confirm('hold');
  assert.match(s.view(), /sessão de agente/);
});
