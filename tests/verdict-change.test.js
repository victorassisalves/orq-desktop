// @ts-check
// A verdict on a reported test (orq item 146), a change asked for before the merge (item 147) and
// one more fix with a note (item 150), in the real app.js over happy-dom. The documents are the
// real program's (fixtures/shipmaster-146-147, SOURCE), one folder per moment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
import { PT, EN, fx, clone } from './helpers.js';
import { docProblem } from '../src/js/contract.js';
import { meSet } from '../src/js/filters.js';
import { boardEntry } from '../src/js/pipeline.js';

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
const at = (/** @type {string} */ name, /** @type {string} */ doc) => fx('shipmaster-146-147/' + name + '/' + doc + '.json');
/** The documents of one moment; `report` when it was kept. @param {string} name @param {boolean} [report] */
const moment = (name, report = false) => ({ status: at(name, 'status'), pending: at(name, 'pending'), report: report ? at(name, 'report') : null });
const CHANGE = [
  'merge',
  'change-queued',
  'change-working',
  'change-checking',
  'change-made',
  'change-nothing',
  'change-stopped',
  'change-closed',
  'change-left',
  'change-moved',
  'change-missed',
  'cap',
];
const JUDGE = ['judge', 'judge-again', 'judge-queued', 'judge-changed', 'judge-reported-again', 'judge-by-hand'];
const Q = '/fixture/queues/q.toml';
const say = (/** @type {string} */ k, /** @type {any} */ v) => PT.t(k, v);

/** @param {any} d @param {{ lang?: string, onAnswer?: (args: any) => any, clock?: { t: number }, stored?: Map<string, string>, info?: any }} [o] */
async function boot(d, { lang = 'pt-BR', onAnswer, clock = { t: Date.parse('2026-12-17T13:00:00.000Z') }, stored = new Map(), info = {} } = {}) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  const fake = { ...d };
  stored.set('queue', Q);
  stored.set('locale', lang);
  const app = createApp({
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'app_info') return { queue: null, orq: '/x/shipmaster', bin: 'shipmaster', front: 'x', platform: 'macos', ...info };
      if (cmd === 'orq_answer') return onAnswer ? onAnswer(args) : null;
      if (cmd !== 'orq_read') return null;
      const doc = fake[args.sub];
      return doc ? { kind: 'ok', ms: 1, doc: clone(doc) } : { kind: 'failed', exit: 1, stderr: 'no report' };
    },
    storage: { get: (k) => stored.get(k) ?? null, set: (k, v) => void stored.set(k, v) },
    languages: [lang],
    answerBusyMs: 1,
    unusableWaitMs: 1,
    now: () => clock.t,
  });
  const $ = (/** @type {string} */ s) => /** @type {any} */ (win.document.querySelector(s));
  const b = {
    app,
    fake,
    $,
    stored,
    n: (/** @type {string} */ s) => win.document.querySelectorAll(s).length,
    text: (s = '#view') => ($(s) ? $(s).textContent.replace(/\s+/g, ' ').trim() : ''),
    answers: () => calls.filter(([c]) => c === 'orq_answer').map(([, a]) => a),
    others: () => JSON.stringify(calls.filter(([c]) => c !== 'orq_answer')),
    reports: () => calls.filter(([c, a]) => c === 'orq_read' && a.sub === 'report').length,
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
    cycle: async (/** @type {any} */ next = {}) => {
      Object.assign(fake, next);
      await app.cycle();
      await settle();
    },
  };
  await app.start();
  await app.go('inbox');
  await settle();
  return b;
}
const idOf = (/** @type {string} */ name) => at(name, 'pending').entries[0].id;
const card = (/** @type {string} */ name) => '[data-key="entry-' + idOf(name) + '"]';
const open = (/** @type {string} */ name) => '[data-key="note-open-' + idOf(name) + '"]';
const MERGE = idOf('merge');
const SENT = '[data-sent="' + MERGE + '"]';
const RETRY = '[data-answer="retry"]',
  HOLD = '[data-answer="hold"]';
