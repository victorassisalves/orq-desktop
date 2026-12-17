// @ts-check
// What became of a message (orq item 149, the status key `message`), in the real app.js over
// happy-dom. The golden has only `"message": null`; the values follow the contract and the
// branch's own message_state.rs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
import { PT, EN, fx, clone } from './helpers.js';
import { docProblem } from '../src/js/contract.js';
import { messageOf } from '../src/js/notes.js';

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

const PENDING = fx('shipmaster-149/shipmaster-pending.json');
const STATUS = fx('shipmaster-149/shipmaster-status.json');
const Q = '/fixture/queues/q.toml';
const E = PENDING.entries.find((/** @type {any} */ e) => e.action === 'rerun');
const PR = PENDING.entries.find((/** @type {any} */ e) => e.action === 'pr_stage');
const T0 = '2026-12-16T11:00:00.000Z';
const T1 = '2026-12-16T12:00:00.000Z';
const T2 = '2026-12-16T13:00:00.000Z';
const MARK = 'ZEBRA149';

/** A message, as orq status writes it. @param {any} [over] */
const msg = (over = {}) => ({ at: T1, attempt: null, choice: 'retry', id: E.id, note: MARK, phase: null, result: null, state: 'queued', to: 'agent', ...over });
const ended = (/** @type {string} */ result, /** @type {any} */ over = {}) => msg({ state: 'done', phase: 'green', attempt: 2, result, ...over });

/** The documents with a message on E's item. @param {any} message @param {{ entry?: any, pe?: any, listed?: boolean, limits?: any }} [o] */
function docs(message, { entry = {}, pe = {}, listed = true, limits } = {}) {
  const status = clone(STATUS);
  const pending = clone(PENDING);
  const e = status.entries.find((/** @type {any} */ x) => x.project === E.project && x.item === E.item);
  Object.assign(e, entry);
  if (message === undefined) for (const x of status.entries) delete x.message;
  else e.message = message;
  if (limits) status.limits.sessions = limits;
  Object.assign(
    pending.entries.find((/** @type {any} */ x) => x.id === E.id),
    pe,
  );
  if (!listed) pending.entries = pending.entries.filter((/** @type {any} */ x) => x.id !== E.id);
  return { status, pending };
}
const WAY = { state: 'can_start', reason: null, start: 'resume' };

async function boot(/** @type {{ status: any, pending: any }} */ d, { lang = 'pt-BR', info = {} } = {}) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  const stored = /** @type {string[]} */ ([]);
  const fake = { ...d, /** @type {null | (() => void)} */ onAnswer: null };
  const app = createApp({
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'app_info') return { queue: null, orq: '/x/shipmaster', bin: 'shipmaster', front: 'x', platform: 'macos', ...info };
      if (cmd === 'orq_answer') {
        if (fake.onAnswer) fake.onAnswer();
        return {
          kind: 'ok',
          ms: 1,
          doc: { schema: 'shipmaster-answer', version: 1, file: Q, text: 't', answer: { id: args.id, choice: args.choice, at: T1 } },
        };
      }
      if (cmd !== 'orq_read') return null;
      return { kind: 'ok', ms: 1, doc: clone(args.sub === 'status' ? fake.status : fake.pending) };
    },
    storage: {
      get: (k) => (k === 'queue' ? Q : k === 'locale' ? lang : null),
      set: (k, v) => {
        stored.push(k + '=' + v);
      },
    },
    languages: [lang],
    answerBusyMs: 1,
    unusableWaitMs: 1,
  });
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  const text = (/** @type {any} */ el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const b = {
    fake,
    $,
    stored,
    text: (/** @type {string} */ s) => text($(s)),
    n: (/** @type {string} */ s) => win.document.querySelectorAll(s).length,
    others: () => JSON.stringify(calls.filter(([c]) => c !== 'orq_answer')),
    commands: () => new Set(calls.map(([c]) => c)),
    click: async (/** @type {string} */ s) => {
      assert.ok($(s), 'no ' + s);
      $(s).click();
      await settle();
    },
    type: async (/** @type {string} */ v) => {
      $('#notetext').value = v;
      $('#notetext').dispatchEvent(new win.Event('input', { bubbles: true }));
      await settle(3);
    },
    cycle: async (/** @type {any} */ next) => {
      Object.assign(fake, next);
      await app.cycle();
      await settle();
    },
    send: async (/** @type {string} */ v) => {
      await b.click('[data-key="note-open-' + E.id + '"]');
      await b.type(v);
      await b.click('#notesend');
    },
  };
  await app.start();
  await app.go('inbox');
  await settle();
  return b;
}
const CARD = '[data-key="entry-' + E.id + '"]';
const SENT = '[data-sent="' + E.id + '"]';
const CUT = '[data-cut="' + E.id + '"]';
const say = (/** @type {string} */ k, /** @type {any} */ v) => PT.t(k, v);
const TRY = say('note.try', { phase: 'GREEN', n: '2' });

