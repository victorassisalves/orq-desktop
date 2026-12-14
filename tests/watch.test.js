// @ts-check
// orq item 117, its contract as amended at orq 79953f1 (not on orq's main yet): `orq watch
// <queue> <project> <id> --json --after=<next> --limit=<n>` prints one orq-watch v1 document, a
// page of an item's agent events, each with `session` (its file's <n>), plus `sessions[]`, the
// only source of each session's state (ended, running, unknown). The card's panel shows them in
// "Ao vivo", as the prototype validated it (README "2026-12-13, 'Ao vivo'"). fixtures/orq-watch/
// holds the five golden states written by hand from the amended doc;
// scripts/sync-orq-fixtures.sh replaces them with orq's own once item 117 merges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { docProblem } from '../src/js/contract.js';
import { makeI18n } from '../src/js/i18n.js';
import { createWatch, pollWatch, sessionsOf, sessState, markSeen, toolEnd, hasRunning, WATCH_LIMIT, WATCH_TABS, WATCH_SHOW } from '../src/js/watch.js';
import { liveSection, liveSay } from '../src/js/screens/live.js';
import { clone, fx, fxText, inject, STATUS, PENDING, REPORT } from './helpers.js';

const NOW = Date.parse('2026-12-13T10:00:30.000Z');
const PT = makeI18n('pt-BR', { now: () => NOW });
const EN = makeI18n('en', { now: () => NOW });
const STATES = ['live', 'finished', 'dead', 'no-run', 'paged'];
const W = Object.fromEntries(STATES.map((s) => [s, fx('orq-watch/orq-watch-' + s + '.json')]));
const flat = (/** @type {string} */ h) => h.replace(/\s+>/g, '>').replace(/>\s+</g, '><').replace(/\s+/g, ' ');
const draw = (/** @type {any} */ w, i = PT) => flat(str(liveSection(i, w)));
const ok = (/** @type {any} */ doc) => ({ kind: 'ok', ms: 1, doc });

/** An event as item 117 prints it: role red, claude, model claude-opus-5-5, session 1, at 10:00 plus seq seconds. */
function ev(/** @type {number} */ seq, kind = 'message', summary = 'm' + seq, over = {}) {
  return {
    agent: 'claude',
    at: '2026-12-13T10:' + String(Math.floor(seq / 60) % 60).padStart(2, '0') + ':' + String(seq % 60).padStart(2, '0') + '.000Z',
    kind,
    model: 'claude-opus-5-5',
    role: 'red',
    seq,
    session: 1,
    summary,
    truncated: false,
    ...over,
  };
}
const start = (/** @type {number} */ seq, role = 'red', session = 1, over = {}) =>
  ev(seq, 'session_start', role + ' session started: claude', { role, session, ...over });
const end = (/** @type {number} */ seq, role = 'red', session = 1, result = 'ok') =>
  ev(seq, 'session_end', role + ' session ended: ' + result, { role, session, result });
