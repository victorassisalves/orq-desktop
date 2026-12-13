// @ts-check
// orq item 117 (contract frozen, not on orq's main yet): `orq watch <queue> <project> <id> --json
// --after=<next> --limit=<n>` prints one orq-watch v1 document, a page of an item's agent events.
// The card's panel shows them in "Ao vivo", as the prototype validated it (README "2026-12-13,
// 'Ao vivo'"). fixtures/orq-watch/ holds the five golden states written by hand from the item's
// doc; scripts/sync-orq-fixtures.sh replaces them with orq's own once item 117 merges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { docProblem } from '../src/js/contract.js';
import { makeI18n } from '../src/js/i18n.js';
import { createWatch, pollWatch, sessions, sessState, markSeen, toolEnd, gapRows, WATCH_LIMIT, WATCH_TABS } from '../src/js/watch.js';
import { liveSection, liveSay } from '../src/js/screens/live.js';
import { clone, fx, fxText, inject, STATUS, PENDING, REPORT } from './helpers.js';

const NOW = Date.parse('2026-12-13T10:00:30.000Z');
const PT = makeI18n('pt-BR', { now: () => NOW });
const EN = makeI18n('en', { now: () => NOW });
const STATES = ['live', 'finished', 'dead', 'no-run', 'paged'];
const W = Object.fromEntries(STATES.map((s) => [s, fx('orq-watch/orq-watch-' + s + '.json')]));
const flat = (/** @type {string} */ h) => h.replace(/>\s+</g, '><').replace(/\s+/g, ' ');
const draw = (/** @type {any} */ w, i = PT) => flat(str(liveSection(i, w)));
const ok = (/** @type {any} */ doc) => ({ kind: 'ok', ms: 1, doc });

/** An event as item 116 writes it: role red, claude, model claude-opus-5-5, at 10:00 plus seq seconds. */
function ev(/** @type {number} */ seq, kind = 'message', summary = 'm' + seq, over = {}) {
  return {
    agent: 'claude',
    at: '2026-12-13T10:00:' + String(seq % 60).padStart(2, '0') + '.000Z',
    kind,
    model: 'claude-opus-5-5',
    role: 'red',
    seq,
    summary,
    truncated: false,
    ...over,
  };
}
const start = (/** @type {number} */ seq, role = 'red', over = {}) => ev(seq, 'session_start', role + ' session started: claude', { role, ...over });
const end = (/** @type {number} */ seq, role = 'red', result = 'ok') => ev(seq, 'session_end', role + ' session ended: ' + result, { role, result });
const page = (/** @type {any[]} */ events, over = {}) => ({
  schema: 'orq-watch',
  version: 1,
  events,
  next: String(events.length ? events[events.length - 1].seq : 0),
  more: false,
  live: false,
  dropped_before: null,
  ...over,
});

/** A backend that answers each read with the next of `pages` (the last one again when they run out), and records the calls. */
function backend(/** @type {any[]} */ pages) {
  /** @type {[string, number][]} */
  const calls = [];
  let n = 0;
  const read = async (/** @type {string} */ after, /** @type {number} */ limit) => {
    calls.push([after, limit]);
    const p = pages[Math.min(n++, pages.length - 1)];
    return p && p.kind ? p : ok(p);
  };
  return { read, calls };
}
/** A state after reading `pages` in that many polls. */
async function polled(/** @type {any[][]} */ polls) {
  const w = createWatch('orq', '117');
  for (const pages of polls) await pollWatch(w, backend(pages).read);
  return w;
}

test('the five orq-watch v1 states pass the contract, as they are and with a new key anywhere; a wrong type does not', () => {
  for (const s of STATES) {
    assert.equal(docProblem('watch', W[s]), null, s);
    for (let k = 0; k < 6; k++) assert.equal(docProblem('watch', inject(clone(W[s]), { i: k })), null, s + ' + a new key');
  }
  const bad = clone(W.live);
  bad.events[0].seq = '1';
  assert.match(String(docProblem('watch', bad)), /seq/);
  const noNext = clone(W.live);
  delete noNext.next;
  assert.match(String(docProblem('watch', noNext)), /next/);
  assert.match(String(docProblem('watch', { ...W.live, schema: 'orq-status' })), /schema/);
  assert.match(String(docProblem('watch', { ...W.live, version: 2 })), /version/);
  // model null, kind/role/result outside the known sets: all fine (open sets).
  assert.equal(
    docProblem('watch', page([start(1, 'draft', { model: null }), ev(2, 'thinking'), ev(3, 'session_end', 'x', { result: 'timed_out', role: 'review' })])),
    null,
  );
});