/** The real answer document of a change, or one of its form. @param {any} args */
const took = (args, text = 'shipmaster: answered') => ({
  kind: 'ok',
  ms: 1,
  doc: { schema: 'shipmaster-answer', version: 1, file: Q, text, answer: { id: args.id, choice: args.choice, at: '2026-12-17T13:00:00.000Z' } },
});
const refused = (/** @type {string} */ code) => ({
  kind: 'refused',
  text: 'shipmaster refused: WHAT\nWhy: WHY\nNext: NEXT',
  refusal: { what: 'WHAT', why: 'WHY', next: 'NEXT', code, by: 'shipmaster', args: { id: MERGE, choice: 'change' } },
});

test('the real documents read, and main’s goldens have no new key', () => {
  for (const name of [...CHANGE, ...JUDGE])
    for (const doc of /** @type {const} */ (['status', 'pending'])) {
      assert.equal(docProblem(doc, at(name, doc)), null, name);
      const golden = fx('shipmaster-149/shipmaster-' + doc + '.json');
      for (const e of at(name, doc).entries) assert.deepEqual(Object.keys(e).sort(), Object.keys(golden.entries[0]).sort(), name);
    }
  for (const name of CHANGE) assert.equal(docProblem('report', at(name, 'report')), null, name);
});

test('146: the verdict is the person’s, by accepts and not by action; no retry, no command to copy; hold stays', async () => {
  for (const name of ['judge', 'judge-again']) {
    const b = await boot(moment(name));
    const c = card(name);
    assert.ok(b.$('[data-group="you"] ' + c), name);
    assert.ok(b.text(c).includes('demo::red_case') && b.text(c + ' [data-report]').endsWith('.json'));
    assert.equal(b.text(open(name)), say('note.open_judge'));
    assert.equal(b.n(c + ' ' + RETRY) + b.n(c + ' [data-key^="inbox.copy"]'), 0, name);
    assert.equal(b.n(c + ' ' + HOLD), 1);
    assert.ok(b.text(c + ' [data-what]').includes(say(name === 'judge' ? 'plain.judge_test' : 'plain.verdict_again')));
  }
  const hand = await boot(moment('judge-by-hand'));
  assert.equal(hand.text(card('judge-by-hand') + ' [data-what]'), say('plain.judge_hand'));
  assert.ok(hand.$(card('judge-by-hand') + ' [data-next]') && !hand.$('[data-act="note-open"]'));
  // Only one of the two verdicts: nothing to decide with.
  const half = moment('judge');
  half.pending.entries[0].accepts.pop();
  assert.equal((await boot(half)).n('[data-act="note-open"]'), 0);
});

test('146: a choice is needed, the note is not; each choice says what it does, and only test_wrong warns of code', async () => {
  for (const [choice, note] of /** @type {[string, string][]} */ ([
    ['test_wrong', ''],
    ['test_right', 'SECRET'],
  ])) {
    const b = await boot(moment('judge'), {
      onAnswer: (a) => {
        Object.assign(b.fake, moment('judge-queued'));
        return took(a);
      },
    });
    await b.click(open('judge'));
    await b.type('SECRET');
    assert.ok(b.$('#notesend').disabled && !b.$('[data-note-command]'), 'no choice yet');
    await b.click('[data-key="note-pick-' + choice + '"]');
    assert.equal(b.$('#notetext').value, 'SECRET');
    assert.equal(b.$('[data-key="note-pick-' + choice + '"]').getAttribute('aria-pressed'), 'true');
    assert.equal(b.text('[data-pick]'), say('judge.' + choice + '_do'));
    assert.equal(b.n('[data-warn]'), choice === 'test_wrong' ? 1 : 0);
    assert.ok(b.text('[data-note-command]').endsWith(choice + ' --note --json'));
    await b.type(note);
    assert.ok(b.text('[data-note-command]').endsWith(choice + (note ? ' --note --json' : ' --json')));
    assert.equal(b.$('#notesend').disabled, false);
    await b.click('#notesend');
    assert.deepEqual(b.answers(), [{ queue: Q, id: idOf('judge'), choice, ...(note ? { note } : {}) }]);
    assert.equal(b.$('#notetext'), null, 'the box closes with no note too');
    assert.equal(b.text('#toasts'), say('note.done_judge', { id: idOf('judge') }));
    assert.ok(!b.others().includes('SECRET'));
  }
});

