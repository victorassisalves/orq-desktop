// Every screen over the real fixtures, in both languages: data in, markup out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { str, escape } from '../src/js/html.js';
import { COLUMNS, docProblem, SELF_NAMES, isSelf } from '../src/js/contract.js';
import { outcomeCard } from '../src/js/screens/errors.js';
import { SCREENS, STATUS, STATUS_LOJA, PENDING, PENDING_EMPTY, REPORT, PT, EN, ctx, clone, inject, count, fx, fxText } from './helpers.js';

const { board, roadmap, runners, inbox, gargalos, uso, projetos, agentes } = SCREENS;
const R = (/** @type {any} */ m, /** @type {any} */ over = {}) => str(m.render(ctx(over)));

test('every screen draws over every fixture in both languages', () => {
  for (const i of [PT, EN])
    for (const status of [STATUS, STATUS_LOJA])
      for (const pending of [PENDING, PENDING_EMPTY])
        for (const [name, m] of Object.entries(SCREENS)) {
          const h = R(m, { i, status, pending });
          assert.ok(h.length > 100, name);
          assert.ok(
            !h.includes('undefined') && !h.includes('[object Object]') && !h.includes('NaN'),
            name + ': ' + h.match(/.{40}(undefined|\[object Object\]|NaN).{40}/)?.[0],
          );
        }
});

test('unknown keys change no screen', () => {
  for (const [name, m] of Object.entries(SCREENS)) {
    for (const status of [STATUS, STATUS_LOJA]) {
      const plain = R(m, { status });
      const withKeys = R(m, {
        status: inject(clone(status)),
        pending: inject(clone(PENDING)),
        reports: [{ project: 'orq', path: '/p', doc: inject(clone(REPORT)) }],
      });
      assert.equal(withKeys, R(m, { status, reports: [{ project: 'orq', path: '/p', doc: REPORT }] }), name);
      assert.ok(plain.length);
    }
  }
});

test('board: one card per Now entry, in its state column, with counts and the person warning', () => {
  for (const status of [STATUS, STATUS_LOJA]) {
    const h = R(board, { status });
    // The board is the execution: Now only (Victor, 2026-12-12); Next and Later are on the Roadmap.
    for (const e of status.entries) assert.equal(count(h, 'data-entry="' + escape(e.project + '/' + e.item) + '"'), e.list === 'now' ? 1 : 0, e.item);
    for (const col of COLUMNS.filter((c) => c.id !== 'out')) {
      const n = status.entries.filter((/** @type {any} */ e) => e.list === 'now').filter(col.test).length;
      const flat = h.replace(/>\s+</g, '><');
      assert.ok(flat.includes('data-col="' + col.id + '"><header><span>' + PT.t('col.' + col.id) + '</span><span class="n">' + n + '</span>'), col.id);
    }
    assert.ok(!h.includes('data-col="other"'));
    assert.ok(!h.includes('data-col="out"'));
  }
  const loja = R(board, { status: STATUS_LOJA });
  assert.ok(loja.includes('data-attention="person"'));
  assert.ok(loja.includes(PT.t('board.waiting_you', { n: 2 })));
  // The card: the state badge, then its reason once (the panel has the rest). A card that waits
  // for you says it in the track's "parou no…" line when it has a phase, else in the reason line.
  const reasons = (/** @type {string} */ h, /** @type {string} */ r) =>
    [...h.matchAll(/data-reason>\s*([^<]*?)\s*</g)].map((m) => m[1]).filter((t) => t.endsWith(r));
  assert.match(loja, /class="badge crit">Espera você<\/span><\/div>/);
  const pt = reasons(loja, 'sessão recusou');
  assert.ok(pt.length >= 1 && pt.every((t) => t === 'sessão recusou' || /^parou no [A-Z]+: sessão recusou$/.test(t)), JSON.stringify(pt));
  const en = reasons(R(board, { status: STATUS_LOJA, i: EN }), 'session refused');
  assert.ok(en.length >= 1 && en.every((t) => t === 'session refused' || /^stopped at [A-Z]+: session refused$/.test(t)), JSON.stringify(en));
  for (const card of loja.split('<div\n    class="kc ').slice(1)) assert.ok((card.match(/sessão recusou/g) || []).length <= 1, 'the reason once per card');
  assert.ok(!R(board).includes('data-attention="person"'));
});

test('board: the empty queue and an unknown state', () => {
  const empty = clone(STATUS);
  empty.entries = [];
  assert.ok(R(board, { status: empty }).includes('data-empty="board"'));
  const s = clone(STATUS_LOJA);
  s.entries[0].state = 'paused_new';
  s.entries[1].reason = 'reason_new';
  const h = R(board, { status: s });
  assert.ok(h.includes('data-col="other"') && h.includes('paused_new'));
  assert.match(h, /data-reason>\s*(parou no [A-Z]+: )?reason_new\s*</, 'an unknown reason shows as its code');
});