test('a read pages at once while more is true, passing next back exactly as given with the page limit', async () => {
  const b = backend([
    page([start(1), ev(2), ev(3)], { more: true, next: '3' }),
    page([ev(4), ev(5)], { more: true, next: 'v2:5' }),
    page([ev(6)], { next: 'v2:6' }),
    page([], { next: 'v2:6' }),
  ]);
  const w = createWatch('orq', '117');
  await pollWatch(w, b.read);
  assert.deepEqual(b.calls, [
    ['0', WATCH_LIMIT],
    ['3', WATCH_LIMIT],
    ['v2:5', WATCH_LIMIT],
  ]);
  assert.equal(WATCH_LIMIT, 25);
  assert.deepEqual(
    w.held.map((h) => /** @type {any} */ (h).seq),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(w.cursor, 'v2:6');
  assert.equal(w.polls, 1);
  assert.equal(w.pages, 3);
  await pollWatch(w, b.read);
  assert.deepEqual(b.calls[3], ['v2:6', WATCH_LIMIT], 'the next read starts at the last next');
  assert.equal(w.held.length, 6, 'an empty page adds nothing');
});

test('a first event at or below the cursor means the history restarted: what was held goes', async () => {
  const w = await polled([[page([start(1), ev(2), ev(3), end(4)])], [page([start(1), ev(2)])]]);
  assert.equal(w.restarts, 1);
  assert.deepEqual(
    w.held.map((h) => /** @type {any} */ (h).seq),
    [1, 2],
  );
  assert.equal(w.cursor, '2');
});

test('each dropped_before leaves its own gap row where it came; two gaps are never merged', async () => {
  const w = await polled([[page([ev(4), ev(5), ev(6)], { dropped_before: 4, more: true }), page([ev(9), ev(10)], { dropped_before: 9 })]]);
  const gaps = w.held.filter((h) => 'gap' in h);
  assert.deepEqual(gaps, [
    { gap: 4, after: 0 },
    { gap: 9, after: 6 },
  ]);
  const h = draw(w);
  assert.ok(h.includes('Mais antigos descartados: seq 1 a 3'), h);
  assert.ok(h.includes('Mais antigos descartados: seq 7 a 8'), h);
  assert.ok(h.indexOf('seq 1 a 3') < h.indexOf('data-seq="4"') && h.indexOf('seq 7 a 8') < h.indexOf('data-seq="9"'), 'each where it came');
  const one = await polled([[page([ev(3)], { dropped_before: 3 })]]);
  assert.ok(draw(one).includes('Mais antigos descartados: seq 1 a 2'));
  const single = await polled([[page([ev(2)], { dropped_before: 2 })]]);
  assert.ok(draw(single).includes('Mais antigos descartados: seq 1 </li>'), draw(single));
  assert.ok(draw(w, EN).includes('Older ones dropped: seq 1 to 3'));
});

test('an orq without watch (0.44.0: its usage line, exit 2) shows a quiet empty state, never an error, and is not read again', async () => {
  const usage = { kind: 'usage', refusal: null, text: fxText('orq-watch/usage-0.44.0.stderr.txt') };
  const b = backend([usage]);
  const w = createWatch('orq', '117');
  await pollWatch(w, b.read);
  assert.equal(w.phase, 'unsupported');
  await pollWatch(w, b.read);
  assert.equal(b.calls.length, 1, 'not read again');
  for (const [i, text] of /** @type {const} */ ([
    [PT, 'O orq instalado ainda não tem orq watch.'],
    [EN, 'The installed orq has no orq watch yet.'],
  ])) {
    const h = draw(w, i);
    assert.ok(h.includes('data-empty="unsupported"') && h.includes(text), h);
    assert.doesNotMatch(h, /class="attention|class="card refusal|orq: usage/);
  }
  assert.equal(liveSay(PT, w, 'SM-117'), '', 'nothing to announce');
});

test('a failed read keeps what is held, marked stale; a failed first read says so in a line; busy changes nothing', async () => {
  const w = await polled([[page([start(1), ev(2)], { live: true })]]);
  await pollWatch(w, backend([{ kind: 'timeout', detail: 'orq watch took 20 s' }]).read);
  assert.equal(w.phase, 'ok');
  assert.equal(w.held.length, 2);
  assert.ok(draw(w).includes('data-stale-watch'));
  await pollWatch(w, backend([page([ev(3)], { live: true })]).read);
  assert.ok(!draw(w).includes('data-stale-watch'), 'a good read clears it');
  const first = createWatch('orq', '117');
  await pollWatch(first, backend([{ kind: 'spawn_failed', detail: 'no orq' }]).read);
  assert.equal(first.phase, 'error');
  assert.ok(draw(first).includes('data-empty="failed"') && !draw(first).includes('class="attention'));
  const busy = await polled([[page([ev(1)])]]);
  const before = JSON.stringify(busy);
  await pollWatch(busy, backend([{ kind: 'busy' }]).read);
  assert.equal(JSON.stringify(busy), before);
});

test('sessions group by role and its latest start; a later start closes them as a run runs its phases', () => {
  const S = (/** @type {any[]} */ held, live = true) =>
    sessions(held, live).map((s) => s.role + (s.end ? ':end' : s.superseded ? ':closed-by-' + s.by : s.lost ? ':lost' : ':open'));
  // RED and draft together: a RED start does not close the draft, and the draft does not close the RED.
  assert.deepEqual(S([start(1, 'draft'), start(2), ev(3), ev(4, 'message', 'd', { role: 'draft' })]), ['draft:open', 'red:open']);
  // A GREEN start closes the open RED and the open draft.
  assert.deepEqual(S([start(1), start(2, 'draft'), start(5, 'green')]), ['red:closed-by-green', 'draft:closed-by-green', 'green:open']);
  // A fix start closes the GREEN; a start of the same role closes the open one.
  assert.deepEqual(S([start(1, 'green'), start(2, 'fix'), start(3, 'fix')]), ['green:closed-by-fix', 'fix:closed-by-fix', 'fix:open']);
  // An ended session is not closed again.
  assert.deepEqual(S([start(1), end(2), start(3, 'green')]), ['red:end', 'green:open']);
  // Interleaved: each event goes to its role's session.
  const s = sessions([start(1), start(2, 'draft'), ev(3), ev(4, 'tool', 't', { role: 'draft' }), end(5)], true);
  assert.deepEqual(
    s.map((x) => x.events.map((e) => e.seq)),
    [
      [1, 3, 5],
      [2, 4],
    ],
  );
  // A gap may hide an end: closed after a gap is "lost", never "stopped"; live false after a gap too.
  assert.deepEqual(S([start(1), ev(2), { gap: 9, after: 2 }, start(9, 'green')]), ['red:lost', 'green:open']);
  assert.deepEqual(S([start(1), ev(2), { gap: 9, after: 2 }, ev(9)]), ['red:open'], 'the session went on after the gap');
  assert.deepEqual(S([start(1), ev(2), { gap: 9, after: 2 }], false), ['red:lost']);
});

test("with the amended contract's session field, events group by it; without it, by role and latest start", () => {
  const S = (/** @type {any[]} */ held, live = true) =>
    sessions(held, live).map(
      (x) => x.id + ':' + x.events.map((e) => e.seq).join(',') + (x.end ? ':end' : x.superseded ? ':closed' : x.lost ? ':lost' : ':open'),
    );
  const s1 = { session: 1 },
    s2 = { session: 2 },
    s3 = { session: 3 };
  // Two RED sessions in a row with no start kept for the second: the session field tells them apart.
  assert.deepEqual(
    S(
      [start(1, 'red', s1), ev(2, 'message', 'a', s1), end(3), ev(4, 'message', 'b', s2), ev(5, 'message', 'c', s2)].map((e, k) =>
        k === 2 ? { ...e, ...s1 } : e,
      ),
    ),
    ['1:1,2,3:end', '4:4,5:open'],
  );
  // RED and draft interleaved, each in its own session.
  assert.deepEqual(
    S([start(1, 'red', s1), start(2, 'draft', s2), ev(3, 'message', 'x', s1), ev(4, 'tool', 't', { role: 'draft', ...s2 }), { ...end(5), ...s1 }]),
    ['1:1,3,5:end', '2:2,4:open'],
  );
  // A GREEN start closes the open RED; a RED that writes again was alive after all.
  assert.deepEqual(S([start(1, 'red', s1), start(2, 'green', s2)]), ['1:1:closed', '2:2:open']);
  assert.deepEqual(S([start(1, 'red', s1), start(2, 'green', s3), ev(3, 'message', 'late', s1)]), ['1:1,3:open', '2:2:open']);
  // A gap may hide the end: lost on live false, never stopped; an event after the gap reopens it.
  assert.deepEqual(S([start(1, 'red', s1), { gap: 5, after: 1 }], false), ['1:1:lost']);
  assert.deepEqual(S([start(1, 'red', s1), { gap: 5, after: 1 }, ev(5, 'message', 'm', s1)], false), ['1:1,5:open']);
  // The contract takes the field, and a missing one is fine.
  assert.equal(docProblem('watch', page([start(1, 'red', s1), ev(2)])), null);
});

test('gap rows stay apart for now, and can be merged in one switch', async () => {
  const held = /** @type {any[]} */ ([{ gap: 4, after: 0 }, { gap: 9, after: 6 }, ev(9), { gap: 12, after: 10 }]);
  assert.equal(gapRows(held), held, 'kept apart by default');
  assert.deepEqual(gapRows(held, true), [{ gap: 9, after: 0 }, ev(9), { gap: 12, after: 10 }]);
});

test('dead session: live false and no session_end reads "confirming" once, "stopped" only on a second read in a row', async () => {
  const w = await polled([[W.dead]]);
  const red = () => sessions(w.held, w.live)[0];
  assert.equal(sessState(w, red()), 'confirming');
  let h = draw(w);
  assert.ok(h.includes('data-tail="confirming"') && h.includes('Confirmando na próxima leitura'), h);
  assert.ok(!h.includes('parou sem fim registrado.</b>'));
  await pollWatch(w, backend([page([], { next: '3' })]).read);
  assert.equal(sessState(w, red()), 'dead');
  h = draw(w);
  assert.ok(h.includes('<b>RED: a sessão parou sem fim registrado.</b>'), h);
  w.sess = red().id;
  h = draw(w);
  assert.ok(h.includes('<b>A sessão parou sem fim registrado.</b>') && h.includes('Duas leituras seguidas'), h);
  // A run that takes the lock again: running, and the count starts over.
  await pollWatch(w, backend([page([], { next: '3', live: true })]).read);
  assert.equal(w.deadReads, 0);
  assert.equal(sessState(w, red()), 'running');
  // Closed by a later start: stopped at once, and says by whom.
  const by = await polled([[page([start(1), ev(2), start(3, 'green')], { live: true })]]);
  by.sess = '1';
  assert.ok(draw(by).includes('A sessão de GREEN começou depois dela'));
  // An end that fell into a gap: "fim descartado", never stopped.
  const lost = await polled([[page([start(1), ev(2)], { more: true }), page([start(9, 'green')], { dropped_before: 9, live: true })]]);
  const [lr, lg] = sessions(lost.held, lost.live);
  assert.equal(sessState(lost, lr), 'lost');
  assert.equal(sessState(lost, lg), 'running');
  lost.sess = lr.id;
  assert.ok(draw(lost).includes('data-sess-state="lost"') && draw(lost).includes('fim descartado') && !draw(lost).includes('data-dead'));
});

test('the live indicator has three states: Ao vivo, Run vivo and Sem run', async () => {
  const on = await polled([[W.live]]);
  const idle = await polled([[{ ...W.finished, live: true }]]);
  const off = await polled([[W.finished]]);
  assert.ok(draw(on).includes('data-live="on"') && draw(on).includes('>Ao vivo<') && draw(on).includes('RED (claude) rodando'), draw(on));
  assert.ok(draw(idle).includes('data-live="idle"') && draw(idle).includes('>Run vivo<'));
  assert.ok(draw(off).includes('data-live="off"') && draw(off).includes('>Sem run<'));
  assert.ok(draw(on, EN).includes('>Live<') && draw(idle, EN).includes('>Run alive<') && draw(off, EN).includes('>No run<'));
  assert.equal(liveSay(PT, on, 'SM-117'), 'Ao vivo de SM-117: RED rodando.');
  assert.equal(liveSay(PT, idle, 'SM-117'), 'Ao vivo de SM-117: run vivo, sem sessão de agente agora.');
  assert.equal(liveSay(EN, off, 'SM-117'), 'Live for SM-117: no run.');
});

test('empty states: no session yet, and a run that started with no agent session yet', async () => {
  const none = await polled([[W['no-run']]]);
  assert.ok(draw(none).includes('data-empty="none"') && draw(none).includes('Nenhuma sessão ainda.'));
  const started = await polled([[{ ...W['no-run'], live: true }]]);
  assert.ok(draw(started).includes('data-empty="started"') && draw(started).includes('O run começou, mas nenhuma sessão de agente ainda.'));
  assert.ok(draw(createWatch('orq', '117')).includes('Lendo orq watch'), 'before the first answer');
});

test('event rows: #seq, time, the kind in words, the summary; cut, tool ok/failed, text toggle, unknown kind as written', async () => {
  const w = await polled([[W.finished]]);
  const h = draw(w);
  assert.ok(h.includes('<span class="wseq mono">#2</span>'));
  assert.ok(h.includes('<time class="mono" datetime="2026-12-13T10:00:02.000Z">'));
  assert.ok(
    h.includes('<span class="wkind">mensagem</span>') &&
      h.includes('<span class="wkind">ferramenta</span>') &&
      h.includes('<span class="wkind">resultado</span>'),
  );
  assert.ok(h.includes('<b>RED começou</b> · claude · claude-opus-5-5'));
  assert.ok(h.includes('<b>RED terminou:</b><span class="badge good" data-end="ok">ok</span>'));
  assert.ok(h.includes('Bash: cargo test -p orq-core --test gate_echo <span class="badge good" data-tool-end="ok">ok</span>'), h);
  assert.ok(
    h.includes(
      '<details data-key="wtext-5"><summary class="small" data-key="wtext-s-5">texto</summary><pre class="wtext">The RED is committed.</pre></details>',
    ),
    h,
  );
  assert.ok(!h.includes('wtext-2'), 'a text equal to its summary has no toggle');
  const live = draw(await polled([[W.live]]));
  assert.ok(live.includes('data-tool-end="failed">falhou</span>'));
  const odd = await polled([
    [
      page([
        start(1, 'review', { model: null }),
        ev(2, 'thinking', 'hmm'),
        ev(3, 'message', 'long', { truncated: true, text: 'long text' }),
        ev(4, 'session_end', 'x', { role: 'review', result: 'timed_out' }),
      ]),
    ],
  ]);
  const o = draw(odd);
  assert.ok(o.includes('<span class="wkind">thinking</span>'), 'an unknown kind as orq wrote it');
  assert.ok(o.includes('data-cut') && o.includes('>cortado<'));
  assert.ok(o.includes('<span class="muted">modelo não informado</span>'));
  assert.ok(o.includes('data-end="timed_out">timed_out</span>'), 'an unknown result as written');
  assert.ok(draw(odd, EN).includes('>model not given<') && draw(odd, EN).includes('<span class="wkind">message</span>'));
  assert.deepEqual(toolEnd('Bash: x: ok'), { head: 'Bash: x', end: 'ok' });
  assert.equal(toolEnd('Bash: x'), null);
});

test('session tabs: All plus the last 3; a tab shows phase, agent, model, start and end, and only its events', async () => {
  const w = await polled([
    [
      page(
        [
          start(1),
          end(2, 'red', 'failed'),
          start(3, 'fix'),
          end(4, 'fix', 'refused'),
          start(5, 'green', { model: null }),
          end(6, 'green', 'interrupted'),
          start(7, 'fix'),
          ev(8, 'message', 'x', { role: 'fix' }),
        ],
        { live: true },
      ),
    ],
  ]);
  const h = draw(w);
  const tabs = [...h.matchAll(/data-act="watch-sess" data-v="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['all', '3', '5', '7'], 'All and the last ' + WATCH_TABS);
  assert.ok(h.includes('as 3 últimas de 4'));
  assert.ok(h.includes('aria-pressed="true"> Todas'));
  w.sess = '5';
  const g = draw(w);
  assert.ok(g.includes('data-session="5"'));
  assert.ok(
    g.includes('<dt>Fase</dt><dd>GREEN</dd>') &&
      g.includes('<dt>Agente</dt><dd>claude</dd>') &&
      g.includes('<dt>Modelo</dt><dd><span class="muted">modelo não informado</span></dd>'),
    g,
  );
  assert.ok(g.includes('<dt>Fim</dt><dd><span class="badge warn" data-end="interrupted">interrompida</span>'), g);
  assert.ok(g.includes('data-seq="5"') && g.includes('data-seq="6"') && !g.includes('data-seq="7"'), 'only its events');
  w.sess = '3';
  assert.ok(draw(w).includes('data-end="refused">recusou</span>'));
  w.sess = '7';
  assert.ok(draw(w).includes('data-sess-state="running"'));
  // A session that no longer exists falls back to All.
  w.sess = '99';
  markSeen(w);
  assert.equal(w.sess, 'all');
});

test('catching up (more pages left, or a page failed) never counts toward a stopped session', async () => {
  const w = createWatch('orq', '117');
  const many = (/** @type {number} */ from) => page([from === 1 ? start(1) : ev(from)], { more: true, next: String(from) });
  // Each read stops at WATCH_MAX_PAGES with more still true: the session's end may be ahead.
  let n = 0;
  const endless = async () => ok(many(++n));
  for (let k = 0; k < 3; k++) await pollWatch(w, endless);
  assert.equal(w.deadReads, 0);
  assert.equal(sessState(w, sessions(w.held, w.live)[0]), 'confirming');
  // A read whose second page fails: not counted either.
  const f = await polled([[W.dead]]);
  assert.equal(f.deadReads, 1);
  await pollWatch(f, backend([page([], { more: true, next: '3' }), { kind: 'timeout', detail: 'x' }]).read);
  assert.equal(f.deadReads, 1);
  assert.equal(sessState(f, sessions(f.held, f.live)[0]), 'confirming');
});

test('a usage document from an orq that has watch is a failed read, not "no watch": reading goes on', async () => {
  const w = createWatch('orq', '117');
  const usageDoc = { kind: 'usage', refusal: { code: 'usage', by: 'orq', what: 'usage', args: {} }, text: 'orq: usage: orq watch …' };
  await pollWatch(w, backend([usageDoc]).read);
  assert.equal(w.phase, 'error');
  await pollWatch(w, backend([W.live]).read);
  assert.equal(w.phase, 'ok');
});

test('a "texto" toggle keeps the focus across redraws: its summary has a key of its own', async () => {
  const h = draw(await polled([[W.finished]]));
  assert.ok(h.includes('<details data-key="wtext-5"><summary class="small" data-key="wtext-s-5">'), h);
});

test('following the end: new events count as unseen only while the person scrolled away', async () => {
  const w = await polled([[page([start(1), ev(2)], { live: true })]]);
  markSeen(w);
  assert.equal(w.unseen, 0);
  w.follow = false;
  await pollWatch(w, backend([page([ev(3), ev(4)], { live: true })]).read);
  markSeen(w);
  assert.equal(w.unseen, 2);
  assert.ok(draw(w).includes('Ir para o fim (2 novos)') && !draw(w).includes('data-key="watch-end" hidden'));
  w.follow = true;
  markSeen(w);
  assert.equal(w.unseen, 0);
  assert.ok(draw(w).includes('hidden'), 'the button hides while following');
});

test('hostile event text is escaped and never reaches the markup', async () => {
  const x = '<img src=x onerror=alert(1)>';
  const w = await polled([[page([start(1, 'red', { agent: x, model: x }), ev(2, x, x, { text: x + '!', role: x })])]]);
  const h = draw(w) + draw(w, EN);
  assert.ok(!h.includes('<img'), h);
  assert.ok(h.includes('&lt;img'));
});

// ---- The panel in the real app.js (happy-dom): placement, the card's hint, the reads.
const tick = () => new Promise((r) => setImmediate(r));
const settle = async (n = 40) => {
  for (let k = 0; k < n; k++) await tick();
};
const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div><div id="wlive" aria-live="polite"></div>';
function pageWin() {
  const win = new Window({ url: 'http://localhost/' });
  win.document.body.innerHTML = PAGE;
  const g = /** @type {any} */ (globalThis);
  g.window = win;
  g.document = win.document;
  g.CSS = win.CSS;
  Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
  return win;
}
pageWin();
const { createApp } = await import('../src/js/app.js');

/** The real status example with one Now entry running (orq 068). */
const RUN = clone(STATUS);
const E = RUN.entries.find((/** @type {any} */ e) => e.list === 'now');
E.state = 'running';
const KEY = E.project + '/' + E.item;

async function boot(/** @type {(a: any) => any} */ onWatch, status = RUN) {
  const win = pageWin();
  /** @type {any[]} */
  const watches = [];
  const app = createApp({
    invoke: (cmd, a) => {
      if (cmd === 'app_info') return Promise.resolve({ queue: '/q.toml' });
      if (cmd === 'orq_read') return Promise.resolve(ok(a.sub === 'status' ? status : a.sub === 'pending' ? PENDING : REPORT));
      if (cmd === 'orq_watch') {
        watches.push(a);
        return Promise.resolve(onWatch(a));
      }
      return Promise.resolve(null);
    },
    storage: { get: () => null, set: () => {} },
    languages: ['pt-BR'],
    watchPollMs: 0,
  });
  await app.start();
  await settle();
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.querySelector(sel)));
  return { win, app, $, watches };
}

test('a running card has the "ao vivo" hint; it opens the panel on Ao vivo, right under the title', async () => {
  const b = await boot(() => ok(W.live));
  const hint = b.$('[data-entry="' + KEY + '"] .livehint');
  assert.ok(hint, 'the hint');
  assert.equal(hint.getAttribute('aria-hidden'), 'true');
  assert.equal(hint.getAttribute('data-act'), 'detail-live');
  hint.click();
  await settle();
  const d = b.$('.drawer');
  assert.ok(d);
  const kids = [...d.children].map((x) => x.tagName.toLowerCase() + (x.id ? '#' + x.id : ''));
  assert.deepEqual(kids.slice(0, 3), ['div', 'section#watch-sec', 'dl'], 'under the title, before the fields');
  assert.equal(b.win.document.activeElement, b.$('#watch-sec'), 'the focus on the section');
  assert.deepEqual(b.watches[0], { queue: '/q.toml', project: E.project, item: E.item, after: '0', limit: WATCH_LIMIT });
  assert.equal(b.$('#watch-sec').getAttribute('data-watch'), 'ok');
  assert.equal(b.$('#wlive').textContent, 'Ao vivo de ' + E.project + ' ' + E.item + ': RED rodando.');
  // Each tick reads after the last next; the live region speaks only when the state changes.
  await b.app.watchTick();
  await settle();
  assert.equal(b.watches[1].after, '4');
  assert.equal(b.$('#wlive').textContent, 'Ao vivo de ' + E.project + ' ' + E.item + ': RED rodando.');
  // Closing stops the reads.
  /** @type {HTMLElement} */ (b.$('[data-act="detail-close"]')).click();
  await settle();
  const n = b.watches.length;
  await b.app.watchTick();
  await settle();
  assert.equal(b.watches.length, n);
  assert.equal(b.$('#wlive').textContent, '');
});

test('a card that does not run has no hint, and its panel shows Ao vivo after the fields; an orq without watch is read once, quietly', async () => {
  const usage = { kind: 'usage', refusal: null, text: fxText('orq-watch/usage-0.44.0.stderr.txt') };
  const b = await boot(() => usage, STATUS);
  assert.equal(b.$('[data-entry="' + KEY + '"] .livehint'), null);
  /** @type {HTMLElement} */ (b.$('[data-act="detail"][data-v="' + KEY + '"]')).click();
  await settle();
  const d = b.$('.drawer');
  const kids = [...d.children].map((x) => x.tagName.toLowerCase() + (x.id ? '#' + x.id : ''));
  assert.deepEqual(kids.slice(-2), ['dl', 'section#watch-sec'], 'after the fields');
  assert.equal(b.$('#watch-sec').getAttribute('data-watch'), 'unsupported');
  assert.equal(b.$('.drawer .attention'), null, 'no error banner');
  assert.equal(b.win.document.activeElement, b.$('[data-act="detail-close"]'), 'focus on close, kept across the redraw');
  await b.app.watchTick();
  await settle();
  assert.equal(b.watches.length, 1, 'not read again');
});

test('opening another card while a read is in flight: that card is read once the first read ends', async () => {
  /** @type {((v: any) => void)[]} */
  const held = [];
  const b = await boot(() => new Promise((r) => held.push(r)));
  /** @type {HTMLElement} */ (b.$('[data-entry="' + KEY + '"] .livehint')).click();
  await settle();
  assert.equal(b.watches.length, 1);
  // Close it and open another card while the first read still runs.
  /** @type {HTMLElement} */ (b.$('[data-act="detail-close"]')).click();
  await settle();
  const other = RUN.entries.find((/** @type {any} */ e) => e.project + '/' + e.item !== KEY);
  const key2 = other.project + '/' + other.item;
  /** @type {HTMLElement} */ (b.$('[data-act="detail"][data-v="' + key2 + '"]')).click();
  await settle();
  assert.equal(b.watches.length, 1, 'one read at a time');
  held[0](ok(W.live));
  await settle();
  assert.equal(b.watches.length, 2, 'the new card got its read');
  assert.equal(b.watches[1].item, other.item);
  assert.equal(b.watches[1].after, '0', 'from the start, not the old cursor');
  held[1](ok(W['no-run']));
  await settle();
  assert.equal(b.$('#watch-sec').getAttribute('data-watch'), 'ok');
});

test('opening another queue closes the panel and drops its events', async () => {
  const b = await boot(() => ok(W.live));
  /** @type {HTMLElement} */ (b.$('[data-entry="' + KEY + '"] .livehint')).click();
  await settle();
  assert.ok(b.app.ui.watch);
  await b.app.openQueue('/other.toml');
  await settle();
  assert.equal(b.app.ui.watch, null);
  assert.equal(b.app.ui.detail, null);
});

test('the session tabs and "go to the end" keep the focus across the redraws of each read', async () => {
  const b = await boot(() => ok(page([start(1), ev(2), start(3, 'draft')], { live: true })));
  /** @type {HTMLElement} */ (b.$('[data-entry="' + KEY + '"] .livehint')).click();
  await settle();
  const tab = /** @type {HTMLElement} */ (b.$('[data-act="watch-sess"][data-v="3"]'));
  tab.focus();
  tab.click();
  await settle();
  assert.equal(b.$('[data-session="3"]').getAttribute('data-session'), '3');
  await b.app.watchTick();
  await settle();
  assert.equal(b.win.document.activeElement && b.win.document.activeElement.getAttribute('data-key'), 'wsess-3', 'the focus survives a read');
  /** @type {HTMLElement} */ (b.$('[data-act="watch-sess"][data-v="all"]')).click();
  await settle();
  assert.equal(b.$('[data-session]'), null);
});
