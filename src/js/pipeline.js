// @ts-check
// The development phases on the Board (as the prototype took them: its README "2026-12-13,
// fases no Quadro"): a track SPEC · RED · GREEN · REVIEW · MERGE on each card that has a phase,
// and the "Por fase" columns. Read only from what orq status gives (state, reason, last_row,
// step). The steps live in ONE list and a stage reaches a step through ONE function: the
// track, the columns, the colours and the words all follow from them.
import { html } from './html.js';
import { arr, obj } from './contract.js';
import { stageOf } from './ui.js';
import { changeOpen } from './notes.js';

/** @typedef {import('./i18n.js').I18n} I18n */
/** @typedef {Partial<import('./docs.js').StatusEntry>} Entry */
/** @typedef {import('./docs.js').LastRow | Record<string, any> | null | undefined} Row */

/** The steps, in order. */
export const PIPELINE_STEPS = /** @type {const} */ (['SPEC', 'RED', 'GREEN', 'REVIEW', 'MERGE']);
/** @typedef {typeof PIPELINE_STEPS[number] | 'FIX'} Step */

/** Each step's colour class (`.st-X` reads the `--phase-X` tokens) and label key. */
export const STEP_INFO = /** @type {Record<Step, { cls: string, key: string }>} */ ({
  SPEC: { cls: 'st-spec', key: 'pstep.spec' },
  RED: { cls: 'st-red', key: 'pstep.red' },
  GREEN: { cls: 'st-green', key: 'pstep.green' },
  REVIEW: { cls: 'st-review', key: 'pstep.review' },
  FIX: { cls: 'st-fix', key: 'pstep.fix' },
  MERGE: { cls: 'st-merge', key: 'pstep.merge' },
});

/**
 * The one mapping from a stage (ui.js stageOf) to a step; `null` for none. REVIEW holds both
 * "fix" (a fix round after a review or CI finding) and "pr" (PR, CI and review): orq has no
 * review phase. Victor decided (2026-12-13, "deixa o conserto dentro de REVIEW mesmo") that
 * fix stays inside REVIEW, with no FIX step. The mapping stays in this one function.
 * @param {string} stage @returns {Step | null}
 */
export function pipelineStep(stage) {
  switch (stage) {
    case 'spec':
      return 'SPEC';
    case 'red':
      return 'RED';
    case 'green':
      return 'GREEN';
    case 'fix':
    case 'pr':
      return 'REVIEW';
    case 'merge_wait':
      return 'MERGE';
    default:
      return null;
  }
}

/**
 * Where a card is on the track, or `null` when it never ran (no track; "Na fila" by phase).
 * - `at`: the current step's index (the step count when done);
 * - `mode`: run (running), you (waits for your merge), stop (waits for you otherwise), idle
 *   (has a phase, neither), done;
 * - `alive`: the merge waits for you while its `orq run` is still alive (boardEntry);
 * - `spec`: 'here' when SPEC is the current step, else 'skip': orq status gives only the
 *   last row, so a draft earlier in the item's life is never known (2 of 54 items of the real
 *   report had one), and SPEC is never claimed as done;
 * - `why` (stop only): the reason's label when orq gives a reason, else the failed result's.
 * @typedef {{ at: number, step: Step | null, mode: 'run' | 'you' | 'stop' | 'idle' | 'done', why: string, spec: 'here' | 'skip', alive: boolean }} Pipe
 * @param {I18n} i @param {Entry} e @param {Row} row @param {unknown} step @returns {Pipe | null}
 */
export function pipeOf(i, e, row, step = null) {
  const steps = /** @type {readonly Step[]} */ (PIPELINE_STEPS);
  const r = obj(row);
  if (e.state === 'done') return { at: steps.length, step: null, mode: 'done', why: '', spec: 'skip', alive: false };
  let stage = stageOf(e, r, step);
  if (e.state === 'waits_for_person' && e.reason === 'merge_wait') stage = 'merge_wait';
  else if (e.state === 'waits_for_person' && e.reason === 'ok_end' && stage === 'green') stage = 'pr';
  const s = pipelineStep(stage);
  const at = s ? steps.indexOf(s) : -1;
  if (!s || at < 0) return null;
  const mode = e.state === 'running' ? 'run' : e.state === 'waits_for_person' ? (e.reason === 'merge_wait' ? 'you' : 'stop') : 'idle';
  let why = '';
  if (mode === 'stop') {
    if (typeof e.reason === 'string' && e.reason) why = i.label('reason', e.reason);
    else if (r.kind === 'end' && typeof r.result === 'string' && r.result !== 'ok') why = i.label('result', r.result);
  }
  return { at, step: s, mode, why, spec: s === 'SPEC' ? 'here' : 'skip', alive: mode === 'you' && /** @type {any} */ (e).runAlive === true };
}

/** A step's state on the track: done, skip (SPEC with no draft seen), the current mode, or todo. */
function stateAt(/** @type {Pipe} */ p, /** @type {number} */ k) {
  if (k === 0 && p.spec === 'skip') return 'skip';
  return k < p.at ? 'done' : k === p.at ? p.mode : 'todo';
}