test('text from orq is escaped', () => {
  const s = clone(STATUS_LOJA);
  s.entries[0].text = '<img src=x onerror=alert(1)>';
  // orq's raw line shows in the card's panel.
  const h = R(board, { status: s, detail: s.entries[0].project + '/' + s.entries[0].item });
  assert.ok(h.includes('data-field="text"'));
  assert.ok(!h.includes('<img src=x'));
  assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('roadmap: lanes in file order, and a list it does not know goes to "other"', () => {
  const h = R(roadmap, { status: STATUS_LOJA });
  for (const l of ['now', 'next', 'later']) assert.ok(h.includes('data-lane="' + l + '"'), l);
  assert.ok(!h.includes('data-lane="other"'));
  const s = clone(STATUS_LOJA);
  s.entries[0].list = 'someday';
  assert.ok(R(roadmap, { status: s }).includes('data-lane="other"'));
  assert.match(R(roadmap), /<button class="btn sm" disabled[^>]*>Mover<\/button>/);
});

test('needs you: each entry with id, action, refusal, PR and command; answers only disabled', () => {
  const h = R(inbox);
  assert.ok(h.includes('data-count="' + PENDING.count + '"'));
  for (const e of PENDING.entries) {
    assert.equal(count(h, 'data-id="' + escape(e.id) + '"'), 1, e.id);
    for (const line of e.refusal || []) assert.ok(h.includes(escape(line)), line);
    if (e.command) assert.ok(h.includes('data-command>' + escape(e.command.text) + '</code>'));
  }
  assert.ok(h.includes('Rodar de novo') && h.includes('Estágio do PR'));
  assert.ok(R(inbox, { i: EN }).includes('Run again'));
  const buttons = h.match(/<button[^>]*>(Tentar de novo|Segurar)<\/button>/g) || [];
  assert.equal(buttons.length, 2 * PENDING.entries.filter((e) => e.item != null && e.action !== 'merge').length);
  for (const b of buttons) assert.ok(b.includes(' disabled'), b);
  assert.ok(!h.includes('data-act="answer"'));
  assert.ok(h.includes(PT.t('ui.no_back')));
  const empty = R(inbox, { pending: PENDING_EMPTY });
  assert.ok(empty.includes('data-count="0"') && empty.includes(PT.t('inbox.no_items')) && empty.includes(PT.t('inbox.no_merges')));
});

test('needs you: an unknown action shows as read_status with the code in the tooltip', () => {
  const p = clone(PENDING);
  p.entries[0].action = 'new_action';
  const h = R(inbox, { pending: p });
  assert.ok(h.includes('data-action="read_status"') && h.includes('Ler o shipmaster status') && h.includes('title="ação new_action"'));
});

test('usage: the numbers match the ones computed straight from the real report', () => {
  const closed = REPORT.items.flatMap((i) => i.attempts).filter((a) => a.result != null);
  const known = closed.filter((a) => typeof a.cost_usd === 'number');
  const cost = known.reduce((s, a) => s + a.cost_usd, 0);
  const u = uso.usage([{ project: 'orq', doc: REPORT }]);
  assert.equal(u.atts.length, closed.length);
  assert.equal(u.known.length, known.length);
  assert.ok(Math.abs(u.cost - cost) < 1e-9);
  const h = R(uso);
  assert.ok(h.includes(PT.usd(cost)));
  assert.ok(R(uso, { i: EN }).includes(EN.usd(cost)));
  for (const agent of new Set(closed.map((a) => a.agent))) {
    assert.equal(
      u.tok[agent].output,
      closed.filter((a) => a.agent === agent).reduce((s, a) => s + (a.tokens.output || 0), 0),
      agent,
    );
    assert.ok(h.includes('data-agent="' + agent + '"'));
  }
  for (const ph of new Set(closed.map((a) => a.phase))) assert.ok(h.includes('data-phase="' + ph + '"'), ph);
});

test('usage: without the optional keys it still draws; while reading it says so, never zero', () => {
  const r = clone(REPORT);
  delete r.outside_waits;
  delete r.shipcraft;
  delete r.not_measured;
  assert.ok(!R(uso, { reports: [{ project: 'orq', path: '/p', doc: r }] }).includes('data-outside'));
  assert.ok(R(uso, { reports: [] }).includes(PT.t('uso.none')));
  for (const m of [uso, runners, gargalos, agentes]) {
    const h = R(m, { reports: null });
    assert.ok(h.includes('data-loading'), m === uso ? 'uso' : 'other');
    assert.ok(!/data-tile="[^"]*"[^>]*><div class="v">0</.test(h));
  }
});

test('"latest N" is sorted by the newest attempt across projects', () => {
  const a = clone(REPORT),
    b = clone(REPORT);
  // Project b gets one item started after everything in a.
  b.items = [b.items[0]];
  b.items[0].item = 'b-001';
  for (const at of b.items[0].attempts) at.started = '2099-01-01T00:00:00Z';
  const h = R(uso, {
    reports: [
      { project: 'a', path: '/a', doc: a },
      { project: 'b', path: '/b', doc: b },
    ],
  });
  const first = h.match(/data-item="([^"]+)"/);
  assert.equal(first && first[1], 'b/b-001');
});

test('projects, slots and agents read the real documents', () => {
  const p = R(projetos);
  for (const it of STATUS.projects[0].items) assert.ok(p.includes('data-item="' + escape(STATUS.projects[0].name + '/' + it.id) + '"'), it.id);
  const r = R(runners);
  for (const s of [...STATUS.slots.runners, ...STATUS.slots.sessions]) assert.ok(r.includes('data-slot="'), String(s.index));
  const a = R(agentes);
  const phases = new Set(REPORT.items.flatMap((i) => i.attempts).map((x) => x.phase));
  for (const ph of phases) assert.ok(a.includes('data-last-phase="' + ph + '"'), ph);
});

test('two projects: each screen shows only the chosen one, and counts follow the filter', () => {
  const s = clone(STATUS_LOJA);
  const other = clone(s.entries[0]);
  other.project = 'other';
  other.item = 'other-1';
  s.entries.push(other);
  s.projects.push({ ...clone(s.projects[0]), name: 'other', path: '/other', items: [{ id: 'other-1' }] });
  for (const m of [board, roadmap]) {
    assert.ok(!R(m, { status: s, scope: 'loja' }).includes('other-1'));
    assert.ok(R(m, { status: s, scope: 'other' }).includes('other-1'));
  }
  const p = clone(PENDING);
  assert.ok(R(inbox, { pending: p, scope: 'other' }).includes('data-count="0"'));
  const reports = [
    { project: 'loja', path: '/l', doc: REPORT },
    { project: 'other', path: '/o', doc: { ...clone(REPORT), items: [] } },
  ];
  assert.ok(R(uso, { reports, scope: 'other' }).includes(PT.t('uso.no_items')));
});

test('an orq refusal shows its three lines apart; other outcomes show their own details', () => {
  const stderr = fxText('refusal-status.stderr.txt');
  const [what, why, next] = stderr
    .trim()
    .split('\n')
    .map((l) => l.replace(/^(orq refused|Why|Next): /, ''));
  const h = str(outcomeCard(PT, 'orq status /nonexistent/q.toml --json', { kind: 'refused', refusal: { what, why, next }, text: stderr }));
  assert.ok(h.includes('data-kind="refused"') && h.includes('O shipmaster recusou'));
  assert.ok(h.includes('data-what>' + escape(what) + '<') && h.includes('data-why>' + escape(why) + '<') && h.includes('data-next>' + escape(next) + '<'));
  assert.ok(str(outcomeCard(PT, 'x', { kind: 'failed', exit: 101, stderr: 'panic' })).includes('panic'));
  assert.ok(str(outcomeCard(PT, 'x', { kind: 'failed', exit: null, stderr: '' })).includes(PT.t('outcome.by_signal')));
  assert.ok(str(outcomeCard(EN, 'x', { kind: 'timeout', after_ms: 20000 })).includes('20s'));
  assert.ok(str(outcomeCard(PT, 'x', { kind: 'too_large', limit_bytes: 32 * 1048576 })).includes('32 MB'));
  assert.ok(str(outcomeCard(PT, 'x', { kind: 'new_kind' })).includes('new_kind'));
});

test('an answered entry (orq-status gives the choice by name) shows its label in the card panel', () => {
  const s = clone(STATUS);
  s.entries[0].answer = 'retry';
  assert.equal(docProblem('status', s), null, 'a real status with an answer is in the contract');
  const h = str(SCREENS.board.render(ctx({ status: s, detail: s.entries[0].project + '/' + s.entries[0].item })));
  assert.match(h, /resposta: tentar de novo/i);
});

/** What the backend sends the front for an orq-error document (orq.rs parse_error_doc). */
const fromErrorDoc = (/** @type {string} */ name) => {
  const d = fx('orq-error/' + name + '.json');
  return { kind: 'refused', text: d.text, refusal: { what: d.what, why: d.why || null, next: d.next || null, code: d.code, by: d.by, args: d.args } };
};

test('a refusal from an orq-error document shows its code sentence with the args, and orq own three parts', () => {
  for (const name of [
    'status-queue-file-missing',
    'pending-queue-file-invalid',
    'report-item-unknown',
    'report-git-failed',
    'status-argument-not-utf8',
    'answer-choice-not-taken',
    'report-command-deadline',
  ]) {
    const out = fromErrorDoc(name);
    const r = out.refusal;
    for (const i of [PT, EN]) {
      const h = str(outcomeCard(i, 'orq x', out));
      assert.ok(h.includes('data-code="' + r.code + '"'), name);
      assert.ok(h.includes(escape(r.what)) && h.includes(escape(r.why)) && h.includes(escape(r.next)), name);
      for (const [k, v] of Object.entries(r.args))
        if (k !== 'journal' && k !== 'action' && k !== 'file') assert.ok(h.includes(escape(String(v))), name + ' cites ' + k);
      if (r.args.file && name.includes('queue')) assert.ok(h.includes(escape(r.args.file)), name + ' cites its file');
      assert.doesNotMatch(h, /\{[a-z]+\}/, name + ': no placeholder left');
    }
  }
  assert.match(str(outcomeCard(PT, 'orq status', fromErrorDoc('status-queue-file-missing'))), /A fila \/nonexistent\/q\.toml não existe/);
  assert.match(str(outcomeCard(PT, 'orq status', fromErrorDoc('status-queue-file-missing'))), /data-hint/);
});

// orq item 078 (orq 73edd05): git, gh or shipcraft past its deadline refuses with the code
// `command_deadline` and no args. The fixture is written from item 078's criterion 19 until
// orq's v1 examples (item 085) carry one.
test('command_deadline has its own sentence and hint in both languages, with orq own three parts', () => {
  const out = fromErrorDoc('report-command-deadline');
  const pt = str(outcomeCard(PT, 'orq report', out));
  const en = str(outcomeCard(EN, 'orq report', out));
  assert.match(pt, /data-code="command_deadline"/);
  assert.match(pt, new RegExp(PT.t('refusal_code.command_deadline')));
  assert.match(en, new RegExp(EN.t('refusal_code.command_deadline')));
  assert.doesNotMatch(pt, new RegExp(PT.t('refusal_code.refused')));
  assert.match(pt, /data-hint/);
  assert.match(en, /data-hint/);
  assert.match(pt, /timed out after 300 s/);
  assert.notEqual(PT.t('refusal_code.command_deadline'), EN.t('refusal_code.command_deadline'));
});

test('an unknown code reads as refused; a tool refusal passed on says who refused', () => {
  const future = str(outcomeCard(PT, 'orq status', fromErrorDoc('status-future-code')));
  assert.match(future, /data-code="refused"/);
  assert.match(future, new RegExp(PT.t('refusal_code.refused')));
  assert.match(future, /something new/);
  const tool = str(outcomeCard(EN, 'orq report', fromErrorDoc('report-refused-by-shipcraft')));
  assert.match(tool, /data-by/);
  assert.match(tool, /shipcraft refused; shipmaster passed it on/);
});

test('orq item 123: the back end refusing as shipmaster is the back end itself, never "passed on"', () => {
  for (const by of ['shipmaster', 'orq']) {
    const out = {
      kind: 'refused',
      text: by + ' refused: x\nWhy: y\nNext: ' + by + ' status q.toml',
      refusal: { code: 'refused', by, what: 'x', why: 'y', next: by + ' status q.toml', args: {} },
    };
    for (const i of [PT, EN]) {
      const h = str(outcomeCard(i, 'orq status', /** @type {any} */ (out)));
      assert.doesNotMatch(h, /data-by/, by);
      assert.doesNotMatch(h, /repassada pelo orq|passed it on/, by);
      assert.match(h, new RegExp(by + ' status q\\.toml'), 'the Next line as printed');
    }
  }
  assert.deepEqual([...SELF_NAMES], ['shipmaster', 'orq']);
  assert.ok(isSelf('shipmaster') && isSelf('orq') && !isSelf('shipcraft') && !isSelf('orq-desktop') && !isSelf(undefined));
});

test('the three stderr lines of an older orq and the orq-error document show the same refusal', () => {
  const old = {
    kind: 'refused',
    text: fxText('refusal-status.stderr.txt'),
    refusal: {
      what: 'queue file /nonexistent/q.toml cannot be read',
      why: '/nonexistent/q.toml does not exist',
      next: 'give orq the path of a queue file it can read',
      code: 'refused',
      by: 'orq',
      args: {},
    },
  };
  const cell = (/** @type {string} */ h, /** @type {string} */ k) => (h.match(new RegExp('data-' + k + '>([^<]*)<')) || [])[1];
  const a = str(outcomeCard(PT, 'x', old));
  const b = str(outcomeCard(PT, 'x', fromErrorDoc('status-queue-file-missing')));
  for (const k of ['what', 'why', 'next']) assert.equal(cell(a, k), cell(b, k), k);
});