test('146: a refused verdict with no note stays in the box, with its own words', async () => {
  const b = await boot(moment('judge'), { onAnswer: () => refused('answer_choice_not_taken') });
  await b.click(open('judge'));
  await b.click('[data-key="note-pick-test_right"]');
  await b.click('#notesend');
  assert.ok(b.text('[data-note-result="not_sent"]').includes(say('note.not_sent_judge')));
  assert.equal(b.n('[data-answer-result]'), 1);
  assert.ok(b.text('[data-note-result]').includes('test_right --json'));
});

test('146: the verdict on its way, not used, reported again, and used by an agent that died', async () => {
  const b = await boot(moment('judge-queued'));
  assert.ok(b.text('[data-group="sent"]').includes(say('note.queued_judge')) && b.text('[data-group="sent"]').includes(say('judge.test_wrong')));
  await b.cycle(moment('judge-changed'));
  const fate = () => b.text('[data-fate]');
  assert.ok(fate().includes(say('note.fate_none_judge')) && fate().includes(say('note.fate_read_again')) && !fate().includes('guardado'));
  assert.ok(b.$('[data-act="note-reuse"]'));
  await b.cycle(moment('judge-reported-again'));
  assert.ok(fate().includes(say('fate.wrong_test_judge', { try: 'GREEN, tentativa 3' })) && fate().includes(say('judge.test_right')));
  assert.ok(!fate().includes('sem recado') && !b.$('[data-act="note-reuse"]'), 'no note: nothing to write from');
  for (const [choice, key] of /** @type {const} */ ([
    ['test_wrong', 'note.used_wrong'],
    ['test_right', 'note.used_right'],
  ])) {
    const d = moment('judge-again');
    d.status.entries[0].message = { ...at('judge-queued', 'status').entries[0].message, choice, state: 'done', result: 'failed', phase: 'red', attempt: 3 };
    d.pending.entries[0].accepts = [{ choice: 'retry', note: 'optional', to: 'agent' }];
    await b.cycle(d);
    assert.ok(fate().includes(say('note.used')) && fate().includes(say(key)));
    assert.equal(b.text(open('judge-again')), say('note.open'));
  }
  const w = moment('judge-queued');
  Object.assign(w.status.entries[0], { state: 'running', message: { ...w.status.entries[0].message, state: 'working', phase: 'red', attempt: 3 } });
  await b.cycle(w);
  assert.ok(b.text('[data-sent]').includes(say('note.working_wrong', { try: 'RED, tentativa 3' })));
});