/** A `sessions[]` entry. */
const S = (/** @type {number} */ session, role = 'red', state = 'running', model = /** @type {string | null} */ ('claude-opus-5-5')) => ({
  agent: 'claude',
  model,
  role,
  session,
  state,
});
const page = (/** @type {any[]} */ events, /** @type {any[]} */ sessions = [], over = {}) => ({
  schema: 'orq-watch',
  version: 1,
  events,
  next: String(events.length ? events[events.length - 1].seq : 0),
  more: false,
  live: false,
  dropped_before: null,
  sessions,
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
const shown = (/** @type {any} */ w) => sessionsOf(w).map((s) => s.session + ':' + sessState(w, s));
const known = (/** @type {any} */ w) => JSON.stringify({ ...w, known: [...w.known] });

test('the five amended orq-watch v1 states pass the contract, as they are and with a new key anywhere; a missing session or sessions does not', () => {
  for (const s of STATES) {
    assert.equal(docProblem('watch', W[s]), null, s);
    for (let k = 0; k < 6; k++) assert.equal(docProblem('watch', inject(clone(W[s]), { i: k })), null, s + ' + a new key');
  }
  assert.deepEqual(W['no-run'].sessions, []);
  const noSession = clone(W.live);
  delete noSession.events[0].session;
  assert.match(String(docProblem('watch', noSession)), /session/);
  const noSessions = clone(W.live);
  delete noSessions.sessions;
  assert.match(String(docProblem('watch', noSessions)), /sessions/);
  const noState = clone(W.live);
  delete noState.sessions[0].state;
  assert.match(String(docProblem('watch', noState)), /state/);
  assert.match(String(docProblem('watch', { ...W.live, version: 2 })), /version/);
  // Open sets: a new kind, role, result or state reads fine.
  assert.equal(docProblem('watch', page([start(1, 'draft', 1, { model: null }), ev(2, 'thinking')], [S(1, 'review', 'paused', null)])), null);
});

test('a read pages at once while more is true, passing next back exactly as given with the page limit', async () => {
  const b = backend([
    page([start(1), ev(2), ev(3)], [S(1)], { more: true, next: '3', live: true }),
    page([ev(4), ev(5)], [S(1)], { more: true, next: 'v2:5', live: true }),
    page([ev(6)], [S(1)], { next: 'v2:6', live: true }),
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
  assert.equal(w.pages, 3);
});

test('a restart drops everything held for the item first: a first seq not above the cursor, or a next below it (an empty page\'s "0")', async () => {
  // A first seq at or below the cursor.
  const a = await polled([
    [page([start(1), ev(2), ev(3), end(4)], [S(1, 'red', 'ended')])],
    [page([start(1, 'green', 1)], [S(1, 'green', 'running')], { live: true })],
  ]);
  assert.equal(a.restarts, 1);
  assert.deepEqual(shown(a), ['1:running']);
  assert.deepEqual(
    a.held.map((h) => /** @type {any} */ (h).seq),
    [1],
  );
  // An empty page whose next is "0", below the cursor 4: events, markers, states and the chosen session go.
  const b = await polled([[page([ev(3), ev(4)], [S(1, 'red', 'unknown')], { dropped_before: 3 })]]);
  b.sess = '1';
  await pollWatch(b, backend([page([], [], { next: '0' })]).read);
  assert.equal(b.restarts, 1);
  assert.deepEqual(b.held, []);
  assert.deepEqual(shown(b), []);
  assert.equal(b.sess, 'all');
  assert.equal(b.cursor, '0');
  // The restart comes first, then the page's own marker counts from 0.
  const c = await polled([[page([ev(8), ev(9)], [S(1)])], [page([ev(5), ev(6)], [S(1)], { dropped_before: 5 })]]);
  assert.equal(c.restarts, 1);
  assert.deepEqual(c.held[0], { gap: 5, after: 0 });
  assert.ok(draw(c).includes('os seq 1 a 4 não estão mais guardados'));
});

test('each dropped_before is its own marker, kept where it came, never merged', async () => {
  const w = await polled([
    [
      page([ev(4), ev(5), ev(6)], [S(1, 'red', 'unknown')], { dropped_before: 4, more: true }),
      page([ev(9), ev(10)], [S(1, 'red', 'unknown')], { dropped_before: 9 }),
    ],
  ]);
  assert.deepEqual(
    w.held.filter((h) => 'gap' in h),
    [
      { gap: 4, after: 0 },
      { gap: 9, after: 6 },
    ],
  );
  // Two pages in a row, each with its own marker and one event: still two more rows.
  await pollWatch(w, backend([page([ev(12)], [S(1, 'red', 'unknown')], { dropped_before: 12 })]).read);
  await pollWatch(w, backend([page([ev(14)], [S(1, 'red', 'unknown')], { dropped_before: 14 })]).read);
  const h = draw(w);
  assert.equal(h.split('class="wgap"').length - 1, 4, h);
  assert.ok(h.includes('Mais antigos descartados: os seq 1 a 3 não estão mais guardados'));
  assert.ok(h.includes('Mais antigos descartados: os seq 7 a 8 não estão mais guardados'));
  assert.ok(h.includes('Mais antigos descartados: o seq 11 não está mais guardado'));
  assert.ok(h.includes('Mais antigos descartados: o seq 13 não está mais guardado'));
  assert.ok(h.indexOf('seq 1 a 3') < h.indexOf('data-seq="4"') && h.indexOf('seq 7 a 8') < h.indexOf('data-seq="9"'), 'each where it came');
  assert.ok(draw(w, EN).includes('Older ones dropped: seq 1 to 3 are no longer kept'));
  // A chosen session keeps every marker.
  w.sess = '1';
  assert.equal(draw(w).split('class="wgap"').length - 1, 4);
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
    [PT, 'O shipmaster instalado ainda não tem shipmaster watch.'],
    [EN, 'The installed shipmaster has no shipmaster watch yet.'],
  ])) {
    const h = draw(w, i);
    assert.ok(h.includes('data-empty="unsupported"') && h.includes(text), h);
    assert.doesNotMatch(h, /class="attention|class="card refusal|orq: usage/);
  }
  // A usage document from an orq that has watch is a failed read: reading goes on.
  const doc = createWatch('orq', '117');
  await pollWatch(doc, backend([{ kind: 'usage', refusal: { code: 'usage', by: 'orq', what: 'usage', args: {} }, text: 'orq: usage: orq watch …' }]).read);
  assert.equal(doc.phase, 'error');
  await pollWatch(doc, backend([W.live]).read);
  assert.equal(doc.phase, 'ok');
});

test('a failed read keeps what is held, marked stale; a failed first read says so in a line; busy changes nothing', async () => {
  const w = await polled([[page([start(1), ev(2)], [S(1)], { live: true })]]);
  await pollWatch(w, backend([{ kind: 'timeout', detail: 'orq watch took 20 s' }]).read);
  assert.equal(w.phase, 'ok');
  assert.equal(w.held.length, 2);
  assert.ok(draw(w).includes('data-stale-watch'));
  await pollWatch(w, backend([page([ev(3)], [S(1)], { live: true })]).read);
  assert.ok(!draw(w).includes('data-stale-watch'), 'a good read clears it');
  const first = createWatch('orq', '117');
  await pollWatch(first, backend([{ kind: 'spawn_failed', detail: 'no orq' }]).read);
  assert.equal(first.phase, 'error');
  assert.ok(draw(first).includes('data-empty="failed"') && !draw(first).includes('class="attention'));
  const busy = await polled([[W.live]]);
  const before = known(busy);
  await pollWatch(busy, backend([{ kind: 'busy' }]).read);
  assert.equal(known(busy), before);
});

test("a session's state comes from sessions[] only, never from the events held; a state the app does not know reads as unknown", async () => {
  // No session_end held, sessions[] says ended: ended ("terminou", no result read).
  const a = await polled([[page([start(1), ev(2)], [S(1, 'red', 'ended')])]]);
  assert.deepEqual(shown(a), ['1:ended']);
  a.sess = '1';
  assert.ok(draw(a).includes('data-sess-state="ended"') && draw(a).includes('>terminou<'), draw(a));
  // A held session_end, sessions[] says running: running.
  const b = await polled([[page([start(1), end(2)], [S(1, 'red', 'running')], { live: true })]]);
  assert.deepEqual(shown(b), ['1:running']);
  // Two sessions, the earlier one with no end and unknown while a run holds the lock.
  const c = await polled([
    [
      page(
        [start(1, 'draft', 1, { model: null }), start(2, 'red', 2), ev(3, 'message', 'x', { session: 2 })],
        [S(1, 'draft', 'unknown', null), S(2, 'red', 'running')],
        { live: true },
      ),
    ],
  ]);
  assert.deepEqual(shown(c), ['1:unknown', '2:running']);
  c.sess = '1';
  assert.ok(draw(c).includes('data-sess-state="unknown"') && draw(c).includes('>desconhecido<'));
  // An unknown state value.
  const d = await polled([[page([start(1)], [S(1, 'red', 'paused')], { live: true })]]);
  assert.deepEqual(shown(d), ['1:unknown']);
  assert.equal(hasRunning(W.live), true);
  assert.equal(hasRunning(W.dead), false);
  assert.equal(hasRunning(W['no-run']), false);
});

test("orq's paged golden: sessions[] says ended for an end the page does not hold; the state shows at once, its result once the end is read", async () => {
  const w = createWatch('orq', '117');
  const after = page([ev(4, 'message', 'draft note', { role: 'draft', session: 2, model: null }), end(5, 'red', 1, 'ok')], W.paged.sessions, { live: false });
  const b = backend([W.paged, after]);
  let n = 0;
  await pollWatch(w, async (c, l) => (n++ === 0 ? b.read(c, l) : { kind: 'busy' }));
  assert.deepEqual(shown(w), ['1:ended', '2:confirming']);
  assert.equal(w.polls, 1, 'the page read before the busy one counts');
  w.sess = '1';
  assert.ok(draw(w).includes('data-sess-state="ended" title="O session_end dela foi lido.">terminou</span>'), draw(w));
  await pollWatch(w, b.read);
  assert.equal(sessionsOf(w)[0].result, 'ok');
  assert.ok(draw(w).includes('>ok</span>') && draw(w).includes('data-ok-note'));
});

test('a session that leaves sessions[] keeps its last state, running turning unknown, marked "saiu da lista do orq"; never ended without a result', async () => {
  const w = await polled([[page([start(1), ev(2), start(3, 'green', 2)], [S(1, 'red', 'ended'), S(2, 'green', 'running')], { live: true })]]);
  await pollWatch(w, backend([page([], [], { next: '3' })]).read);
  assert.deepEqual(shown(w), ['1:ended', '2:unknown']);
  assert.ok(sessionsOf(w).every((s) => s.gone));
  await pollWatch(w, backend([page([], [], { next: '3' })]).read);
  await pollWatch(w, backend([page([], [], { next: '3' })]).read);
  assert.deepEqual(shown(w), ['1:ended', '2:unknown'], 'reads with live false change nothing for a session that left');
  assert.ok(draw(w).includes('o shipmaster não lista nenhuma sessão agora'));
  w.sess = '2';
  const h = draw(w);
  assert.ok(h.includes('data-gone') && h.includes('saiu da lista do shipmaster (retenção); fica o último estado lido'), h);
  assert.ok(!h.includes('terminou sem resultado'));
});

test('one more read after live turns false, counted per session: confirming, then "terminou sem resultado"; no state says it died or failed', async () => {
  const w = await polled([[W.dead]]);
  assert.deepEqual(shown(w), ['1:confirming']);
  let h = draw(w);
  assert.ok(h.includes('data-tail="confirming"') && h.includes('RED · sessão 1: sem fim e live false. Lendo mais uma vez antes de dizer como terminou.'), h);
  assert.ok(h.includes('lendo mais uma vez para fechar o estado das sessões'));
  assert.ok(h.includes('class="sdot confirming"'));
  // A second session first seen on the second read with live false starts its own count there.
  await pollWatch(w, backend([page([start(4, 'draft', 2, { model: null })], [S(1, 'red', 'unknown'), S(2, 'draft', 'unknown', null)])]).read);
  assert.deepEqual(shown(w), ['1:noresult', '2:confirming']);
  h = draw(w);
  assert.ok(h.includes('<b>RED · sessão 1: terminou sem resultado.</b> O shipmaster não guarda o fim dela.'), h);
  w.sess = '1';
  h = draw(w);
  assert.ok(h.includes('data-sess-state="noresult"') && h.includes('<b>Terminou sem resultado.</b>'), h);
  assert.doesNotMatch(h + draw(w, EN), /morta|parou|stopped|class="badge crit" data-sess-state/);
  await pollWatch(w, backend([page([], [S(1, 'red', 'unknown'), S(2, 'draft', 'unknown', null)], { next: '4' })]).read);
  assert.deepEqual(shown(w), ['1:noresult', '2:noresult']);
  // A run that takes the lock again: unknown while live, and the count starts over.
  await pollWatch(w, backend([page([], [S(1, 'red', 'unknown'), S(2, 'draft', 'unknown', null)], { next: '4', live: true })]).read);
  assert.deepEqual(shown(w), ['1:unknown', '2:unknown']);
  await pollWatch(w, backend([page([], [S(1, 'red', 'unknown'), S(2, 'draft', 'unknown', null)], { next: '4' })]).read);
  assert.deepEqual(shown(w), ['1:confirming', '2:confirming']);
  // While catching up (more pages left), nothing is counted.
  const c = await polled([[W.dead]]);
  let n = 3;
  const endless = async () => ok(page([ev(++n)], [S(1, 'red', 'unknown')], { more: true }));
  await pollWatch(c, endless);
  assert.deepEqual(shown(c), ['1:confirming']);
});

test('the live indicator has three states, and what the live region says', async () => {
  const on = await polled([[W.live]]);
  const idle = await polled([[{ ...W.finished, live: true }]]);
  const off = await polled([[W.finished]]);
  assert.ok(draw(on).includes('data-live="on"') && draw(on).includes('RED (claude) rodando'), draw(on));
  assert.ok(draw(idle).includes('data-live="idle"') && draw(idle).includes('>Run vivo<'));
  assert.ok(draw(off).includes('data-live="off"') && draw(off).includes('>Sem run<'));
  assert.ok(draw(on, EN).includes('>Live<') && draw(idle, EN).includes('>Run alive<') && draw(off, EN).includes('>No run<'));
  assert.equal(liveSay(PT, on, 'SM-117'), 'Ao vivo de SM-117: RED rodando.');
  assert.equal(liveSay(PT, idle, 'SM-117'), 'Ao vivo de SM-117: run vivo, sem sessão em curso agora.');
  const dead = await polled([[W.dead], [page([], [S(1, 'red', 'unknown')], { next: '3' })]]);
  assert.equal(liveSay(PT, dead, 'SM-117'), 'Ao vivo de SM-117: sem run. RED: terminou sem resultado.');
  assert.equal(liveSay(EN, off, 'SM-117'), 'Live for SM-117: no run.');
});

test('empty states: no session yet, and a run that started with no agent session yet', async () => {
  const none = await polled([[W['no-run']]]);
  assert.ok(draw(none).includes('data-empty="none"') && draw(none).includes('Nenhuma sessão ainda.'));
  const started = await polled([[{ ...W['no-run'], live: true }]]);
  assert.ok(draw(started).includes('data-empty="started"') && draw(started).includes('O run começou, mas nenhuma sessão de agente ainda.'));
  assert.ok(draw(createWatch('orq', '117')).includes('Lendo shipmaster watch'), 'before the first answer');
});

test('event rows: the role and sN in Todas, #seq, time, the kind in words; cut, tool ok/failed, text toggle, unknown kind as written', async () => {
  const w = await polled([[W.finished]]);
  const h = draw(w);
  assert.ok(h.includes('<span class="wseq mono">#2</span>'));
  assert.ok(h.includes('<span class="wkind">mensagem</span><span class="wrole">RED <span class="muted">s1</span></span>'), h);
  assert.ok(h.includes('<b>RED</b><span class="muted small" title="sessão 1">s1</span> começou · claude · claude-opus-5-5'), h);
  assert.ok(h.includes('<b>RED</b><span class="muted small" title="sessão 1">s1</span> terminou: <span class="badge good" data-end="ok">ok</span>'), h);
  assert.ok(h.includes('Bash: cargo test -p orq-core --test gate_echo <span class="badge good" data-tool-end="ok">ok</span>'));
  assert.ok(
    h.includes(
      '<details data-key="wtext-5"><summary class="small" data-key="wtext-s-5">texto</summary><pre class="wtext">The RED is committed.</pre></details>',
    ),
    h,
  );
  assert.ok(!h.includes('wtext-2'), 'a text equal to its summary has no toggle');
  assert.ok(draw(await polled([[W.live]])).includes('data-tool-end="failed">falhou</span>'));
  const odd = await polled([
    [
      page(
        [
          start(1, 'review', 1, { model: null }),
          ev(2, 'thinking', 'hmm', { role: 'review' }),
          ev(3, 'message', 'long', { truncated: true, text: 'long text', role: 'review' }),
          end(4, 'review', 1, 'timed_out'),
        ],
        [S(1, 'review', 'ended', null)],
      ),
    ],
  ]);
  const o = draw(odd);
  assert.ok(o.includes('<span class="wkind">thinking</span>'), 'an unknown kind as orq wrote it');
  assert.ok(o.includes('data-cut') && o.includes('>cortado<'));
  assert.ok(o.includes('<span class="muted">modelo não informado</span>'));
  assert.ok(o.includes('data-end="timed_out">timed_out</span>'), 'an unknown result as written');
  odd.sess = '1';
  assert.ok(draw(odd).includes('>timed_out<'));
  assert.ok(draw(odd, EN).includes('>model not given<'));
  assert.deepEqual(toolEnd('Bash: x: ok'), { head: 'Bash: x', end: 'ok' });
  assert.equal(toolEnd('Bash: x'), null);
});

test('session tabs: All plus the last ones by session; the header shows session, phase, agent, model, start and state; ok gets its note', async () => {
  const events = [
    start(1),
    end(2, 'red', 1, 'failed'),
    start(3, 'fix', 2),
    end(4, 'fix', 2, 'refused'),
    start(5, 'green', 3, { model: null }),
    end(6, 'green', 3, 'interrupted'),
    start(7, 'fix', 4),
    ev(8, 'message', 'x', { role: 'fix', session: 4 }),
    start(9, 'fix', 5),
    end(10, 'fix', 5, 'ok'),
    start(11, 'fix', 6),
  ];
  const ss = [S(1, 'red', 'ended'), S(2, 'fix', 'ended'), S(3, 'green', 'ended', null), S(4, 'fix', 'unknown'), S(5, 'fix', 'ended'), S(6, 'fix', 'running')];
  const w = await polled([[page(events, ss, { live: true })]]);
  const h = draw(w);
  const tabs = [...h.matchAll(/data-act="watch-sess" data-v="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['all', '2', '3', '4', '5', '6'], 'All and the last ' + WATCH_TABS);
  assert.ok(h.includes('as 5 últimas de 6; o shipmaster lista 6 sessões (guarda as 3 últimas)'), h);
  w.sess = '3';
  const g = draw(w);
  assert.ok(g.includes('<dt>Sessão</dt><dd>3 <span class="small muted mono">3-green.jsonl</span></dd>'), g);
  assert.ok(g.includes('<dt>Fase</dt><dd>GREEN</dd>') && g.includes('<dt>Modelo</dt><dd><span class="muted">modelo não informado</span></dd>'));
  assert.ok(g.includes('data-sess-state="ended" title="O session_end dela foi lido.">interrompida</span>'), g);
  assert.ok(g.includes('data-seq="5"') && g.includes('data-seq="6"') && !g.includes('data-seq="7"'), 'only its events');
  w.sess = '2';
  assert.ok(draw(w).includes('>recusou</span>'));
  w.sess = '5';
  assert.ok(draw(w).includes('data-ok-note') && draw(w).includes('ok diz como a sessão saiu (exit 0)'));
  w.sess = '6';
  assert.ok(draw(w).includes('data-sess-state="running"') && !draw(w).includes('data-ok-note'));
  w.sess = '99';
  markSeen(w);
  assert.equal(w.sess, 'all');
});

test('the 400-row window of Todas stays put while the person is scrolled up, and resets on a tab change or a restart', async () => {
  const many = Array.from({ length: WATCH_SHOW + 10 }, (_, k) => ev(k + 1));
  const w = await polled([[page(many, [S(1)], { live: true })]]);
  markSeen(w);
  assert.equal(w.trimStart, 10);
  w.follow = false;
  await pollWatch(w, backend([page([ev(411), ev(412)], [S(1)], { live: true })]).read);
  markSeen(w);
  assert.equal(w.trimStart, 10, 'stays put');
  assert.ok(draw(w).includes('data-hidden="10"'));
  w.follow = true;
  markSeen(w);
  assert.equal(w.trimStart, 12);
  // A restart sets it back.
  w.follow = false;
  await pollWatch(w, backend([page([ev(1)], [S(1)], { live: true })]).read);
  assert.equal(w.trimStart, null);
  markSeen(w);
  assert.equal(w.trimStart, 0);
});

test('following the end: new events count as unseen only while the person scrolled away', async () => {
  const w = await polled([[page([start(1), ev(2)], [S(1)], { live: true })]]);
  markSeen(w);
  assert.equal(w.unseen, 0);
  w.follow = false;
  await pollWatch(w, backend([page([ev(3), ev(4)], [S(1)], { live: true })]).read);
  markSeen(w);
  assert.equal(w.unseen, 2);
  assert.ok(draw(w).includes('Ir para o fim (2 novos)'));
  w.follow = true;
  markSeen(w);
  assert.equal(w.unseen, 0);
});

test('hostile event text is escaped and never reaches the markup', async () => {
  const x = '<img src=x onerror=alert(1)>';
  const w = await polled([
    [page([start(1, 'red', 1, { agent: x, model: x }), ev(2, x, x, { text: x + '!', role: x })], [{ agent: x, model: x, role: x, session: 1, state: x }])],
  ]);
  const h = draw(w) + draw(w, EN);
  w.sess = '1';
  const g = draw(w);
  assert.ok(!(h + g).includes('<img'), h);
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
const USAGE = { kind: 'usage', refusal: null, text: fxText('orq-watch/usage-0.44.0.stderr.txt') };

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
  /** The panel's reads (the card hints read one event). */
  const panel = () => watches.filter((a) => a.limit === WATCH_LIMIT);
  return { win, app, $, watches, panel };
}

test('a running card gets "ao vivo" only when its sessions[] has a running session; it opens the panel on Ao vivo, under the title', async () => {
  const b = await boot(() => ok(W.live));
  assert.deepEqual(b.watches[0], { queue: '/q.toml', project: E.project, item: E.item, after: '0', limit: 1 }, 'one small page per running card');
  const hint = b.$('[data-entry="' + KEY + '"] .livehint');
  assert.ok(hint, 'the hint');
  assert.equal(hint.getAttribute('aria-hidden'), 'true');
  hint.click();
  await settle();
  const d = b.$('.drawer');
  const kids = [...d.children].map((x) => x.tagName.toLowerCase() + (x.id ? '#' + x.id : ''));
  assert.deepEqual(kids.slice(0, 3), ['div', 'section#watch-sec', 'dl'], 'under the title, before the fields');
  assert.equal(b.win.document.activeElement, b.$('#watch-sec'), 'the focus on the section');
  assert.deepEqual(b.panel()[0], { queue: '/q.toml', project: E.project, item: E.item, after: '0', limit: WATCH_LIMIT });
  assert.equal(b.$('#wlive').textContent, 'Ao vivo de ' + E.project + ' ' + E.item + ': RED rodando.');
  // "Ler de novo" reads now, after the last next.
  /** @type {HTMLElement} */ (b.$('[data-act="watch-read"]')).click();
  await settle();
  assert.equal(b.panel()[1].after, '4');
  /** @type {HTMLElement} */ (b.$('[data-act="detail-close"]')).click();
  await settle();
  const m = b.panel().length;
  await b.app.watchTick();
  await settle();
  assert.equal(b.panel().length, m, 'closing stops the reads');
  assert.equal(b.$('#wlive').textContent, '');
});

test('no "ao vivo" on a running card whose sessions[] has no running session, nor on any card with an orq without watch', async () => {
  const dead = await boot(() => ok(W.dead));
  assert.ok(dead.watches.length > 0 && dead.watches.every((a) => a.limit === 1), 'only the hint reads');
  assert.equal(dead.$('[data-entry="' + KEY + '"] .livehint'), null);
  const old = await boot(() => USAGE);
  assert.equal(old.$('[data-entry="' + KEY + '"] .livehint'), null);
  const n = old.watches.length;
  await old.app.cycle();
  await settle();
  assert.equal(old.watches.length, n, 'the hints are not read again');
});

test('a card that does not run: its panel shows Ao vivo after the fields; an orq without watch is read once, quietly', async () => {
  const b = await boot(() => USAGE, STATUS);
  /** @type {HTMLElement} */ (b.$('[data-act="detail"][data-v="' + KEY + '"]')).click();
  await settle();
  const d = b.$('.drawer');
  const kids = [...d.children].map((x) => x.tagName.toLowerCase() + (x.id ? '#' + x.id : ''));
  assert.deepEqual(kids.slice(-2), ['dl', 'section#watch-sec'], 'after the fields');
  assert.equal(b.$('#watch-sec').getAttribute('data-watch'), 'unsupported');
  assert.equal(b.$('.drawer .attention'), null, 'no error banner');
  assert.equal(b.win.document.activeElement, b.$('[data-act="detail-close"]'), 'focus on close, kept across the redraw');
  const n = b.watches.length;
  await b.app.watchTick();
  await settle();
  assert.equal(b.watches.length, n, 'not read again');
});

test('opening another card while a read is in flight: that card is read once the first read ends', async () => {
  /** @type {((v: any) => void)[]} */
  const held = [];
  const b = await boot((a) => (a.limit === 1 ? ok(W.live) : new Promise((r) => held.push(r))));
  /** @type {HTMLElement} */ (b.$('[data-entry="' + KEY + '"] .livehint')).click();
  await settle();
  assert.equal(b.panel().length, 1);
  /** @type {HTMLElement} */ (b.$('[data-act="detail-close"]')).click();
  await settle();
  const other = RUN.entries.find((/** @type {any} */ e) => e.project + '/' + e.item !== KEY);
  /** @type {HTMLElement} */ (b.$('[data-act="detail"][data-v="' + other.project + '/' + other.item + '"]')).click();
  await settle();
  assert.equal(b.panel().length, 1, 'one read at a time');
  held[0](ok(W.live));
  await settle();
  assert.equal(b.panel().length, 2, 'the new card got its read');
  assert.equal(b.panel()[1].item, other.item);
  assert.equal(b.panel()[1].after, '0', 'from the start, not the old cursor');
  held[1](ok(W['no-run']));
  await settle();
  assert.equal(b.$('#watch-sec').getAttribute('data-watch'), 'ok');
});

test('opening another queue closes the panel and drops its events and hints', async () => {
  const b = await boot(() => ok(W.live));
  assert.ok(b.app.ui.liveHints.has(KEY));
  /** @type {HTMLElement} */ (b.$('[data-entry="' + KEY + '"] .livehint')).click();
  await settle();
  assert.ok(b.app.ui.watch);
  await b.app.openQueue('/other.toml');
  assert.equal(b.app.ui.watch, null);
  assert.equal(b.app.ui.detail, null);
  assert.equal(b.app.ui.liveHints.has(KEY), false);
});

test('the session tabs keep the focus across the redraws of each read', async () => {
  const b = await boot(() =>
    ok(page([start(1), ev(2), start(3, 'draft', 2, { model: null })], [S(1, 'red', 'running'), S(2, 'draft', 'running', null)], { live: true })),
  );
  /** @type {HTMLElement} */ (b.$('[data-entry="' + KEY + '"] .livehint')).click();
  await settle();
  const tab = /** @type {HTMLElement} */ (b.$('[data-act="watch-sess"][data-v="2"]'));
  tab.focus();
  tab.click();
  await settle();
  assert.equal(b.$('dl[data-session]').getAttribute('data-session'), '2');
  await b.app.watchTick();
  await settle();
  assert.equal(b.win.document.activeElement && b.win.document.activeElement.getAttribute('data-key'), 'wsess-2', 'the focus survives a read');
  /** @type {HTMLElement} */ (b.$('[data-act="watch-sess"][data-v="all"]')).click();
  await settle();
  assert.equal(b.$('dl[data-session]'), null);
});