test('the goldens of item 149 differ from 145’s only by message, null in every entry, and read', () => {
  assert.equal(docProblem('status', STATUS), null);
  const without = clone(STATUS);
  for (const e of without.entries) {
    assert.equal(e.message, null);
    delete e.message;
  }
  assert.deepEqual(without, fx('shipmaster-145/shipmaster-status.json'));
  assert.deepEqual(PENDING, fx('shipmaster-145/shipmaster-pending.json'));
});

test('absent, null and unknown values are no message, and never refuse the document', async () => {
  const bad = [undefined, null, 7, 'x', [], {}, msg({ choice: 'judge' }), msg({ to: 'pm' }), msg({ state: 'new' }), msg({ at: null }), msg({ note: 7 })];
  for (const m of bad) {
    const d = docs(m);
    assert.equal(docProblem('status', d.status), null);
    assert.equal(messageOf({ message: m }), null);
    const b = await boot(d);
    assert.equal(b.n('[data-fate],[data-sent],[data-cut],[data-said]'), 0, JSON.stringify(m));
    assert.ok(b.$(CARD));
  }
});

test('"Respondidas" from the status alone: queued with the item’s state, working with its attempt and the slots', async () => {
  let b = await boot(docs(msg(), { entry: WAY, listed: false }));
  assert.equal(b.text('[data-sent-count]'), say('note.sent_count', { n: 1 }));
  assert.equal(b.text(SENT + ' [data-state]'), say('note.queued') + ' ' + say('note.now_can_start'));
  assert.ok(b.text(SENT).includes(MARK) && !b.$(SENT + ' [data-act="note-reuse"]'));
  assert.ok(!b.text('[data-group="sent"]').includes(say('note.sent_tip_memory')), 'the status still says it after a restart');
  await b.cycle(docs(msg(), { entry: { state: 'waits', reason: 'not_in_now' }, listed: false }));
  assert.ok(b.text(SENT).includes(say('note.now_not_in_now')));
  await b.cycle(docs(msg({ note: null }), { entry: WAY, listed: false }));
  assert.ok(b.text(SENT).includes(say('note.queued_plain')) && b.text(SENT).includes('sem recado'));
  const run = { entry: { state: 'running', reason: null }, listed: false };
  const working = msg({ state: 'working', phase: 'green', attempt: 2 });
  await b.cycle(docs(working, { ...run, limits: { used: 1, allowed: 2 } }));
  assert.equal(b.text(SENT + ' [data-state]'), say('note.working', { try: TRY }));
  await b.cycle(docs(working, { ...run, limits: { used: 2, allowed: 2 } }));
  assert.ok(b.text(SENT).includes(say('note.slots_full')));
  await b.cycle(docs({ ...working, note: null }, run));
  assert.ok(b.text(SENT).includes(say('note.working_plain', { try: TRY })));
  for (const state of ['queued', 'working']) {
    await b.cycle(docs(msg({ state }), { entry: { state: 'done', reason: null }, listed: false }));
    assert.equal(b.n('[data-sent],[data-cut]'), 0, 'a done item has no open card');
  }
  b = await boot(docs(msg(), { entry: WAY }));
  assert.equal(b.n(SENT), 0, 'a pending entry is never hidden, nor shown twice');
  assert.ok(b.$(CARD));
});

test('"Interrompidas": only out of pending and not done; can_start offers no resend and says what to do', async () => {
  const cut = ended('interrupted');
  let b = await boot(docs(cut, { entry: WAY, listed: false }));
  assert.equal(b.text('[data-group="cut"] h2'), say('note.cut_title', { n: 1 }));
  assert.ok(b.text(CUT).includes(say('note.cut', { try: TRY })) && b.text(CUT).includes(say('note.cut_kept')));
  assert.equal(b.text(CUT + ' [data-log]'), STATUS.file + '.orq/logs/' + E.project + '-' + E.item + '.log');
  assert.equal(b.n(CUT + ' [data-act^="note-"],' + CUT + ' [data-act="answer"]'), 0);
  assert.equal(b.n('[data-sent]'), 0);
  await b.cycle(docs({ ...cut, note: null }, { entry: WAY, listed: false }));
  assert.ok(b.text(CUT).includes(say('note.cut_kept_plain')) && !b.text(CUT).includes(say('note.cut_kept')));
  await b.cycle(docs(cut, { entry: { state: 'waits', reason: 'area_held' }, listed: false }));
  assert.ok(b.text(CUT).includes(PT.label('reason', 'area_held')) && !b.$(CUT + ' [data-todo]'));
  await b.cycle(docs(cut, { entry: { state: 'done', reason: null }, listed: false }));
  assert.equal(b.n('[data-cut]'), 0);
  // In pending (two_interrupts): the card offers to send it again.
  await b.cycle(docs(cut, { entry: { state: 'waits_for_person', reason: 'two_interrupts' } }));
  assert.equal(b.n('[data-cut]'), 0);
  assert.ok(b.text(CARD + ' [data-fate]').includes(say('fate.interrupted', { try: TRY })) && b.$(CARD + ' [data-act="note-reuse"]'));
});

