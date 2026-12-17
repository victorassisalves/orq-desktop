// @ts-check
// "Tentar de novo com recado" (orq item 145), in the real app.js over happy-dom. The pending is
// orq's real golden of the item (fixtures/shipmaster-145); the refusals follow its frozen texts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
import { PT, EN, fx, clone } from './helpers.js';
import { docProblem } from '../src/js/contract.js';
import { NOTE_BYTES, noteBytes, noteReady, noteText, takesNote } from '../src/js/notes.js';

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

const GOLDEN = fx('shipmaster-145/shipmaster-pending.json');
const OLD = fx('shipmaster-138/shipmaster-pending.json');
const STATUS = fx('shipmaster-145/shipmaster-status.json');
const Q = '/fixture/queues/q.toml';
const E = GOLDEN.entries.find((/** @type {any} */ e) => e.action === 'rerun');
const PR = GOLDEN.entries.find((/** @type {any} */ e) => e.action === 'pr_stage');
const AT = '2026-12-16T12:00:00.000Z';
const ok = () => ({ kind: 'ok', ms: 1, doc: { schema: 'shipmaster-answer', version: 1, file: Q, text: 't', answer: { id: E.id, choice: 'retry', at: AT } } });
const refused = (/** @type {string} */ code, /** @type {any} */ args = {}) => ({
  kind: 'refused',
  text: 'shipmaster refused: WHAT\nWhy: WHY\nNext: NEXT',
  refusal: { what: 'WHAT', why: 'WHY', next: 'NEXT', code, by: 'shipmaster', args: { id: E.id, ...args } },
});