/** The whole sentence for screen readers: "Fases: SPEC sem rascunho visto, RED feito, GREEN em curso, REVIEW e MERGE por fazer". */
export function pipeSentence(/** @type {I18n} */ i, /** @type {Pipe} */ p) {
  const said = [];
  const todo = [];
  for (const [k, s] of PIPELINE_STEPS.entries()) {
    const name = i.t(STEP_INFO[s].key);
    const st = stateAt(p, k);
    if (st === 'todo') todo.push(name);
    else if (st === 'skip') said.push(i.t('pipe.skip', { step: name }));
    else if (st === 'done') said.push(i.t('pipe.done', { step: name }));
    else if (st === 'run') said.push(i.t('pipe.run', { step: name }));
    else if (st === 'idle') said.push(i.t('pipe.idle', { step: name }));
    else if (st === 'you') said.push(i.t('pipe.you', { step: name }));
    // The why is in the visible "parou no…" line right after: said once, there.
    else said.push(i.t('pipe.stop', { step: name }));
  }
  if (todo.length) said.push(i.t('pipe.todo', { steps: i.list(todo) }));
  return i.t('pipe.aria', { list: said.join(', ') });
}

/**
 * The line under the track of a card that waits for you: "parou no GREEN: sessão recusou", or,
 * for a merge, "espera o seu merge" (" · o orq run segue esperando" while its run is alive).
 */
export function pipeWhy(/** @type {I18n} */ i, /** @type {Pipe | null} */ p) {
  if (p && p.mode === 'you')
    return html`<div class="small pipe-you" data-pipe-you data-reason>
      ${i.t('pipe.you_line')}${p.alive ? html`<span class="muted" data-run-alive>${i.t('pipe.run_alive')}</span>` : ''}
    </div>`;
  if (!p || p.mode !== 'stop' || !p.step) return '';
  const step = i.t(STEP_INFO[p.step].key);
  return html`<div class="small pipe-why" data-pipe-why data-reason>${p.why ? i.t('pipe.why', { step, why: p.why }) : i.t('pipe.why_bare', { step })}</div>`;
}

/**
 * The track: one labelled step each (never colour alone), the sentence in aria-label, and the
 * "parou no…" line when the card waits for you. Nothing for an entry that never ran.
 * @param {I18n} i @param {Pipe | null} p
 */
export function pipeTrack(i, p) {
  if (!p) return '';
  return html`<div class="pipe" role="img" aria-label="${pipeSentence(i, p)}" data-pipe="${p.step || 'done'}" data-pipe-mode="${p.mode}">
      ${PIPELINE_STEPS.map(
        (s, k) =>
          html`<span class="ps ps-${stateAt(p, k)} ${STEP_INFO[s].cls}" data-step="${s}" data-step-state="${stateAt(p, k)}" aria-hidden="true"
            >${i.t(STEP_INFO[s].key)}</span
          >`,
      )}
    </div>
    ${pipeWhy(i, p)}`;
}

/**
 * A merge that waits for you leaves Running (Victor, 2026-12-13: "não faz sentido estar em
 * running com a tag merge"). orq status says `running` while `orq run` is alive and only
 * waiting, but orq pending already lists the merge as yours (action merge, not held): on the
 * Board only, such an entry takes the shape orq gives once the run ends (waits_for_person,
 * merge_wait), plus `runAlive`. No pending, or none that matches: the entry as orq gives it.
 * @param {unknown} pending @param {Entry} e
 */
export function mergeYou(pending, e) {
  // With a change on its way, the PR must not be merged yet (orq item 147).
  if (e.state !== 'running' || changeOpen(e)) return false;
  return arr(obj(/** @type {Record<string, any> | null | undefined} */ (pending)).entries)
    .map((x) => /** @type {Record<string, any>} */ (obj(x)))
    .some((x) => x.action === 'merge' && x.held !== true && x.project === e.project && x.item === e.item);
}

/** The entry the Board draws: see mergeYou. */
export function boardEntry(/** @type {unknown} */ pending, /** @type {Entry} */ e) {
  return mergeYou(pending, e) ? { ...e, state: 'waits_for_person', reason: 'merge_wait', runAlive: true } : e;
}

/** The "Por fase" columns: Na fila (never ran), one per step, Concluído. */
export const PHASE_COLUMNS = ['queue', ...PIPELINE_STEPS, 'done'];

/** A Now entry's column by phase. */
export function phaseColumnOf(/** @type {I18n} */ i, /** @type {Entry} */ e, /** @type {Row} */ row, /** @type {unknown} */ step) {
  if (e.state === 'done') return 'done';
  const p = pipeOf(i, e, row, step);
  return p && p.step ? p.step : 'queue';
}

/** The Board's columns, a preference kept like the language: `phase`, else `state`. */
export const boardByOf = (/** @type {unknown} */ v) => (v === 'phase' ? 'phase' : 'state');