test('the fate on the pending card, joined by item: every result, with a note and without', async () => {
  const b = await boot(docs(null));
  const fate = () => b.text(CARD + ' [data-fate]');
  for (const result of ['ok', 'refused', 'failed', 'wrong_test', 'interrupted']) {
    await b.cycle(docs(ended(result, { id: 'p1/901/refused/older-1' })));
    assert.ok(fate().includes(say('fate.' + result, { try: TRY })), result + ': ' + fate());
    assert.equal(fate().includes(say('note.fate_unread')), result === 'failed');
    assert.equal(fate().includes(say('note.fate_then')), result === 'ok');
    assert.ok(b.$(CARD + ' [data-act="note-reuse"]'));
    await b.cycle(docs(ended(result, { note: null })));
    assert.ok(fate().includes(say('fate.' + result + '_plain', { try: TRY })));
    assert.ok(!b.$(CARD + ' [data-act="note-reuse"]') && !fate().includes(say('note.fate_unread')));
  }
  await b.cycle(docs(ended('brand_new')));
  assert.ok(fate().includes(say('fate.ended', { try: TRY })));
  await b.cycle(docs(msg({ state: 'done', note: null })));
  assert.ok(fate().includes(say('note.fate_no_session')));
  await b.cycle(docs(ended('failed'), { pe: { accepts: [] } }));
  assert.ok(fate() && !b.$(CARD + ' [data-act="note-reuse"]'), 'only accepts offers to write again');
});

test('not delivered: the same id keeps the note, a hold discards it, another id says nothing of it; the PR stage no longer warns', async () => {
  const none = msg({ state: 'not_delivered' });
  const b = await boot(docs(none));
  const fate = () => b.text(CARD + ' [data-fate]');
  assert.ok(fate().includes(say('note.fate_none')) && fate().includes(say('note.kept_command')) && fate().includes(say('note.kept_drop')));
  assert.ok(!fate().includes(say('note.kept_pr')));
  await b.cycle(docs(none, { pe: { command: null } }));
  assert.ok(fate().includes(say('note.kept_only')) && !fate().includes(say('note.kept_command')));
  await b.cycle(docs(none, { pe: { held: true } }));
  assert.ok(fate().includes(say('note.kept_held')) && !fate().includes(say('note.kept_drop')));
  await b.cycle(docs({ ...none, id: 'p1/901/refused/older-1' }));
  assert.ok(fate().includes(say('note.fate_none')) && !fate().includes('guardado'));
  await b.cycle(docs({ ...none, note: null }));
  assert.ok(fate().includes(say('note.fate_none_plain')) && !fate().includes('guardado'));
  await b.cycle(docs(none, { pe: { action: 'merge', answers: [], accepts: [] } }));
  assert.ok(fate().includes(say('note.fate_merge')) && !b.$(CARD + ' [data-act="note-reuse"]'));
  const d = docs(null);
  d.status.entries.find((/** @type {any} */ x) => x.item === PR.item).message = { ...none, id: PR.id };
  await b.cycle(d);
  // An orq that has `message` has item 150 too: another note there does start a session.
  const kept = b.text('[data-key="entry-' + PR.id + '"] [data-fate]');
  assert.ok(kept.includes(say('note.kept_drop')) && !kept.includes(say('note.kept_pr')));
});

