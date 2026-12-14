// @ts-check
// Needs you: what waits for a person, from orq pending, with the reason, the next step, the
// command and the evidence, and the app's one write: answering an entry with the choices its
// `answers` lists (orq answer --json, orq item 082). A click asks for confirmation in the app,
// showing the exact command; the backend checks the answer against the last pending again.
import { html } from '../html.js';
import { arr, obj, actionCode, offeredAnswers, EVIDENCE_KEYS } from '../contract.js';
import { src, cmd, inScope, heading, off } from '../ui.js';
import { outcomeCard } from './errors.js';
import { pendingPasses } from '../filters.js';
import { activeIn, emptyState } from './fbar.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** @param {Ctx} c @param {Partial<import('../docs.js').PendingEntry>} pe */
function card(c, pe) {
  const { i } = c;
  const action = actionCode(pe.action);
  const merge = action === 'merge';
  const cmd = obj(pe.command),
    ev = obj(pe.evidence),
    pr = pe.pr ? obj(pe.pr) : null;
  const evidence = EVIDENCE_KEYS.filter((k) => typeof ev[/** @type {keyof typeof ev} */ (k)] === 'string' && ev[/** @type {keyof typeof ev} */ (k)]);
  const refusal = arr(pe.refusal).filter((l) => typeof l === 'string');
  const decisions = arr(pe.decisions).map(obj);
  const copy = html`<button class="btn sm" data-act="copy" data-v="${cmd.text}">${i.t('inbox.copy')}</button>`;
  const noCommand = merge ? '' : html`<div class="small muted mt4">${i.t('inbox.no_command')}</div>`;
  const command = cmd.text ? html`<div class="row mt6"><code class="mono small grow break" data-command>${cmd.text}</code>${copy}</div>` : noCommand;
  const ans = obj(pe.answer);
  const answered = pe.answer
    ? html`<div class="small muted mt4">${i.t('inbox.answered', { choice: i.label('choice', ans.choice), at: i.time(ans.at) })}</div>`
    : '';
  const answers = answerControls(c, pe);
  return html`<div class="card pend mb8" data-id="${pe.id}" data-action="${action}" data-key="entry-${pe.id}" tabindex="-1">
    <div class="row">
      <b class="mono grow">${pe.id}</b
      ><span class="badge${merge ? ' info' : ''}" title="${i.t('inbox.action_code', { code: pe.action })}">${i.label('action', action)}</span
      ><span class="badge">${i.label('reason', pe.reason)}</span>
    </div>
    <div class="small mono" lang="en" title="${i.t('inbox.why_tip')}">${pe.why}</div>
    <div class="small mt4"><b>${i.t('inbox.next')}</b> <span class="mono" lang="en">${pe.next}</span></div>
    ${pr ? html`<div class="small mt4" data-pr="${pr.number}"><b>${i.t('inbox.pr', { pr: pr.number })}</b> <span class="mono muted">${pr.url}</span></div>` : ''}
    ${
      refusal.length
        ? html`<div class="small mt6" data-refusal>
            <b>${i.t('inbox.last_refusal')}</b>
            <pre class="pre" lang="en">${refusal.join('\n')}</pre>
          </div>`
        : ''
    }
    ${command}
    ${
      decisions.length
        ? html`<div class="small mt6">
            <b>${i.t('inbox.decisions')}</b>
            <ul class="tight">
              ${decisions.map((d) => html`<li><b>${i.t('ui.paren_tight', { x: d.label })}</b> ${d.text}</li>`)}
            </ul>
          </div>`
        : ''
    }
    ${
      evidence.length || pe.wrong_test || arr(pe.branches).length
        ? html`<div class="small muted mt6">
            ${i.t('inbox.evidence')}
            ${[
              ...evidence.map((k) => html`${i.t('evidence.' + k)} <span class="mono">${ev[/** @type {keyof typeof ev} */ (k)]}</span>`),
              ...(pe.wrong_test ? [html`${i.t('evidence.wrong_test')} <span class="mono">${pe.wrong_test}</span>`] : []),
              ...(arr(pe.branches).length ? [html`${i.t('evidence.branches')} <span class="mono">${i.list(arr(pe.branches).map(String))}</span>`] : []),
            ].map((x, n) => html`${n ? i.t('ui.dot_sep') : ''}${x}`)}
          </div>`
        : ''
    }
    ${answers} ${answered}
  </div>`;
}

/** The button label of a choice. @param {string} ch */
export const answerLabel = (ch) => (ch === 'retry' ? 'inbox.answer_retry' : 'inbox.answer_hold');

