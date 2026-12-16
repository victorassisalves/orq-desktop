// @ts-check
// The app's one write, in the real app.js over happy-dom, with the real orq's documents
// (fixtures/answer/, from scripts/make-answer-queue.sh). The fake backend's pending changes
// after an answer as orq's does (the entry held), so a reread shows something new: counting
// reads is not the proof, what the screen shows is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
import { STATUS, PT, EN, fx, clone } from './helpers.js';
import { outcomeCard, UNCERTAIN_REASONS } from '../src/js/screens/errors.js';
import { str } from '../src/js/html.js';

// The product's own page (src/index.html), without its script: the regions the tests check
// (#toasts, #announce) are the real ones.
const INDEX = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const PAGE = /<body>([\s\S]*)<\/body>/.exec(INDEX)?.[1].replace(/<script[\s\S]*?<\/script>/g, '') || '';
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
/**
 * Waits until `done()` holds, then settles. The app counts its tries, not wall time, so a test
 * waits for the state, never a fixed time: Windows timers run at about 15 ms, so ten 1 ms
 * sleeps take 150 ms there. Gives up after `ms` and lets the assertions say what is missing.
 */
const until = async (/** @type {() => unknown} */ done, ms = 5000) => {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) {
    await wait(5);
    await settle();
  }
  await settle();
};
const Q = '/fixture/queues/q.toml';
const Q2 = '/fixture/queues/other.toml';
const ID = 'p1/901/refused/red-1';
const BEFORE = fx('answer/pending-before.json');
const HELD = fx('answer/pending-held.json');
const ACK = fx('answer/answer-hold.json');
const INFO = { queue: null, wsl: false, orq: '/usr/local/bin/orq', bin: 'orq', front: 'x', platform: 'macos' };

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
function boot(onAnswer, { pending = BEFORE, lang = 'pt-BR', env = {}, info = {} } = {}) {
  page();
  const calls = /** @type {[string, any, number][]} */ ([]);
  const fake = { pending: clone(pending), pendingFails: false, pendingBusy: false, answers: 0 };
  const app = createApp({
    invoke: async (cmd, args) => {
      calls.push([cmd, args, Date.now()]);
      if (cmd === 'app_info') return { ...INFO, ...info };
      if (cmd === 'log_front') return null;
      if (cmd === 'orq_answer') {
        const out = await onAnswer(++fake.answers, args);
        if (out && out.kind === 'ok') fake.pending = clone(HELD);
        return out;
      }
      if (args?.sub === 'status') return { kind: 'ok', ms: 1, doc: STATUS };
      if (fake.pendingFails) return { kind: 'timeout', after_ms: 20000 };
      if (fake.pendingBusy) return { kind: 'busy' };
      const doc = clone(fake.pending);
      if (args?.path === Q2) doc.file = Q2;
      return { kind: 'ok', ms: 1, doc };
    },
    storage: { get: (k) => (k === 'queue' ? Q : k === 'locale' ? lang : null), set: () => {} },
    languages: [lang],
    answerBusyMs: 1,
    unusableWaitMs: 5,
    ...env,
  });
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  const $$ = (/** @type {string} */ s) => [...win.document.querySelectorAll(s)];
  const answers = () => calls.filter(([c]) => c === 'orq_answer');
  const logs = () => calls.filter(([c]) => c === 'log_front').map(([, a]) => String(a.message));
  const focused = () => /** @type {any} */ (win.document.activeElement);
  const click = async (/** @type {string} */ s) => {
    $(s)?.click();
    await settle();
  };
  /** Opens the confirmation for `choice` and confirms it. */
  const confirm = async (choice = 'hold') => {
    await click('[data-act="answer"][data-v="' + choice + '"]');
    await click('[data-act="answer-confirm"]');
  };
  return { app, calls, fake, $, $$, answers, logs, focused, click, confirm, view: () => $('#view')?.innerHTML || '' };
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
  // Confirm twice in one tick, before any render could take the button away: the guard alone
  // keeps it to one call.
  b.app.answer(ID, 'hold');
  b.app.answer(ID, 'hold');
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
  await until(() => b.$('[data-tried-again]'));
  assert.equal(b.answers().length, 2, 'one more try, not more');
  assert.match(b.view(), /data-code="answers_unusable"/);
  assert.match(b.view(), /data-tried-again/);
  assert.equal(b.$('[data-act="answer-again"]'), null);
  // A passing clash: the one retry goes through.
  b = boot((n) => (n === 1 ? refusal('answer/answer-unusable.json') : ok()));
  await inbox(b);
  await b.confirm('hold');
  await until(() => /Respondido/.test(b.$('#toasts').textContent));
  assert.equal(b.answers().length, 2);
  assert.equal(b.$('[data-answer-result]'), null);
});