test('after a send: "enviado" until a status knows it, by at; then the status alone, in one card', async () => {
  const b = await boot(docs(null));
  // A status read before the send, with the message before it.
  b.fake.onAnswer = () => Object.assign(b.fake, docs(ended('failed', { at: T0, note: 'antes' }), { entry: WAY, listed: false }));
  await b.send(MARK);
  assert.ok(b.text(SENT).includes(say('note.sent')) && b.text(SENT).includes(MARK) && !b.text(SENT).includes('antes'));
  await b.cycle(docs(null, { entry: WAY, listed: false }));
  assert.ok(b.text(SENT).includes(say('note.sent')), 'null: not known yet');
  await b.cycle(docs(msg(), { entry: WAY, listed: false }));
  assert.equal(b.n('[data-sent]'), 1);
  assert.equal(b.text('[data-sent-count]'), say('note.sent_count', { n: 1 }));
  assert.ok(b.text(SENT).includes(say('note.queued')) && !b.text(SENT).includes(say('note.sent')));
  // Interrupted, and a later message from a terminal: what this app sent says nothing more.
  await b.cycle(docs(ended('interrupted'), { entry: WAY, listed: false }));
  assert.ok(b.$(CUT) && !b.$(SENT));
  await b.cycle(docs(msg({ at: T2, note: 'do terminal' }), { entry: WAY, listed: false }));
  assert.ok(b.n('[data-sent]') === 1 && b.text(SENT).includes('do terminal') && !b.text(SENT).includes(MARK));
  await b.cycle(docs(msg({ at: T2 }), { entry: { state: 'done', reason: null }, listed: false }));
  assert.equal(b.n('[data-sent],[data-cut]'), 0);
  // Without the key: the screen of 726a232.
  const old = await boot(docs(undefined));
  old.fake.onAnswer = () => Object.assign(old.fake, docs(undefined, { entry: WAY, listed: false }));
  await old.send(MARK);
  assert.ok(old.text(SENT).includes(say('note.sent')) && old.text('[data-group="sent"]').includes(say('note.sent_tip_memory')));
});

test('writing again: the whole text by at, through new ids; else the masked one, with a warning that follows the typing', async () => {
  const whole = MARK + ' token=abc';
  const masked = MARK + ' token=[masked]';
  const next = { pe: { id: 'p1/901/refused/green-2' }, entry: {} };
  const reuse = '[data-key="note-reuse-' + next.pe.id + '"]';
  const b = await boot(docs(null));
  b.fake.onAnswer = () => Object.assign(b.fake, docs(msg({ note: masked }), { entry: WAY, listed: false }));
  await b.send(whole);
  assert.ok(b.$(SENT + ' [data-masked]') && !b.text(SENT).includes('token=abc'));
  await b.cycle(docs(ended('refused', { note: masked }), { pe: { id: 'p1/901/refused/fix-9' } }));
  await b.cycle(docs(ended('refused', { note: masked }), next));
  await b.click(reuse);
  assert.equal(b.$('#notetext').value, whole);
  assert.ok(b.$('#notemask').hidden);
  await b.click('[data-act="note-cancel"]');
  // Another message since: this app does not have its text.
  await b.cycle(docs(ended('refused', { note: 'x=[masked]', at: T2 }), next));
  await b.click(reuse);
  assert.equal(b.$('#notetext').value, 'x=[masked]');
  assert.ok(!b.$('#notemask').hidden);
  await b.type('x=novo');
  assert.ok(b.$('#notemask').hidden);
  await b.cycle({});
  assert.ok(b.$('#notemask').hidden && b.$('#notetext').value === 'x=novo');
  // The mask can make a note longer than the limit: it opens, and waits for a cut.
  const long = await boot(docs(ended('refused', { note: 'key:[masked] '.repeat(1365) })));
  await long.click('[data-key="note-reuse-' + E.id + '"]');
  assert.ok(long.$('#notesend').disabled && /Corte/.test(long.text('#notesize')));
});

test('the status note stays out of the log and the storage, and an old message raises no notice', async () => {
  const b = await boot(docs(null));
  const before = b.commands();
  await b.cycle(docs(msg({ state: 'not_delivered', at: '2026-01-01T00:00:00.000Z' })));
  await b.click('[data-key="note-reuse-' + E.id + '"]');
  assert.equal(b.$('#notetext').value, MARK);
  assert.ok(!b.others().includes(MARK) && !b.stored.join().includes(MARK));
  assert.equal(b.text('#toasts') + b.text('#announce'), '');
  assert.deepEqual(
    [...b.commands()].filter((c) => !before.has(c) && c !== 'log_front'),
    [],
  );
  // A status the app refuses: the reason in the log has no note either.
  const bad = docs(msg());
  bad.status.entries[0].state = 7;
  await b.cycle(bad);
  assert.ok(b.others().includes('refuses the document') && !b.others().includes(MARK));
});

test('in English, and inside an agent session nothing offers to write', async () => {
  const b = await boot(docs(ended('failed')), { lang: 'en', info: { in_agent_session: true } });
  const t = b.text(CARD + ' [data-fate]');
  assert.ok(t.includes(EN.t('fate.failed', { try: 'GREEN, attempt 2' })) && t.includes(EN.t('note.fate_unread')), t);
  assert.equal(b.n('[data-act="note-reuse"]'), 0);
  const cut = await boot(docs(ended('interrupted'), { entry: WAY, listed: false }), { lang: 'en' });
  assert.ok(cut.text(CUT).includes('Do not send it again'));
});
