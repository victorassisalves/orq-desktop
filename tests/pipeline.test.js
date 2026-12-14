// @ts-check
// The development phases on the Board, as the prototype took them (README "2026-12-13, fases no
// Quadro"): one step list and one stage→step mapping (pipeline.js), the track on each card that
// has a phase, the "Por fase" columns, the "Colunas" toggle kept like the language, and the CSS
// (a class per step, never inline style; contrast on --surface; the pulse only with motion).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { str } from '../src/js/html.js';
import { STAGES } from '../src/js/ui.js';
import { isActive, emptyFilter } from '../src/js/filters.js';
import {
  PIPELINE_STEPS,
  STEP_INFO,
  PHASE_COLUMNS,
  pipelineStep,
  pipeOf,
  pipeTrack,
  pipeSentence,
  phaseColumnOf,
  boardByOf,
  mergeYou,
  boardEntry,
} from '../src/js/pipeline.js';
import { chips } from '../src/js/screens/fbar.js';
import { SCREENS, STATUS, STATUS_LOJA, PT, EN, ctx, clone } from './helpers.js';

const flat = (/** @type {string} */ h) => h.replace(/\s+>/g, '>').replace(/>\s+</g, '><').replace(/\s+/g, ' ');
const row = (/** @type {string} */ phase, kind = 'start', result = /** @type {string | null} */ (null)) => ({
  phase,
  attempt: 1,
  kind,
  result,
  at: '2026-12-13T10:00:00.000Z',
});