/** @param {(n: number, args: any) => any} onAnswer */
async function boot(onAnswer = ok, { pending = GOLDEN, lang = 'pt-BR', info = {} } = {}) {
  page();
  const calls = /** @type {[string, any][]} */ ([]);
  const stored = /** @type {string[]} */ ([]);
  const without = clone(pending);
  without.entries = without.entries.filter((/** @type {any} */ e) => e.id !== E.id);
  const fake = { pending: clone(pending), status: clone(STATUS), fails: false, answers: 0, without };
  const app = createApp({
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === 'app_info') return { queue: null, orq: '/x/shipmaster', bin: 'shipmaster', front: 'x', platform: 'macos', ...info };
      if (cmd === 'orq_answer') {
        const out = await onAnswer(++fake.answers, args);
        if (out.kind === 'ok') fake.pending = clone(fake.without);
        return out;
      }
      if (cmd !== 'orq_read') return null;
      if (fake.fails) return { kind: 'timeout', after_ms: 1 };
      const doc = clone(args.sub === 'status' ? fake.status : fake.pending);
      return { kind: 'ok', ms: 1, doc };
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
  const b = {
    app,
    fake,
    $,
    stored,
    $$: (/** @type {string} */ s) => [...win.document.querySelectorAll(s)],
    answers: () => calls.filter(([c]) => c === 'orq_answer').map(([, a]) => a),
    logs: () =>
      calls
        .filter(([c]) => c === 'log_front')
        .map(([, a]) => a.message)
        .join('\n'),
    view: () => $('#view').textContent.replace(/\s+/g, ' '),
    click: async (/** @type {string} */ s) => {
      assert.ok($(s), 'no ' + s);
      $(s).click();
      await settle();
    },
    type: async (/** @type {string} */ text) => {
      $('#notetext').value = text;
      $('#notetext').dispatchEvent(new win.Event('input', { bubbles: true }));
      await settle(3);
    },
    open: (id = E.id) => b.click('[data-key="note-open-' + id + '"]'),
    cycle: async () => {
      await app.cycle();
      await settle();
    },
  };
  await app.start();
  await app.go('inbox');
  await settle();
  return b;
}

test('the goldens of item 145 differ from 138’s only by accepts, and read', () => {
  assert.equal(docProblem('pending', GOLDEN), null);
  const without = clone(GOLDEN);
  for (const e of without.entries) {
    assert.ok(Array.isArray(e.accepts));
    delete e.accepts;
  }
  assert.deepEqual(without, OLD);
});

test('only accepts opens the box: absent, empty and unknown elements do not; action and reason never do', async () => {
  const yes = { choice: 'retry', note: 'optional', to: 'agent' };
  for (const [accepts, want] of /** @type {[any, boolean][]} */ ([
    [undefined, false],
    [null, false],
    [[], false],
    [[null, 7, 'retry', [], { ...yes, to: 'pm' }, { ...yes, note: 'never' }, { ...yes, choice: 'ask' }], false],
    [[yes], true],
    [['x', { ...yes, note: 'required', more: 1 }], true],
  ])) {
    const p = clone(GOLDEN);
    for (const e of p.entries) e.accepts = accepts;
    assert.equal(docProblem('pending', p), null);
    for (const e of p.entries) assert.equal(takesNote(e), want, e.action);
  }
  assert.equal(takesNote({ accepts: [yes], merged: { pr: 1 } }), false, 'merged work is never retried');
  const b = await boot();
  assert.deepEqual(
    b.$$('[data-act="note-open"]').map((x) => x.dataset.v),
    GOLDEN.entries.filter(takesNote).map((/** @type {any} */ e) => e.id),
  );
  assert.ok(!b.view().includes(PT.t('inbox.copy_ask')), 'copying is inside the box');
  // 0.49.0 and 0.50.0: the screen of today.
  const old = await boot(ok, { pending: OLD });
  assert.equal(old.$$('[data-act="note-open"]').length, 0);
  assert.ok(old.view().includes(PT.t('inbox.copy_ask')));
  assert.ok(old.$('[data-act="answer"][data-v="retry"]'));
});

test('the limit is in bytes, after the trim; a text of control characters is empty', async () => {
  assert.equal(noteBytes(' é\n'), 2);
  assert.ok(noteReady('é'.repeat(NOTE_BYTES / 2) + '\n') && !noteReady('é'.repeat(NOTE_BYTES / 2) + 'a'));
  for (const t of ['', ' \n\t', '\u0007', ' ']) assert.equal(noteReady(t), false);
  assert.equal(noteText('a\ud800'), 'a�', 'a broken pair would not cross to the backend');
  const b = await boot();
  await b.open();
  const off = () => b.$('#notesend').disabled;
  assert.ok(off() && win.document.activeElement.id === 'notetext');
  await b.type('oi');
  assert.ok(!off() && b.$('#notesize').textContent === '', 'no count far from the limit');
  await b.type('é'.repeat(4000));
  assert.equal(b.$('#notesize').textContent, '8.000 de 8.192 bytes');
  await b.type('é'.repeat(4097));
  assert.ok(off());
  assert.match(b.$('#notesize').textContent, /Corte 2 bytes/);
});

test('the box warns before the send, in both languages: final, not in Now, the PR stage; the command has no text', async () => {
  for (const i of [PT, EN]) {
    const p = clone(GOLDEN);
    for (const e of p.entries) e.list = e.id === PR.id ? 'next' : 'now';
    const b = await boot(ok, { pending: p, lang: i.locale });
    await b.open();
    await b.type('SECRET');
    assert.ok(b.view().includes(i.t('note.what')) && b.view().includes(i.t('note.final')));
    assert.equal(b.$$('[data-warn]').length, 0);
    assert.equal(b.$('[data-note-command]').textContent, "shipmaster answer '" + GOLDEN.file + "' " + E.id + ' retry --note --json');
    await b.open(PR.id);
    assert.equal(b.$$('[data-warn]').length, 2);
    assert.ok(b.view().includes(i.t('note.warn_not_now')) && b.view().includes(i.t('note.warn_pr')) && b.view().includes(i.t('note.what_pr')));
    assert.equal(b.$$('#notetext').length, 1);
    assert.ok(b.$('[data-draft]'), 'the first one is kept as a draft');
    await b.open();
    assert.equal(b.$('#notetext').value, 'SECRET');
    assert.equal(b.$('[data-draft]'), null);
  }
});

test('sent: trimmed, once, apart from the log and the storage; then "Respondidas", sent and never delivered', async () => {
  /** @type {(v: any) => void} */
  let release = () => {};
  const b = await boot(() => new Promise((r) => (release = r)));
  await b.open();
  await b.type('  SECRET\nline  ');
  b.$('#notesend').click();
  b.$('#notesend').click();
  await settle();
  assert.deepEqual(b.answers(), [{ queue: Q, id: E.id, choice: 'retry', note: 'SECRET\nline' }]);
  assert.ok(b.$('#notesend').disabled && b.$('#notetext').hasAttribute('readonly'));
  assert.equal(b.$('#notesend').getAttribute('aria-busy'), 'true');
  assert.equal(b.$$('[data-act="answer"]').length, 0, 'no other answer meanwhile');
  b.fake.status.entries.find((/** @type {any} */ e) => e.item === E.item && e.project === E.project).state = 'can_start';
  release(ok());
  await settle();
  assert.equal(b.$('#notetext'), null);
  const card = b.$('[data-sent="' + E.id + '"]');
  assert.ok(card && win.document.activeElement === card);
  assert.match(card.textContent, /Recado enviado\.\s+O item espera a fila/);
  assert.match(card.textContent, /SECRET\nline/);
  assert.doesNotMatch(b.view(), /entregue:|foi entregue/);
  assert.match(b.view(), /Respondidas \(1\)/);
  assert.ok(!b.logs().includes('SECRET') && !b.stored.join().includes('SECRET'));
});

test('a pending that was not read again never shows the entry as unanswered', async () => {
  const b = await boot(() => {
    b.fake.fails = true;
    return ok();
  });
  await b.open();
  await b.type('x');
  await b.click('#notesend');
  assert.ok(b.$('[data-sent]'));
  assert.equal(b.$('.card[data-id="' + E.id + '"]'), null);
  assert.match(b.$('[data-state]').textContent, /^Recado enviado\.\s*$/, 'the old status says nothing of it');
});

test('each refusal keeps the text, says it was not sent, and follows the code, with why and next', async () => {
  for (const i of [PT, EN])
    for (const [code, args, key] of /** @type {[string, any, string][]} */ ([
      ['answer_checkout_dirty', { path: '/fixture/p.orq/item-1' }, 'refusal_code.answer_checkout_dirty'],
      ['answer_note_invalid', {}, 'refusal_code.answer_note_invalid'],
      ['answer_note_not_taken', { choice: 'retry' }, 'refusal_code.answer_note_not_taken'],
      ['answer_id_unknown', {}, 'refusal_code.answer_id_unknown'],
      ['from_the_future', {}, ''],
    ])) {
      const b = await boot(() => refused(code, args), { lang: i.locale });
      await b.open();
      await b.type('SECRET');
      await b.click('#notesend');
      const r = b.$('[data-note-result="not_sent"]');
      assert.ok(r && win.document.activeElement === r, code);
      const text = r.textContent;
      for (const s of [i.t('note.not_sent'), i.t('note.still_here'), 'WHY', 'NEXT']) assert.ok(text.includes(s), code + ': ' + s);
      if (key) {
        const shown = { id: E.id, ...args, choice: i.label('choice', 'retry') };
        assert.ok(text.includes(i.t(key, shown)), code + ': ' + text);
      }
      assert.equal(b.$('#notetext').value, 'SECRET');
      assert.equal(b.$('#notesend').disabled, false, 'it can be sent again after the read');
      assert.equal(b.$('[data-sent]'), null);
      assert.ok(!b.logs().includes('SECRET'));
    }
});

test("the app's own refusal (accepts changed) says why, in both languages", async () => {
  for (const i of [PT, EN]) {
    const out = refused('answer_not_offered', { choice: 'retry', reason: 'no_note' });
    out.refusal.by = 'orq-desktop';
    const b = await boot(() => out, { lang: i.locale });
    await b.open();
    await b.type('x');
    await b.click('#notesend');
    assert.ok(b.view().includes(i.t('answer_reason.no_note')) && b.view().includes(i.t('note.not_sent')));
  }
});

test('an uncertain result never says "not sent": the text stays, the send waits for a good pending', async () => {
  const b = await boot(() => {
    b.fake.fails = true;
    return { kind: 'uncertain', reason: 'timeout', detail: 'DETAIL SECRET' };
  });
  await b.open();
  await b.type('SECRET');
  await b.click('#notesend');
  assert.ok(b.$('[data-note-result="uncertain"]'));
  assert.ok(b.view().includes(PT.t('note.uncertain_do')) && !b.view().includes(PT.t('note.not_sent')));
  assert.equal(b.$('#notetext').value, 'SECRET');
  assert.ok(b.$('#notesend').disabled);
  await b.type('SECRET 2');
  assert.ok(b.$('#notesend').disabled, 'typing does not unlock it');
  assert.ok(!b.logs().includes('SECRET'), b.logs());
  // Read again: the entry left, so the note was probably written; the text is still there.
  b.fake.fails = false;
  b.fake.pending = clone(b.fake.without);
  await b.cycle();
  const lost = b.$('[data-note-lost]');
  assert.ok(lost.textContent.includes('SECRET 2') && lost.textContent.includes(PT.t('note.uncertain')));
  // Still listed instead: it can be sent again.
  b.fake.pending = clone(GOLDEN);
  await b.cycle();
  assert.equal(b.$('#notetext').value, 'SECRET 2');
  assert.equal(b.$('#notesend').disabled, false);
});

async function sentOnce() {
  const b = await boot();
  await b.open();
  await b.type('SECRET');
  await b.click('#notesend');
  assert.ok(b.$('[data-sent]'));
  return b;
}

test('back with the same id: the note is kept, no session; a hold or a plain retry drops it', async () => {
  for (const choice of ['hold', 'retry']) {
    const b = await sentOnce();
    b.fake.pending = clone(GOLDEN);
    await b.cycle();
    assert.equal(b.$('[data-sent]'), null);
    const after = b.$('[data-note-after="kept"]');
    assert.ok(after.textContent.includes(PT.t('note.kept')) && after.textContent.includes('SECRET'));
    await b.click('[data-act="answer"][data-id="' + E.id + '"][data-v="' + choice + '"]');
    await b.click('[data-act="answer-confirm"]');
    assert.equal(b.answers().at(-1).note, undefined, 'no note with a plain answer');
    assert.equal(b.$('[data-sent]'), null, 'a plain answer is not a note sent');
    b.fake.pending = clone(GOLDEN);
    await b.cycle();
    assert.equal(b.$('[data-note-after]'), null);
  }
});

test('back with the same id and a later answer from elsewhere: nothing is said of the old note', async () => {
  const b = await sentOnce();
  b.fake.pending = clone(GOLDEN);
  Object.assign(
    b.fake.pending.entries.find((/** @type {any} */ e) => e.id === E.id),
    { held: true, answer: { choice: 'hold', at: '2026-12-16T13:00:00.000Z' } },
  );
  await b.cycle();
  assert.equal(b.$('[data-note-after]'), null);
});

test('back with another id: it stopped again after the note, which can start a new one; gone again, it is forgotten', async () => {
  const b = await sentOnce();
  const again = clone(GOLDEN);
  again.entries.find((/** @type {any} */ e) => e.id === E.id).id = E.id + '-2';
  b.fake.pending = again;
  await b.cycle();
  const after = b.$('[data-note-after="stopped"]');
  assert.ok(after.textContent.includes(PT.t('note.stopped')) && !after.textContent.includes(PT.t('note.kept')));
  await b.click('[data-act="note-reuse"]');
  assert.equal(b.$('#notetext').value, 'SECRET');
  await b.click('[data-act="note-cancel"]');
  b.fake.pending = clone(b.fake.without);
  await b.cycle();
  assert.equal(b.$('[data-sent]'), null);
  assert.equal(b.app.ui.notes.sent.length, 0);
});

test('a done item leaves "Respondidas"', async () => {
  const b = await sentOnce();
  b.fake.status.entries.find((/** @type {any} */ e) => e.item === E.item && e.project === E.project).state = 'done';
  await b.cycle();
  assert.equal(b.$('[data-sent]'), null);
});

test('the draft outlives a redraw, another screen, the language, the entry leaving, a new id, and another queue', async () => {
  const b = await boot();
  await b.open();
  await b.type('my draft');
  b.$('#notetext').setSelectionRange(2, 4);
  b.fake.pending.entries.find((/** @type {any} */ e) => e.id === E.id).why = 'changed';
  await b.cycle();
  const box = () => b.$('#notetext');
  assert.deepEqual([box().value, box().selectionStart, box().selectionEnd, win.document.activeElement === box()], ['my draft', 2, 4, true]);
  await b.app.go('board');
  await b.app.go('inbox');
  assert.equal(box().value, 'my draft');
  b.app.setLocale('en');
  await settle();
  assert.equal(box().value, 'my draft');
  const back = b.fake.pending;
  b.fake.pending = clone(b.fake.without);
  await b.cycle();
  assert.ok(b.$('[data-note-lost]').textContent.includes('my draft'));
  await b.click('[data-act="note-close"]');
  assert.equal(b.$('[data-note-lost]'), null);
  back.entries.find((/** @type {any} */ e) => e.id === E.id).id = E.id + '-2';
  b.fake.pending = back;
  await b.cycle();
  assert.ok(b.$('[data-draft]'));
  await b.open(E.id + '-2');
  assert.equal(box().value, 'my draft');
  await b.app.openQueue('/fixture/other.toml');
  await settle();
  assert.equal(b.$('#notetext'), null);
  assert.equal(b.$('[data-draft]'), null, "another queue's item is another item");
  await b.app.openQueue(Q);
  await settle();
  await b.open(E.id + '-2');
  assert.equal(box().value, 'my draft');
  assert.ok(!b.stored.join().includes('my draft') && !b.logs().includes('my draft'));
});

test('a composition (a dead key) is not broken by a redraw', async () => {
  const b = await boot();
  await b.open();
  const box = b.$('#notetext');
  box.dispatchEvent(new win.Event('compositionstart', { bubbles: true }));
  b.fake.pending.entries.find((/** @type {any} */ e) => e.id === E.id).why = 'changed';
  await b.cycle();
  assert.equal(b.$('#notetext'), box, 'the same field');
  assert.ok(!b.view().includes('changed'));
  box.value = 'á';
  box.dispatchEvent(new win.Event('compositionend', { bubbles: true }));
  await settle();
  assert.ok(b.view().includes('changed'));
  assert.equal(b.$('#notetext').value, 'á');
});

test('the queue changed while a note was on its way: taken, it is remembered there; refused, the draft is', async () => {
  for (const out of [ok(), refused('answer_note_invalid')]) {
    /** @type {(v: any) => void} */
    let release = () => {};
    const b = await boot(() => new Promise((r) => (release = r)));
    await b.open();
    await b.type('SECRET');
    await b.click('#notesend');
    await b.app.openQueue('/fixture/other.toml');
    release(out);
    await settle();
    assert.equal(b.$('[data-sent]'), null);
    assert.ok(!b.logs().includes('SECRET'));
    await b.app.openQueue(Q);
    await settle();
    assert.equal(!!b.$('[data-sent]'), out.kind === 'ok');
    assert.equal(!!b.$('[data-draft]'), out.kind !== 'ok');
  }
});

test('copying instead of sending has the text in the request; inside an agent session the button is off', async () => {
  const b = await boot();
  let copied = '';
  Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: async (/** @type {string} */ t) => (copied = t) }, configurable: true });
  await b.open();
  await b.type('do this');
  await b.click('[data-act="note-ask"]');
  assert.ok(copied.includes(PT.t('ask.request') + '\ndo this\n') && copied.includes(E.why));
  assert.equal(b.answers().length, 0);
  const s = await boot(ok, { info: { in_agent_session: true } });
  assert.ok(s.$('[data-act="note-open"]').disabled);
  assert.ok(s.view().includes(PT.t('inbox.copy_ask')), 'the request can still be copied');
});