/**
 * The exact command the backend runs for an answer: on the queue file `orq pending` printed
 * (canonical, never `~`), as commands.rs builds it. @param {string} file @param {string} id @param {string} choice
 */
export const answerCommand = (file, id, choice) => 'orq answer ' + quote(file) + ' ' + quote(id) + ' ' + choice + ' --json';
/** A shell-safe word, for the command shown (the app itself runs no shell). */
const quote = (/** @type {string} */ s) => (/^[\w./@%+=:,-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'");

/**
 * The entry's answer buttons, from its own `answers`; the confirmation (a dialog with the exact
 * command, Cancel first); "answering…" while the call runs; buttons off after an answer until
 * a good pending read; and the last answer that did not go through. An orq before 082 lists no
 * `answers`: disabled buttons.
 * @param {Ctx} c @param {Partial<import('../docs.js').PendingEntry>} pe
 */
function answerControls(c, pe) {
  const { i } = c;
  const st = c.answer;
  const id = String(pe.id);
  const offered = offeredAnswers(pe);
  if (offered === null)
    return html`<div class="row mt6">${off(i, 'inbox.answer_retry', 'inbox.answer_old_orq')}${off(i, 'inbox.answer_hold', 'inbox.answer_old_orq')}</div>`;
  // Inside an agent session the backend refuses every answer: the buttons are off, with why.
  if (st && st.session)
    return offered.length
      ? html`<div class="row mt6" data-answers data-in-session>
            ${offered.map((ch) => html`<button class="btn sm" disabled data-answer="${ch}" title="${i.t('answer_reason.in_session')}">${i.t(answerLabel(ch))}</button>`)}
          </div>
          <p class="small muted mt4">${i.t('answer_reason.in_session')}</p>`
      : '';
  const ask = st && st.ask && st.ask.id === id ? st.ask : null;
  const anyBusy = !!(st && st.ask && st.ask.phase === 'busy');
  const locked = !!(st && st.locked);
  const label = (/** @type {string} */ ch) => i.t(answerLabel(ch));
  const button = (/** @type {string} */ ch) =>
    ask && ask.phase === 'busy' && ask.choice === ch
      ? html`<button class="btn sm" disabled aria-busy="true" data-answer="${ch}" data-key="answer-${id}-${ch}" data-busy>${i.t('answer.busy')}</button>`
      : anyBusy || locked || (ask && ask.phase === 'confirm')
        ? html`<button class="btn sm" disabled data-answer="${ch}" data-key="answer-${id}-${ch}" title="${locked ? i.t('answer.locked') : ''}">
            ${label(ch)}
          </button>`
        : html`<button class="btn sm" data-act="answer" data-id="${id}" data-v="${ch}" data-answer="${ch}" data-key="answer-${id}-${ch}">${label(ch)}</button>`;
  const file = typeof c.pending.file === 'string' ? c.pending.file : st ? st.queue : '';
  const titleId = 'confirm-' + id;
  const confirm =
    ask && ask.phase === 'confirm'
      ? html`<div
          class="card confirm mt6"
          data-confirm="${ask.choice}"
          role="dialog"
          aria-modal="false"
          aria-labelledby="${titleId}"
          aria-describedby="${titleId}-lead"
        >
          <h3 class="m0" id="${titleId}">${i.t('answer.confirm_title')}</h3>
          <p class="small m0" id="${titleId}-lead">${i.t('answer.confirm_lead', { choice: label(ask.choice) })}</p>
          <code class="mono small break" data-answer-command>${cmd(c, answerCommand(file, id, ask.choice))}</code>
          <div class="row mt6">
            <button class="btn sm" data-act="answer-cancel" data-key="answer-cancel-${id}">${i.t('answer.cancel')}</button
            ><button class="btn sm primary" data-act="answer-confirm" data-id="${id}" data-v="${ask.choice}" data-key="answer-confirm-${id}">
              ${i.t('answer.confirm', { choice: label(ask.choice) })}
            </button>
          </div>
        </div>`
      : '';
  const last = st && st.last && st.last.id === id ? lastAnswer(c, st.last, file) : '';
  const lockNote = locked && !last ? html`<p class="small muted mt4" data-locked>${i.t('answer.locked')}</p>` : '';
  return html`${offered.length ? html`<div class="row mt6" data-answers>${offered.map(button)}</div>` : ''}${confirm}${last}${lockNote}`;
}

/** What the pending read after an answer found. */
const REREAD = { reading: 'answer.reread_reading', ok: 'answer.reread_ok', failed: 'answer.reread_failed' };

/**
 * The last answer that did not go through: orq's (or the app's) refusal, or an uncertain
 * result (orq may have written it); then what the pending read after it found.
 * @param {Ctx} c @param {NonNullable<import('../ui.js').AnswerState['last']>} last @param {string} file
 */
export function lastAnswer(c, last, file) {
  const { i } = c;
  const out = /** @type {{ kind?: unknown, refusal?: { code?: unknown } | null }} */ (obj(/** @type {Record<string, unknown>} */ (last.out)));
  const code = out.refusal && typeof out.refusal.code === 'string' ? out.refusal.code : '';
  const uncertain = out.kind === 'uncertain' ? html`<p class="small mt6" data-uncertain>${i.t('answer.uncertain')}</p>` : '';
  const reread = html`<p class="small mt6" data-reread="${last.reread}">${i.t(REREAD[last.reread])}</p>`;
  const tried = code === 'answers_unusable' && last.unusableTried ? html`<p class="small mt6" data-tried-again>${i.t('answer.tried_again')}</p>` : '';
  // No role="alert" here: a re-render replaces this node and would announce it again; the
  // app announces the result once, in the page's #announce region.
  return html`<div class="mt6" data-answer-result="${last.id}" data-key="answer-result-${last.id}" tabindex="-1">
    ${outcomeCard(i, cmd(c, answerCommand(file, last.id, last.choice)), last.out)}${uncertain}${tried}${reread}
    <div class="row mt6"><button class="btn sm" data-act="answer-dismiss" data-key="answer-dismiss-${last.id}">${i.t('answer.dismiss')}</button></div>
  </div>`;
}

/** @param {Ctx} c */
export function render(c) {
  const { i, pending: doc, scope } = c;
  const all = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project));
  // Only the search applies here.
  const fa = activeIn(c);
  const mine = fa && c.filter ? all.filter((e) => pendingPasses(/** @type {import('../filters.js').Filter} */ (c.filter), c.status, e)) : all;
  const merges = mine.filter((e) => actionCode(e.action) === 'merge');
  const held = mine.filter((e) => e.held === true && !merges.includes(e));
  const items = mine.filter((e) => e.item != null && !merges.includes(e) && !held.includes(e));
  const projs = mine.filter((e) => e.item == null && !merges.includes(e) && !held.includes(e));
  // With a project chosen or the search on, the numbers are the list's; under "all", orq's own.
  const count = scope === 'all' && !fa && typeof doc.count === 'number' ? doc.count : mine.length;
  const heldN = scope === 'all' && !fa && typeof doc.held === 'number' ? doc.held : held.length;
  // A section the search emptied says so, never "nothing waits" (something does).
  const before = (/** @type {Partial<import('../docs.js').PendingEntry>[]} */ list) =>
    all.filter((e) => {
      const merge = actionCode(e.action) === 'merge';
      const isHeld = e.held === true && !merge;
      if (list === merges) return merge;
      if (list === items) return !merge && !isHeld && e.item != null;
      return !merge && !isHeld && e.item == null;
    }).length;
  const sec = (/** @type {string} */ key, /** @type {Partial<import('../docs.js').PendingEntry>[]} */ list, /** @type {string} */ emptyKey) =>
    html`<h2>${i.t(key, { n: list.length })}</h2>
      ${
        list.length
          ? list.map((e) => card(c, e))
          : html`<p class="muted" ${fa && before(list) ? 'data-filtered' : ''}>${fa && before(list) ? i.t('filter.section_none') : i.t(emptyKey)}</p>`
      }`;
  // The last answer's refusal for an id pending no longer lists (answer_id_unknown): on top.
  const st = c.answer;
  const gone = st && st.last && !all.some((e) => e.id === st.last?.id) ? lastAnswer(c, st.last, typeof doc.file === 'string' ? doc.file : st.queue) : '';
  return html`${heading(i, 'inbox.title', scope, src(i, cmd(c, 'orq pending --json')))}
    <p class="lead">${i.t('inbox.lead')}</p>
    ${gone}
    <div class="row mb8">
      <span class="badge ${count ? 'crit' : fa && all.length ? '' : 'good'}" data-count="${count}">${i.t('inbox.count', { n: count })}</span
      ><span class="badge" data-held="${heldN}">${i.t('inbox.held_count', { n: heldN })}</span>
    </div>
    ${fa && all.length && !mine.length ? emptyState(c) : ''} ${sec('inbox.merges', merges, 'inbox.no_merges')}${sec('inbox.items', items, 'inbox.no_items')}
    ${
      held.length
        ? html`<details class="card" data-key="held" open>
            <summary><b>${i.t('inbox.held', { n: held.length })}</b></summary>
            ${held.map((e) => card(c, e))}
          </details>`
        : ''
    }
    ${sec('inbox.projects', projs, 'inbox.no_projects')}`;
}