test('busy (a read holds the slot) is tried again, not shown as a failure', async () => {
  const b = boot((n) => (n < 3 ? { kind: 'busy' } : ok()));
  await inbox(b);
  await b.confirm('hold');
  await until(() => /Respondido/.test(b.$('#toasts').textContent));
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

// ---- the recheck of 8ee74bd: each defense has a test that fails without it ----

test('the page announces results in stable regions: #toasts polite, #announce an alert; the card itself is no alert', async () => {
  const b = boot(() => refusal('answer/answer-unknown-id.json'));
  await inbox(b);
  assert.equal(b.$('#toasts').getAttribute('role'), 'status');
  assert.equal(b.$('#toasts').getAttribute('aria-live'), 'polite');
  assert.equal(b.$('#announce').getAttribute('role'), 'alert');
  await b.confirm('hold');
  const card = b.$('[data-answer-result]');
  assert.ok(card);
  assert.equal(card.getAttribute('role'), null, 'a redrawn alert would be announced twice');
  assert.ok(b.$('#announce').textContent.trim().length > 0, 'the result is announced once, outside the view');
});

test('focus: the result card keeps it through the reread and a later poll; on success it goes to the entry', async () => {
  const b = boot(() => refusal('answer/answer-unknown-id.json'));
  await inbox(b);
  await b.confirm('hold');
  assert.equal(b.focused()?.getAttribute('data-answer-result'), ID, 'after the reread render');
  b.fake.pending = clone(HELD); // the region changes
  await b.app.cycle();
  await settle();
  assert.equal(b.focused()?.getAttribute('data-answer-result'), ID, 'after a poll that redraws the region');
  const s = boot(ok);
  await inbox(s);
  await s.confirm('hold');
  assert.equal(s.focused()?.getAttribute('data-key'), 'entry-' + ID, 'success: the entry card, a set place');
});

test("focus: the dialog's Cancel keeps it through a poll that redraws the inbox", async () => {
  const b = boot(ok);
  await inbox(b);
  await b.click('[data-act="answer"][data-v="hold"]');
  assert.equal(b.focused()?.getAttribute('data-act'), 'answer-cancel');
  const more = clone(BEFORE);
  more.entries.push({ ...clone(BEFORE.entries[0]), id: 'p1/902/refused/red-1', item: '902' });
  more.count = 2;
  b.fake.pending = more;
  await b.app.cycle();
  await settle();
  assert.ok(b.$('[role="dialog"]'), 'still open: hold is still offered');
  assert.equal(b.focused()?.getAttribute('data-act'), 'answer-cancel');
  assert.ok(b.$('[data-key="answer-confirm-' + ID + '"]'));
  assert.ok(b.$('[data-key="answer-' + ID + '-hold"]'));
});

test('Escape closes the dialog only from inside it, not from the queue field', async () => {
  const b = boot(ok);
  await inbox(b);
  await b.click('[data-act="answer"][data-v="hold"]');
  const key = () => win.document.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  b.$('#qf').focus();
  key();
  await settle();
  assert.ok(b.$('[role="dialog"]'), "Escape in the queue field is the field's");
  b.$('[data-act="answer-cancel"]').focus();
  key();
  await settle();
  assert.equal(b.$('[role="dialog"]'), null);
});

test('the dialog closes when the choice is no longer offered, and the focus goes to the entry', async () => {
  const b = boot(ok);
  await inbox(b);
  await b.click('[data-act="answer"][data-v="hold"]');
  const onlyRetry = clone(BEFORE);
  onlyRetry.entries[0].answers = ['retry'];
  b.fake.pending = onlyRetry;
  await b.app.cycle();
  await settle();
  assert.equal(b.$('[role="dialog"]'), null);
  assert.equal(b.focused()?.getAttribute('data-key'), 'entry-' + ID);
  assert.equal(b.answers().length, 0);
});

test('the reread message: "failed" when the reread was busy (nothing read), then "read again" after a later good read', async () => {
  const b = boot(() => refusal('answer/answer-unknown-id.json'));
  await inbox(b);
  b.fake.pendingBusy = true;
  await b.confirm('hold');
  assert.match(b.view(), /data-reread="failed"/, 'busy read nothing: never "read again"');
  b.fake.pendingBusy = false;
  await b.app.cycle();
  await settle();
  assert.match(b.view(), /data-reread="ok"/, 'follows the real state');
  const f = boot(() => refusal('answer/answer-unknown-id.json'));
  await inbox(f);
  f.fake.pendingFails = true;
  await f.confirm('hold');
  assert.match(f.view(), /data-reread="failed"/);
  f.fake.pendingFails = false;
  await f.app.cycle();
  await settle();
  assert.match(f.view(), /data-reread="ok"/);
});

test('busy for the whole budget: tries in proportion to it, then the busy card, and no lock (orq never ran)', async () => {
  const b = boot(() => ({ kind: 'busy' }), { env: { answerBusyBudgetMs: 10 } });
  await inbox(b);
  await b.confirm('hold');
  await until(() => /data-kind="busy"/.test(b.view()));
  assert.equal(b.answers().length, 11, '1 + budget / step tries');
  assert.match(b.view(), /data-kind="busy"/);
  assert.equal(b.$('[data-locked]'), null);
  assert.deepEqual(
    b.$$('[data-act="answer"]').map((e) => e.getAttribute('data-v')),
    ['retry', 'hold'],
  );
  // The default budget covers the longest read: far more than the old 10 tries.
  const d = boot((n) => (n < 40 ? { kind: 'busy' } : ok()), { env: { answerBusyMs: 0.01 } });
  await inbox(d);
  await d.confirm('hold');
  await until(() => /Respondido/.test(d.$('#toasts').textContent));
  assert.equal(d.answers().length, 40);
  assert.match(d.$('#toasts').textContent, /Respondido/);
});

test('answers_unusable: the one retry waits unusableWaitMs', async () => {
  const b = boot(() => refusal('answer/answer-unusable.json'), { env: { unusableWaitMs: 60 } });
  await inbox(b);
  await b.confirm('hold');
  await until(() => b.answers().length >= 2);
  const [first, second] = b.answers();
  assert.ok(second, 'retried');
  assert.ok(second[2] - first[2] >= 55, 'waited ' + (second[2] - first[2]) + ' ms');
});

test('the lock: after an uncertain result and after a refusal (pending unread), not after a call that never ran', async () => {
  for (const out of [{ kind: 'uncertain', reason: 'timeout', detail: 'd' }, refusal('answer/answer-unknown-id.json')]) {
    const b = boot(() => out);
    await inbox(b);
    b.fake.pendingFails = true;
    await b.confirm('hold');
    assert.equal(b.$$('[data-act="answer"]').length, 0, String(out.kind));
  }
  for (const out of [
    { kind: 'invalid_request', detail: 'd' },
    { kind: 'not_found', detail: 'd' },
    { kind: 'spawn_failed', detail: 'd' },
  ]) {
    const b = boot(() => out);
    await inbox(b);
    b.fake.pendingFails = true;
    await b.confirm('hold');
    assert.equal(b.$$('[data-act="answer"]').length, 2, out.kind + ': orq never ran');
  }
});

test('a dropped result after the queue changed (or the same queue reopened) leaves a quiet notice when it may have been written', async () => {
  const cases = [
    { out: ok(), re: /gravada na fila \/fixture\/queues\/q\.toml/, reopen: Q },
    { out: { kind: 'uncertain', reason: 'timeout', detail: 'd' }, re: /pode ter sido gravada na fila \/fixture\/queues\/q\.toml/, reopen: Q2 },
  ];
  for (const { out, re, reopen } of cases) {
    /** @type {(v: any) => void} */
    let release = () => {};
    const b = boot(() => new Promise((r) => (release = r)));
    await inbox(b);
    await b.confirm('hold');
    await b.app.openQueue(reopen);
    await settle();
    release(out);
    await settle();
    assert.equal(b.$('[data-answer-result]'), null, 'nothing on the screen');
    assert.match(b.$('#toasts').textContent, re);
    assert.doesNotMatch(b.$('#toasts').textContent, /Respondido:/, 'not the success of the new screen');
  }
});

test('every uncertain reason the backend sends is a sentence in both languages, never the raw code', () => {
  for (const i of [PT, EN]) {
    for (const reason of UNCERTAIN_REASONS) {
      const out = str(outcomeCard(i, 'orq answer …', { kind: 'uncertain', reason, detail: 'd' }));
      assert.ok(!out.includes('(' + reason + ')'), i.locale + ' ' + reason);
      assert.ok(!out.includes('uncertain_reason.'), 'no missing key');
    }
  }
});

test('an uncertain result goes to the log with its reason and detail', async () => {
  const b = boot(() => ({ kind: 'uncertain', reason: 'mismatch', detail: 'orq-answer answer.choice is "retry"' }));
  await inbox(b);
  await b.confirm('hold');
  assert.ok(
    b.logs().some((m) => m.includes('uncertain (mismatch: orq-answer answer.choice is "retry")')),
    b.logs().join('\n'),
  );
  assert.match(b.view(), /a confirmação não bate com o pedido/);
});

test("all the app's own refusal reasons, in both languages", async () => {
  const reasons = ['no_pending', 'other_queue', 'unknown_id', 'not_listed'];
  for (const i of [PT, EN]) {
    for (const reason of reasons) {
      const b = boot(
        () => ({
          kind: 'refused',
          text: 'orq-desktop refused: …',
          refusal: {
            what: 'w',
            why: 'english why ' + reason,
            next: 'n',
            code: 'answer_not_offered',
            by: 'orq-desktop',
            args: { id: ID, choice: 'hold', reason },
          },
        }),
        { lang: i.locale },
      );
      await inbox(b);
      await b.confirm('hold');
      assert.ok(b.view().includes(i.t('answer_reason.' + reason)), i.locale + ' ' + reason);
      assert.ok(!b.view().includes('english why'), i.locale + ' ' + reason + ': not the English why');
    }
    const s = boot(
      () => ({
        kind: 'refused',
        text: '',
        refusal: { what: 'w', why: 'english why', next: 'n', code: 'answer_in_agent_session', by: 'orq-desktop', args: {} },
      }),
      { lang: i.locale },
    );
    await inbox(s);
    await s.confirm('hold');
    assert.ok(s.view().includes(i.t('answer_reason.in_session')), i.locale + ' in_session');
  }
});

test('inside an agent session the answer buttons are off, with the reason, and nothing is sent', async () => {
  const b = boot(ok, { info: { in_agent_session: true } });
  await inbox(b);
  assert.equal(b.$$('[data-act="answer"]').length, 0);
  assert.ok(b.$('[data-in-session]'));
  assert.ok(b.view().includes(PT.t('answer_reason.in_session')));
  assert.ok(!b.view().includes(PT.t('ui.no_back')), 'no "no back end yet" badge: the back end refuses here');
  assert.equal(b.answers().length, 0);
});

test("after the app's own refusal (orq never ran) the buttons are not locked", async () => {
  const b = boot(() => ({
    kind: 'refused',
    text: '',
    refusal: { what: 'w', why: 'y', next: 'n', code: 'answer_not_offered', by: 'orq-desktop', args: { id: ID, choice: 'hold', reason: 'other_queue' } },
  }));
  await inbox(b);
  b.fake.pendingFails = true;
  await b.confirm('hold');
  assert.equal(b.$('[data-locked]'), null);
  assert.equal(b.$$('[data-act="answer"]').length, 2);
});

test('the front translates every uncertain reason the backend lists (fixtures/uncertain-reasons.json, written by Rust)', () => {
  const fromRust = JSON.parse(readFileSync(new URL('../fixtures/uncertain-reasons.json', import.meta.url), 'utf8'));
  for (const r of fromRust) assert.ok(UNCERTAIN_REASONS.includes(r), r);
  // And the other way: the page translates nothing the backend no longer sends, but for
  // the one reason only the page makes (its call to the backend failed).
  const FRONT_ONLY = ['ipc_failed'];
  for (const r of UNCERTAIN_REASONS) assert.ok(fromRust.includes(r) || FRONT_ONLY.includes(r), r + ': stale');
});

test('Detalhes stays open through a poll that redraws the card; "Abrir o item" opens the panel, and Escape gives the focus back', async () => {
  const pending = clone(BEFORE);
  const e = STATUS.entries[0];
  Object.assign(pending.entries[0], { project: e.project, item: e.item });
  const b = boot(ok, { pending });
  await inbox(b);
  const more = () => b.$('details[data-key="more-' + ID + '"]');
  assert.equal(more().open, false);
  more().open = true;
  b.fake.pending.entries[0].why = 'another why';
  await b.app.cycle();
  await settle();
  assert.match(b.view(), /another why/);
  assert.equal(more().open, true);
  await b.click('[data-act="detail"]');
  assert.ok(b.$('[data-detail="' + e.project + '/' + e.item + '"]'));
  assert.equal(b.focused()?.getAttribute('data-act'), 'detail-close');
  win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
  await settle();
  assert.equal(b.$('[data-detail]'), null);
  assert.equal(b.focused()?.getAttribute('data-act'), 'detail');
});