test('the one mapping: each stage to its step; fix and pr are REVIEW; none has no step', () => {
  assert.deepEqual([...PIPELINE_STEPS], ['SPEC', 'RED', 'GREEN', 'REVIEW', 'MERGE']);
  const want = { spec: 'SPEC', red: 'RED', green: 'GREEN', fix: 'REVIEW', pr: 'REVIEW', merge_wait: 'MERGE', none: null };
  for (const s of STAGES) assert.equal(pipelineStep(s), /** @type {any} */ (want)[s], s);
  assert.equal(pipelineStep('review'), null, 'a stage orq does not have');
  // Every step (FIX too, for when it becomes one) has a class with its colour and a label in both languages.
  const css = readFileSync(new URL('../src/css/app.css', import.meta.url), 'utf8');
  for (const [s, info] of Object.entries(STEP_INFO)) {
    assert.match(css, new RegExp('\\.' + info.cls + '\\{--c:var\\(--phase-[a-z-]+\\);--cs:var\\(--phase-[a-z-]+-soft\\)\\}'), s);
    assert.equal(PT.t(info.key), s, 'pt ' + s);
    assert.equal(EN.t(info.key), s, 'en ' + s);
  }
  assert.match(css, /\.board\.cols-8\{/, 'room for FIX as a column');
  assert.deepEqual(PHASE_COLUMNS, ['queue', 'SPEC', 'RED', 'GREEN', 'REVIEW', 'MERGE', 'done']);
  assert.equal(boardByOf('phase'), 'phase');
  for (const v of ['state', '', null, undefined, 'Phase', 3, {}]) assert.equal(boardByOf(v), 'state', String(v));
});

test('where a card is: running, waiting for you (merge_wait, ok_end), paused, done, never ran', () => {
  const at = (/** @type {any} */ e, /** @type {any} */ r, step = null) => {
    const p = pipeOf(PT, e, r, step);
    return p && [p.step, p.mode, p.why, p.spec];
  };
  assert.deepEqual(at({ state: 'running' }, row('red')), ['RED', 'run', '', 'skip']);
  assert.deepEqual(at({ state: 'running' }, row('draft')), ['SPEC', 'run', '', 'here'], 'the draft is SPEC itself');
  assert.deepEqual(at({ state: 'running' }, row('green', 'end', 'ok')), ['REVIEW', 'run', '', 'skip'], 'PR and CI');
  assert.deepEqual(at({ state: 'running' }, row('fix')), ['REVIEW', 'run', '', 'skip']);
  assert.deepEqual(at({ state: 'running' }, row('green'), 'merge_wait'), ['MERGE', 'run', '', 'skip'], 'step wins');
  // Waiting for you: the reason, said once; with no reason, a result that is not ok.
  assert.deepEqual(at({ state: 'waits_for_person', reason: 'refused' }, row('red', 'end', 'refused')), ['RED', 'stop', 'sessão recusou', 'skip']);
  assert.deepEqual(at({ state: 'waits_for_person' }, row('green', 'end', 'failed')), ['GREEN', 'stop', 'falhou', 'skip']);
  // A merge that waits for you is not a stop: mode `you`, no crit.
  assert.deepEqual(at({ state: 'waits_for_person', reason: 'merge_wait' }, row('green', 'end', 'ok')), ['MERGE', 'you', '', 'skip']);
  assert.deepEqual(at({ state: 'waits_for_person', reason: 'ok_end' }, row('green', 'end', 'ok')), ['REVIEW', 'stop', PT.label('reason', 'ok_end'), 'skip']);
  assert.deepEqual(at({ state: 'can_start' }, row('red', 'end', 'failed')), ['RED', 'idle', '', 'skip'], 'a phase, not running: idle');
  const done = pipeOf(PT, { state: 'done' }, row('green', 'end', 'ok'));
  assert.deepEqual(done && [done.at, done.mode, done.step, done.spec], [5, 'done', null, 'skip']);
  // Never ran: no track, "Na fila" by phase; waiting for you with no row too.
  for (const e of [{ state: 'can_start' }, { state: 'waits', reason: 'area_held' }, { state: 'waits_for_person', reason: 'refused' }]) {
    assert.equal(pipeOf(PT, e, null), null, JSON.stringify(e));
    assert.equal(phaseColumnOf(PT, e, null, null), 'queue');
  }
  assert.equal(phaseColumnOf(PT, { state: 'done' }, null, null), 'done');
  assert.equal(phaseColumnOf(PT, { state: 'running' }, row('fix'), null), 'REVIEW');
});

test('the track: labelled steps, the sentence in aria-label, the "parou no…" line once; nothing for no phase', () => {
  const draw = (/** @type {any} */ i, /** @type {any} */ e, /** @type {any} */ r) => flat(str(pipeTrack(i, pipeOf(i, e, r))));
  const run = draw(PT, { state: 'running' }, row('green'));
  assert.equal(
    [...run.matchAll(/data-step="([A-Z]+)" data-step-state="([a-z]+)"/g)].map((m) => m[1] + ':' + m[2]).join(' '),
    'SPEC:skip RED:done GREEN:run REVIEW:todo MERGE:todo',
  );
  assert.match(run, /role="img" aria-label="Fases: SPEC sem rascunho visto, RED feito, GREEN em curso, REVIEW e MERGE por fazer"/);
  for (const s of PIPELINE_STEPS) assert.match(run, new RegExp('aria-hidden="true">' + s + '</span>'), 'label ' + s);
  assert.doesNotMatch(run, /style=/, 'the CSP refuses inline styles');
  assert.doesNotMatch(run, /pipe-why/);
  const en = draw(EN, { state: 'running' }, row('green'));
  assert.match(en, /aria-label="Phases: SPEC: no draft seen, RED done, GREEN running, REVIEW and MERGE to do"/);
  const stop = draw(PT, { state: 'waits_for_person', reason: 'refused' }, row('red', 'end', 'refused'));
  assert.match(stop, /data-step="RED" data-step-state="stop"/);
  assert.match(stop, /aria-label="Fases: SPEC sem rascunho visto, RED parou, GREEN, REVIEW e MERGE por fazer"/);
  assert.match(stop, /data-pipe-why data-reason>parou no RED: sessão recusou</);
  assert.equal((stop.match(/sessão recusou/g) || []).length, 1, 'the reason once, visible');
  assert.match(draw(EN, { state: 'waits_for_person', reason: 'refused' }, row('red', 'end', 'refused')), /stopped at RED: session refused/);
  const done = draw(PT, { state: 'done' }, row('green', 'end', 'ok'));
  assert.equal([...done.matchAll(/data-step-state="([a-z]+)"/g)].map((m) => m[1]).join(' '), 'skip done done done done');
  assert.match(done, /aria-label="Fases: SPEC sem rascunho visto, RED feito, GREEN feito, REVIEW feito, MERGE feito"/);
  const spec = draw(PT, { state: 'running' }, row('draft'));
  assert.match(spec, /aria-label="Fases: SPEC em curso, RED, GREEN, REVIEW e MERGE por fazer"/);
  assert.equal(draw(PT, { state: 'can_start' }, null), '');
  assert.equal(
    pipeSentence(PT, /** @type {any} */ (pipeOf(PT, { state: 'can_start' }, row('red', 'end', 'failed')))),
    'Fases: SPEC sem rascunho visto, RED parado, GREEN, REVIEW e MERGE por fazer',
  );
});

test('hostile rows and odd entries never break the track or the columns', () => {
  const odd = [
    null,
    1,
    'x',
    [],
    { phase: 7 },
    { phase: 'red', kind: ['end'], result: { a: 1 } },
    { phase: '<b>' },
    { phase: 'green', kind: 'end', result: '<i>x</i>' },
  ];
  for (const r of odd)
    for (const e of [{ state: 'running' }, { state: 'waits_for_person', reason: '<s>' }, { state: 'done' }, { state: 42 }, {}]) {
      const p = pipeOf(PT, /** @type {any} */ (e), /** @type {any} */ (r), '<step>');
      const h = str(pipeTrack(PT, p));
      assert.doesNotMatch(h, /<(b|i|s)>/, JSON.stringify([e, r]));
      assert.ok(PHASE_COLUMNS.includes(phaseColumnOf(PT, /** @type {any} */ (e), /** @type {any} */ (r), null)));
    }
});

// ---- A merge that waits for you leaves Running (Victor: "não faz sentido estar em running com a tag merge").
const P = (/** @type {any[]} */ ...entries) => ({ count: entries.length, entries });
const pend = (/** @type {Record<string, unknown>} */ over = {}) => ({
  project: 'loja',
  item: '123',
  action: 'merge',
  reason: 'merge_wait',
  held: false,
  ...over,
});

test('mergeYou: running + its pending merge (not held) moves to Espera você; anything else stays as orq says', () => {
  const run = { project: 'loja', item: '123', list: 'now', state: 'running', reason: null };
  assert.equal(mergeYou(P(pend()), run), true);
  assert.deepEqual(boardEntry(P(pend()), run), { ...run, state: 'waits_for_person', reason: 'merge_wait', runAlive: true });
  assert.equal(mergeYou(P(pend({ held: undefined })), run), true, 'no held field: not held');
  // Stays as orq gives it:
  const same = /** @type {[string, unknown, any][]} */ ([
    ['held', P(pend({ held: true })), run],
    ['no pending', null, run],
    ['pending failed (undefined)', undefined, run],
    ['pending without entries', {}, run],
    ['garbage pending', 'x', run],
    ['other action', P(pend({ action: 'rerun' })), run],
    ['other item', P(pend({ item: '124' })), run],
    ['other project', P(pend({ project: 'orq' })), run],
    ['not running', P(pend()), { ...run, state: 'can_start' }],
    ['already waits_for_person', P(pend()), { ...run, state: 'waits_for_person', reason: 'merge_wait' }],
  ]);
  for (const [why, p, e] of same) {
    assert.equal(mergeYou(p, e), false, why);
    assert.equal(boardEntry(p, e), e, why);
  }
  assert.equal(mergeYou(P(null, 3, pend({ held: true }), pend()), run), true, 'odd entries are skipped');
});

test('the you mode: dashed MERGE in its colour, "espera o seu merge" (+ the run still waiting), said once', () => {
  const e = { state: 'waits_for_person', reason: 'merge_wait' };
  const draw = (/** @type {any} */ i, /** @type {any} */ x) => flat(str(pipeTrack(i, pipeOf(i, x, row('green', 'end', 'ok')))));
  const alive = draw(PT, { ...e, runAlive: true });
  assert.match(alive, /data-pipe-mode="you"/);
  assert.match(alive, /data-step="MERGE" data-step-state="you"/);
  assert.match(alive, /class="ps ps-you st-merge"/);
  assert.match(alive, /aria-label="Fases: SPEC sem rascunho visto, RED feito, GREEN feito, REVIEW feito, MERGE espera o seu merge"/);
  assert.match(
    alive,
    /<div class="small pipe-you" data-pipe-you data-reason> ?espera o seu merge<span class="muted" data-run-alive> · o shipmaster run segue esperando<\/span><\/div>/,
  );
  assert.doesNotMatch(alive, /pipe-why|ps-stop|parou/, 'not a stop');
  const ended = draw(PT, e);
  assert.match(ended, /data-pipe-you data-reason> ?espera o seu merge ?<\/div>/);
  assert.doesNotMatch(ended, /data-run-alive/);
  assert.match(
    draw(EN, { ...e, runAlive: true }),
    /MERGE waits for your merge.*waits for your merge<span class="muted" data-run-alive> · shipmaster run keeps waiting/,
  );
});

test('the Board: the live merge wait sits in Espera você (and the banner), MERGE by phase; held or no pending keep it in Running', () => {
  const s = clone(STATUS_LOJA);
  const p = s.projects[0];
  p.items = [{ ...clone(p.items[0]), id: '123', last_row: row('green', 'end', 'ok'), step: 'merge_wait' }];
  s.entries = [{ ...clone(s.entries[0]), project: p.name, item: '123', list: 'now', state: 'running', reason: null }];
  const draw = (/** @type {unknown} */ pending, by = 'state') => flat(str(SCREENS.board.render(ctx({ status: s, pending, boardBy: by }))));
  const colOf = (/** @type {string} */ h) => {
    const cols = [...h.slice(0, h.indexOf('data-entry="loja/123"')).matchAll(/data-col="([^"]+)"/g)];
    return cols[cols.length - 1][1];
  };
  const you = draw(P(pend()));
  assert.equal(colOf(you), 'waits_for_person');
  assert.match(you, /data-attention="person"><b>1 item espera você/);
  assert.match(you, /data-pipe-you data-reason> ?espera o seu merge<span class="muted" data-run-alive>/);
  assert.doesNotMatch(you, /muted mt4" data-reason/, 'the reason line is not repeated');
  assert.equal(colOf(draw(P(pend()), 'phase')), 'MERGE');
  for (const [why, pending] of /** @type {[string, unknown][]} */ ([
    ['held', P(pend({ held: true }))],
    ['no pending', null],
    ['pending with no entry for it', P()],
  ])) {
    const h = draw(pending);
    assert.equal(colOf(h), 'running', why);
    assert.doesNotMatch(h, /data-attention="person"/, why);
    assert.match(h, /data-pipe-mode="run"/, why);
  }
});

/** A Now queue with one entry per place on the track, plus one that never ran and one done. */
function phases() {
  const s = clone(STATUS_LOJA);
  const p = s.projects[0];
  const base = p.items[0];
  const cases = /** @type {[string, string, string | null, any][]} */ ([
    ['901', 'waits_for_person', 'refused', row('red', 'end', 'refused')],
    ['902', 'waits_for_person', 'ok_end', row('green', 'end', 'ok')],
    ['903', 'waits', 'area_held', null],
    ['904', 'running', null, row('draft')],
    ['905', 'running', null, row('green')],
    ['906', 'waits_for_person', 'merge_wait', row('green', 'end', 'ok')],
    ['907', 'done', null, row('green', 'end', 'ok')],
  ]);
  p.items = cases.map(([id, , , r]) => ({ ...clone(base), id, last_row: r }));
  s.entries = cases.map(([id, state, reason]) => ({ ...clone(s.entries[0]), project: p.name, item: id, list: 'now', state, reason }));
  return s;
}

test('Por fase: Na fila, one column per step, Concluído; the crit stripe; filters and limits still apply', () => {
  const s = phases();
  const h = flat(str(SCREENS.board.render(ctx({ status: s, boardBy: 'phase' }))));
  assert.match(h, /class="board cols-7 byphase" data-board-by="phase"/);
  assert.deepEqual(
    [...h.matchAll(/data-col="([^"]+)"/g)].map((m) => m[1]),
    PHASE_COLUMNS,
  );
  const colOf = (/** @type {string} */ id) => {
    const at = h.indexOf('data-entry="loja/' + id + '"');
    const cols = [...h.slice(0, at).matchAll(/data-col="([^"]+)"/g)];
    return cols[cols.length - 1][1];
  };
  assert.deepEqual(['901', '902', '903', '904', '905', '906', '907'].map(colOf), ['RED', 'REVIEW', 'queue', 'SPEC', 'GREEN', 'MERGE', 'done']);
  assert.match(h, /<header><span><span class="colstep st-red">RED<\/span><\/span><span class="n">1<\/span><\/header>/);
  assert.match(h, /<header><span>Na fila<\/span>/);
  assert.match(h, /data-limit|WIP/);
  assert.doesNotMatch(h, /style=/, 'no inline style anywhere on the board');
  assert.doesNotMatch(h, /data-stage=/, 'Running is not split by stage here: the columns are the stages');
  // A card waiting for you: the crit badge stays, and its reason once.
  const c901 = h.slice(h.indexOf('data-entry="loja/901"'), h.indexOf('data-entry="loja/902"'));
  assert.match(c901, /badge crit/);
  assert.equal((c901.match(/sessão recusou/g) || []).length, 1);
  // Filters narrow the columns the same way.
  const f = { ...emptyFilter(), q: '905' };
  const narrowed = flat(str(SCREENS.board.render(ctx({ status: s, boardBy: 'phase', view: 'board', filter: f }))));
  assert.ok(narrowed.includes('data-entry="loja/905"') && !narrowed.includes('data-entry="loja/904"'));
  // By state (the default, and anything unknown): the old columns, with the track on each card that has a phase.
  for (const by of [undefined, 'state', 'nope']) {
    const st = flat(str(SCREENS.board.render(ctx({ status: s, boardBy: by }))));
    assert.match(st, /class="board cols-\d+" data-board-by="state"/);
    assert.equal((st.match(/class="pipe"/g) || []).length, 6, 'every card but the one that never ran');
  }
  assert.equal((h.match(/class="pipe"/g) || []).length, 6, 'the track by phase too');
  // The real queue (3 done, 1 running) draws by phase in both languages.
  for (const i of [PT, EN]) assert.match(str(SCREENS.board.render(ctx({ status: STATUS, boardBy: 'phase', i }))), /data-board-by="phase"/);
});

test('Colunas: only on the Board, first in the bar, pressed state, never an active filter', () => {
  const bar = (/** @type {any} */ over) => flat(str(chips(ctx({ status: STATUS_LOJA, filter: emptyFilter(), ...over }))));
  const b = bar({ view: 'board' });
  assert.ok(b.startsWith('<span class="row gap6 fcols">'), b.slice(0, 80));
  assert.match(b, /data-act="board-by" data-v="state" data-key="board-by-state" aria-pressed="true"> Por estado </);
  assert.match(b, /data-v="phase" data-key="board-by-phase" aria-pressed="false"> Por fase </);
  assert.match(bar({ view: 'board', boardBy: 'phase' }), /class="on" data-act="board-by" data-v="phase"/);
  assert.match(bar({ view: 'board', i: EN }), /Columns.*By state.*By phase/);
  for (const v of ['roadmap', 'inbox']) assert.doesNotMatch(bar({ view: v }), /board-by/, v);
  assert.equal(isActive(emptyFilter(), 'board'), false, 'the column choice is not a filter');
});

// ---- The toggle in the real app.js (happy-dom): kept like the language, and not cleared with the filters.
const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><div id="fbar" hidden></div><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div><div id="wlive"></div>';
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
const settle = async () => {
  for (let k = 0; k < 30; k++) await new Promise((r) => setImmediate(r));
};

async function boot(/** @type {Record<string, string>} */ store) {
  const win = pageWin();
  const app = createApp({
    invoke: (cmd, a) => {
      if (cmd === 'app_info') return Promise.resolve({ queue: '/q.toml' });
      if (cmd === 'orq_read') return Promise.resolve(a.sub === 'status' ? { kind: 'ok', ms: 1, doc: phases() } : { kind: 'timeout', after_ms: 1 });
      if (cmd === 'orq_watch') return Promise.resolve({ kind: 'usage', refusal: null, text: 'orq: usage' });
      return Promise.resolve(null);
    },
    storage: { get: (k) => (k in store ? store[k] : null), set: (k, v) => void (store[k] = v) },
    languages: ['pt-BR'],
    watchPollMs: 0,
  });
  await app.start();
  await settle();
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.querySelector(sel)));
  const click = async (/** @type {string} */ sel) => {
    $(sel).dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    await settle();
  };
  const type = async (/** @type {string} */ v) => {
    const fq = /** @type {HTMLInputElement} */ ($('#fq'));
    fq.value = v;
    fq.dispatchEvent(new win.Event('input', { bubbles: true }));
    await settle();
  };
  return { $, click, type };
}