test('147: a change needs a text; sent, the answer shows the PR and the commit, and the PR is not to be merged', async () => {
  const real = at('change-queued', 'answer');
  const b = await boot(moment('merge'), {
    onAnswer: () => {
      Object.assign(b.fake, moment('change-queued'));
      return { kind: 'ok', ms: 1, doc: clone(real) };
    },
  });
  assert.ok(b.text(card('merge')).includes(say('plain.merge_ask')));
  assert.equal(b.n(card('merge') + ' [data-answer]'), 0);
  await b.click(open('merge'));
  assert.ok(b.$('#notesend').disabled && b.text('[data-warn]').includes(say('note.warn_change')));
  await b.type('SECRET');
  await b.click('#notesend');
  assert.deepEqual(b.answers(), [{ queue: Q, id: MERGE, choice: 'change', note: 'SECRET' }]);
  assert.equal(b.n(card('merge')), 0);
  assert.ok(b.text(SENT + ' [data-state]').includes(say('note.no_merge')));
  assert.equal(b.text(SENT + ' [data-answered]'), real.text);
  assert.ok(/PR #13 at [0-9a-f]{40}/.test(b.text(SENT)) && !real.text.includes('SECRET'));
  assert.ok(!b.others().includes('SECRET') && ![...b.stored.values()].join().includes('SECRET'));
});

test('147: while it is queued the entry leaves the groups and every count, and can be replaced', async () => {
  const d = moment('change-queued');
  const b = await boot(d);
  assert.equal(b.$('[data-count]').dataset.count, '0');
  assert.equal(b.n('.navitem .count'), 0);
  assert.equal(b.n('[data-sent]'), 1);
  assert.ok(b.text(SENT).includes(say('note.asked_wait')) && b.text(SENT).includes('[masked]'));
  assert.equal(meSet(d.pending, d.status).size, 0);
  assert.equal(boardEntry(d.pending, d.status.entries[0]).state, 'running');
  const m = moment('merge');
  assert.equal(meSet(m.pending, m.status).size, 1);
  assert.equal(boardEntry(m.pending, m.status.entries[0]).state, 'waits_for_person');
  await b.click(SENT + ' [data-act="note-reuse"]');
  assert.equal(b.$('#notetext').value, 'Keep token=[masked] in the README.');
  assert.ok(!b.$('#notemask').hidden && b.n(SENT + ' #notetext') === 1 && b.n(card('merge')) === 0);
  await b.cycle();
  assert.equal(b.n('#notetext'), 1, 'the box outlives a read');
  // A session took it meanwhile: the entry is gone, and the text stays.
  await b.type('outro');
  await b.cycle(moment('change-working'));
  assert.ok(b.text('[data-note-lost]').includes('outro'));
  await b.app.go('gargalos');
  await b.cycle(d);
  assert.equal(b.text('[data-tile="pending"] .v'), '0');
});

test('147: a queued change with no run alive hides nothing: the entry still waits for the person', async () => {
  const d = moment('change-queued');
  Object.assign(d.status.entries[0], { state: 'waits_for_person', reason: 'merge_wait' });
  d.status.projects[0].items[0].step = null;
  const b = await boot(d);
  assert.ok(b.$('[data-group="you"] ' + card('merge')) && b.n('[data-sent]') === 0);
  assert.equal(b.$('[data-count]').dataset.count + b.text('.navitem .count') + meSet(d.pending, d.status).size, '111');
  assert.ok(b.text('[data-fate="queued"]').includes(say('note.queued_change')) && b.$(open('merge')));
});

test('147: "Está demorando" only past a minute, queued, at merge_wait', async () => {
  const clock = { t: 0 };
  const d = moment('change-queued');
  const sent = Date.parse(d.status.entries[0].message.at);
  clock.t = sent + 59_000;
  const b = await boot(d, { clock });
  assert.equal(b.n('[data-late]'), 0);
  clock.t = sent + 61_000;
  await b.cycle();
  assert.equal(b.n('[data-late]'), 1);
  const other = clone(d);
  other.status.projects[0].items[0].step = 'pr';
  await b.cycle(other);
  assert.equal(b.n('[data-late]'), 0);
  assert.ok(b.text(SENT).includes(say('note.asked_later')));
  await b.cycle(moment('change-working'));
  assert.equal(b.n('[data-late]'), 0);
  assert.ok(b.text('[data-sent]').includes(say('note.working_change', { try: 'tentativa 1' })) && b.text('[data-sent]').includes(say('note.no_merge')));
});

test('147: done with ok is not ready: the PR is not to be merged until the entry is back; a run by hand says where to look', async () => {
  const b = await boot(moment('change-checking'));
  assert.ok(b.text('[data-sent]').includes(say('note.checking_wait')));
  const hand = moment('change-checking');
  hand.status.projects[0].items[0].step = null;
  await b.cycle(hand);
  assert.ok(b.text('[data-sent]').includes(say('note.checking_hand')));
  await b.cycle(moment('change-made'));
  assert.equal(b.n('[data-sent]'), 0);
  assert.ok(b.text('[data-fate]').includes(say('note.change_ok', { try: 'tentativa 1' })) && !b.$(card('merge') + ' [data-act="note-reuse"]'));
  assert.equal(b.$('[data-count]').dataset.count, '1');
  await b.cycle(moment('change-nothing'));
  assert.ok(b.text('[data-fate]').includes(say('note.change_nothing', { try: 'tentativa 2' })) && b.$(card('merge') + ' [data-act="note-reuse"]'));
  assert.ok(b.text(card('merge')).includes('changed nothing'));
});

test('147: a retry with a note that became a change: only the report says so, read for that alone', async () => {
  const d = moment('change-checking', true);
  d.status.entries[0].message.choice = 'retry';
  const b = await boot(d);
  assert.equal(b.reports(), 1);
  assert.ok(b.text('[data-sent]').includes(say('note.checking_wait')));
  await b.cycle();
  assert.equal(b.reports(), 1, 'known: not read again');
  const ci = clone(d);
  ci.report.items[0].attempts.find((/** @type {any} */ a) => a.phase === 'fix').reason = 'ci';
  const c = await boot(ci);
  assert.equal(c.n('[data-sent]'), 0);
  // Nothing to ask the report: not read. No report: the screen still works.
  assert.equal((await boot(moment('change-made', true))).reports(), 0);
  const none = await boot({ ...d, report: null });
  assert.equal(none.n('[data-sent]') + none.n('[data-kind="failed"]'), 0);
});

test('147: a change that stopped, by its Next or by the report, asks again from the last request', async () => {
  const by = moment('change-stopped');
  const b = await boot(by);
  assert.equal(b.text('[data-what]'), say('plain.change_stopped'));
  assert.equal(b.reports(), 0, 'the Next already says so');
  assert.equal(b.text(open('change-stopped')), say('note.open_again'));
  assert.equal(b.n('[data-act="note-reuse"]') + b.n(RETRY), 2);
  await b.click(open('change-stopped'));
  assert.ok(
    b.$('#notetext').value.startsWith('Keep') &&
      b.text('[data-note]').includes(say('note.what_again')) &&
      b.text('[data-warn]').includes(say('note.warn_again')),
  );
  assert.ok(b.text('[data-note-command]').includes(' retry --note'));
  // A protected path has another Next: the report says it.
  const path = moment('change-stopped', true);
  path.pending.entries[0].refusal[2] = 'Next: something else';
  assert.equal((await boot(path)).text('[data-what]'), say('plain.change_stopped'));
});

test('147: the PR can no longer take the change: the refusal alone, before merged; only a closed PR offers a retry', async () => {
  for (const [name, what] of /** @type {const} */ ([
    ['change-closed', 'plain.change_closed'],
    ['change-left', 'plain.change_left'],
    ['change-moved', 'plain.change_moved'],
  ])) {
    const d = moment(name);
    const b = await boot(d);
    const c = card(name);
    const check = (/** @type {string} */ title, /** @type {number} */ retries) => {
      assert.equal(b.text(c + ' [data-what]'), say(title), name);
      assert.ok(b.$('[data-group="you"] ' + c));
      assert.ok(b.text(c + ' [data-lost]').includes('Next:'));
      assert.equal(b.n(c + ' [data-act^="note-"]') + b.n(c + ' [data-command]') + b.n(c + ' [data-act="copy"]') + b.n(c + ' ' + HOLD), 0);
      assert.equal(b.n(c + ' ' + RETRY), retries, name);
      assert.ok(b.$(c + ' [data-said]'));
    };
    check(what, name === 'change-closed' ? 1 : 0);
    // Shipcraft recorded the merge on this machine (with_merges, orq's pending.rs): still not "delivered".
    const e = d.pending.entries[0];
    Object.assign(e, { merged: { lock: '.shipcraft/locks/x.json', pr: 13 }, action: 'close', answers: [], accepts: [] });
    e.next = 'PR #13 is already merged';
    await b.cycle(d);
    check(name === 'change-closed' ? 'plain.change_left' : what, 0);
  }
});

test('147: merged, with a good change and no such refusal: the delivery warns that the change may be out', async () => {
  const d = moment('change-left');
  Object.assign(d.pending.entries[0], { merged: { lock: '.shipcraft/locks/x.json', pr: 13 }, action: 'close', answers: [], accepts: [], refusal: null });
  const b = await boot(d);
  assert.ok(b.$('[data-group="delivered"] ' + card('change-left')) && b.text('[data-left-out]').includes(say('note.left_out')));
});

test('147: merged before anyone read the request: said once, until dismissed, also after a restart', async () => {
  const stored = new Map();
  const b = await boot(moment('change-missed'), { stored });
  assert.ok(b.text('[data-missed]').includes(say('note.missed')));
  await b.click('[data-act="note-seen"]');
  assert.equal(b.n('[data-missed]'), 0);
  assert.ok(!stored.get('missed_changes').includes('token'));
  assert.equal((await boot(moment('change-missed'), { stored })).n('[data-missed]'), 0);
  stored.set('missed_changes', '{broken');
  assert.equal((await boot(moment('change-missed'), { stored })).n('[data-missed]'), 1);
});

test('147: answer_note_missing keeps the text, by its code; an interrupted change says not to merge', async () => {
  for (const i of [PT, EN]) {
    const b = await boot(moment('merge'), { lang: i.locale, onAnswer: () => refused('answer_note_missing') });
    await b.click(open('merge'));
    await b.type('SECRET');
    await b.click('#notesend');
    const r = b.text('[data-note-result="not_sent"]');
    for (const s of [i.t('note.not_sent_change'), i.t('refusal_code.answer_note_missing'), 'NEXT']) assert.ok(r.includes(s), r);
    assert.equal(b.$('#notetext').value, 'SECRET');
  }
  const d = moment('change-working');
  Object.assign(d.status.entries[0], { state: 'can_start', message: { ...d.status.entries[0].message, state: 'done', result: 'interrupted' } });
  const cut = await boot(d);
  assert.ok(cut.text('[data-cut]').includes(say('note.cut_change', { try: 'tentativa 1' })) && cut.text('[data-cut]').includes(say('note.cut_kept_change')));
});

test('150: at the cap and after a fix that stopped, a note is suggested and a plain retry warns; an older orq says neither', async () => {
  const b = await boot(moment('cap'));
  assert.equal(b.text('[data-what]'), say('plain.cap'));
  assert.equal(b.text('[data-todo]'), say('inbox.todo') + ' ' + say('plain.stuck_refusal'));
  await b.click(RETRY);
  assert.ok(b.text('[data-confirm]').includes(say('note.warn_plain')));
  await b.click('[data-act="answer-cancel"]');
  await b.click(open('cap'));
  assert.ok(b.text('[data-note]').includes(say('note.what_stuck')) && b.text('[data-note]').includes(say('note.warn_green')));
  assert.ok(!b.text('[data-note]').includes(say('note.warn_pr')));
  const same = moment('cap');
  same.pending.entries[0].refusal[0] = 'shipmaster refused: fix attempt 2 of item 901 already ended refused at abc';
  assert.equal((await boot(same)).text('[data-what]'), say('plain.stuck'));
  const old = moment('cap');
  delete old.status.entries[0].message;
  const o = await boot(old);
  assert.equal(o.text('[data-what]'), say('plain.pr_stage'));
  await o.click(open('cap'));
  assert.ok(o.text('[data-note]').includes(say('note.warn_pr')) && !o.text('[data-note]').includes(say('note.what_stuck')));
});

test('inside an agent session nothing is sent: no verdict, no change', async () => {
  for (const name of ['judge', 'merge']) {
    const b = await boot(moment(name), { info: { in_agent_session: true } });
    assert.ok(b.$(open(name)).disabled);
  }
  assert.equal((await boot(moment('change-queued'), { info: { in_agent_session: true } })).n('[data-act="note-reuse"]'), 0);
});

// orq item 151: a change that may not be on the PR, on the real program's documents (fixtures/shipmaster-151).
const at151 = (/** @type {string} */ name, /** @type {string} */ doc) => fx('shipmaster-151/' + name + '/' + doc + '.json');
const moment151 = (/** @type {string} */ name) => ({ status: at151(name, 'status'), pending: at151(name, 'pending'), report: null });
const STOPPED = ['stopped-read-int', 'stopped-read-term', 'stopped-push-int', 'stopped-kill', 'stopped-failed-read', 'stopped-kill-merged'];
const card151 = (/** @type {string} */ name) => '[data-key="entry-' + at151(name, 'pending').entries[0].id + '"]';
/** The stopped change, refused by a refusal that names it and is not an interruption (built: orq's tests reach none). */
function secondPr() {
  const d = moment151('stopped-kill');
  const e = d.pending.entries[0];
  const change = /after the change ([0-9a-f]{40})/.exec(e.next)?.[1];
  e.refusal = [
    'shipmaster refused: shipcraft pr opened PR #14 for the change, not PR #13',
    'Why: the change ' + change + ' is on PR #14',
    'Next: close PR #14 and run shipmaster run again',
  ];
  return d;
}

test('151: the documents read', () => {
  for (const name of [...STOPPED, 'lost-merged-unnumbered', 'wait-held', 'unread-queued', 'unread-dead', 'gone-deleted', 'gone-moved', 'gone-file'])
    for (const doc of /** @type {const} */ (['status', 'pending'])) assert.equal(docProblem(doc, at151(name, doc)), null, name);
});

test('151: a change not yet on the PR says not to merge; Retry is the main button, the note box is not', async () => {
  for (const name of STOPPED) {
    const b = await boot(moment151(name));
    const c = card151(name);
    const refused = name === 'stopped-failed-read';
    assert.equal(b.text(c + ' [data-what]'), say('plain.change_unread'), name);
    assert.equal(
      b.text(c + ' [data-todo]'),
      say('inbox.todo') + ' ' + say('plain.change_unread_do') + ' ' + say(refused ? 'plain.change_unread_refusal' : 'plain.change_unread_retry'),
      name,
    );
    assert.equal(b.$(c + ' ' + RETRY).classList.contains('primary'), !refused, name);
    assert.ok(!b.$(c + ' [data-act="note-open"]').classList.contains('primary'), name);
    assert.ok(b.text(c + ' [data-next]').includes('do not merge PR #13 yet'), name);
    assert.equal(b.n(c + ' [data-lost]'), refused ? 1 : 0, name);
    assert.ok(!b.text(c).includes(say('plain.merge_do')));
  }
  // The refusal names the change and is not the run's interruption: its Next is the step.
  const two = await boot(secondPr());
  const c = card151('stopped-kill');
  assert.ok(two.text(c + ' [data-todo]').endsWith(say('plain.change_unread_refusal')));
  assert.ok(two.text(c + ' [data-lost]').includes('Next: close PR #14'));
  assert.equal(two.n(c + ' [data-refusal]'), 0, 'the refusal once');
  assert.ok(!two.$(c + ' ' + RETRY).classList.contains('primary'));
  // Without "do not merge" in next, the PR stage of before.
  const old = moment151('stopped-kill');
  old.pending.entries[0].next = 'the PR stage stopped; run the command';
  const o = await boot(old);
  assert.equal(o.text(c + ' [data-what]'), say('plain.pr_stage'));
  assert.ok(!o.$(c + ' ' + RETRY).classList.contains('primary') && o.$(c + ' [data-act="note-open"]').classList.contains('primary'));
});

test('151: the request that may not be on the PR is not offered to write again', async () => {
  const d = moment151('stopped-read-int');
  d.status.entries[0].message.choice = 'change';
  const b = await boot(d);
  assert.ok(b.$('[data-fate]') && !b.$('[data-act="note-reuse"]'));
  const plain = await boot(moment151('stopped-read-int'));
  assert.ok(plain.$('[data-act="note-reuse"]'), 'a retry note still is');
});

test('151: a PR that cannot take the change shows its next too; no retry, no command', async () => {
  const b = await boot(moment151('lost-merged-unnumbered'));
  const c = card151('lost-merged-unnumbered');
  assert.equal(b.text(c + ' [data-what]'), say('plain.change_left'));
  assert.ok(b.text(c + ' [data-lost]').includes('does not hold the change') && b.text(c + ' [data-next]').includes('when the refusal below names the change'));
  assert.equal(b.n(c + ' [data-answer]') + b.n(c + ' [data-command]') + b.n(c + ' [data-act^="note-"]'), 0);
});

test('151: a merge wait that takes no change has no box, and says why; an older orq says nothing', async () => {
  for (const name of ['gone-deleted', 'gone-moved', 'gone-file']) {
    const b = await boot(moment151(name));
    const c = card151(name);
    assert.equal(b.n(c + ' [data-act^="note-"]'), 0, name);
    assert.ok(b.text(c + ' [data-todo]').endsWith(say('plain.merge_no_ask')), name);
  }
  const old = moment151('gone-deleted');
  delete old.status.entries[0].message;
  const o = await boot(old);
  assert.ok(!o.text('[data-todo]').includes(say('plain.merge_no_ask')));
  const asks = await boot(moment151('wait-held'));
  assert.ok(asks.text('[data-todo]').endsWith(say('plain.merge_ask')) && asks.$('[data-act="note-open"]'));
});

test('151: a change no run read says not to merge and to ask again with a note', async () => {
  const b = await boot(moment151('unread-dead'));
  const fate = b.text('[data-fate="not_delivered"]');
  assert.ok(fate.includes(say('note.fate_none_change') + ' ' + say('note.fate_ask_again_change')), fate);
  assert.ok(b.$('[data-act="note-reuse"]'));
  for (const i of [PT, EN]) assert.ok(i.t('note.fate_ask_again_change').length > 20);
});