test('the app: "Por fase" switches the columns, is kept for the next start, and survives "Limpar filtros"', async () => {
  const store = /** @type {Record<string, string>} */ ({});
  const a = await boot(store);
  assert.equal(a.$('.board').dataset.boardBy, 'state');
  await a.click('[data-act="board-by"][data-v="phase"]');
  assert.equal(store.board_by, 'phase');
  assert.equal(a.$('.board').dataset.boardBy, 'phase');
  assert.equal(a.$('[data-act="board-by"][data-v="phase"]').getAttribute('aria-pressed'), 'true');
  await a.type('905');
  assert.ok(a.$('[data-act="f-clear"]'), 'a filter is on');
  await a.click('[data-act="f-clear"]');
  assert.equal(a.$('.board').dataset.boardBy, 'phase', 'not a filter: not cleared with them');
  const b = await boot(store);
  assert.equal(b.$('.board').dataset.boardBy, 'phase', 'kept for the next start');
  const c = await boot({ board_by: 'bogus' });
  assert.equal(c.$('.board').dataset.boardBy, 'state');
});

// ---- CSS: contrast on --surface in both themes, and the pulse only with motion.
const css = readFileSync(new URL('../src/css/app.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');
const rule = (/** @type {string} */ sel) => {
  const m = css.match(new RegExp('(?:^|[}\\s])' + sel.replace(/[.#()[\]="*:,]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : '';
};
const prop = (/** @type {string} */ body, /** @type {string} */ name) => {
  const m = body.match(new RegExp('(?:^|;)\\s*' + name + ':\\s*([^;]+)'));
  return m ? m[1].trim() : '';
};
function rgba(/** @type {string} */ v) {
  if (v.startsWith('#')) return { c: [1, 3, 5].map((k) => parseInt(v.slice(k, k + 2), 16)), a: 1 };
  const m = /** @type {RegExpMatchArray} */ (v.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/));
  return { c: [m[1], m[2], m[3]].map(Number), a: Number(m[4]) };
}
const lum = (/** @type {number[]} */ c) => {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contrast of `fg` text over `bg` (maybe translucent) laid on `surface`. */
function contrast(/** @type {string} */ fg, /** @type {string | null} */ bg, /** @type {string} */ surface) {
  const s = rgba(surface).c;
  const back = bg ? (({ c, a }) => c.map((v, k) => Math.round(v * a + s[k] * (1 - a))))(rgba(bg)) : s;
  const [hi, lo] = [lum(rgba(fg).c), lum(back)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('track contrast on --surface, light and dark: stop (crit on crit-bg), todo and skip (text3), each step done', () => {
  for (const [name, body] of [
    ['light', rule(':root')],
    ['dark', rule(':root[data-theme="dark"]')],
  ]) {
    const v = (/** @type {string} */ n) => prop(body, n);
    const surface = v('--surface');
    const checks = [
      ['stop', contrast(v('--crit'), v('--crit-bg'), surface)],
      ['you (MERGE on the card)', contrast(v('--phase-merge-wait'), null, surface)],
      ['"espera o seu merge"', contrast(v('--warn'), null, surface)],
      ['todo', contrast(v('--text3'), null, surface)],
    ];
    for (const s of PIPELINE_STEPS) {
      const tok = /** @type {RegExpMatchArray} */ (rule('.' + STEP_INFO[s].cls).match(/--c:var\((--phase-[a-z-]+)\)/))[1];
      checks.push(['done ' + s, contrast(v(tok), v(tok + '-soft'), surface)]);
    }
    for (const [what, c] of checks) assert.ok(Number(c) >= 4.5, `${name} ${what}: ${Number(c).toFixed(2)}:1`);
  }
  assert.match(rule('.ps-stop'), /color:var\(--crit\);background:var\(--crit-bg\)/);
  assert.match(rule('.ps-todo,.ps-skip'), /color:var\(--text3\)/);
  assert.match(rule('.ps-you'), /color:var\(--c\);background:transparent;border:1px dashed var\(--c\)/);
  // One line, never wrapped: the steps shrink and the card's width picks the size.
  assert.match(rule('.pipe'), /flex-wrap:nowrap/);
  assert.match(rule('.ps'), /flex:1 1 auto;min-width:0;overflow:hidden/);
  assert.match(rule('.kc'), /container-type:inline-size/);
  assert.match(css, /@container \(max-width:200px\)\{\.pipe\{gap:1px\}\.ps\{font-size:8px;/);
  // The pulse lives only inside the no-preference query; nothing else animates the track.
  const anims = [...css.matchAll(/animation:pspulse/g)];
  assert.equal(anims.length, 1);
  assert.match(css, /@media \(prefers-reduced-motion:no-preference\)\{\.ps-run\{animation:pspulse [^}]*\}\}/);
});
