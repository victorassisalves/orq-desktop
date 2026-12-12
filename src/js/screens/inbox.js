// @ts-check
// Needs you: what waits for a person, from orq pending, with the reason, the next step, the
// command and the evidence. The answers (orq answer) stay disabled until orq item 082 brings
// `orq answer --json` and an error document; the app sends nothing today.
import { html } from '../html.js';
import { arr, obj, actionCode, canAnswer, EVIDENCE_KEYS } from '../contract.js';
import { src, inScope, heading, off } from '../ui.js';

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
  // Only the answers orq takes for this action (orq answer, item 069); disabled until item 082.
  const answers = [
    canAnswer(pe.action, 'retry') ? off(i, 'inbox.answer_retry', 'inbox.answer_tip') : '',
    canAnswer(pe.action, 'hold') ? off(i, 'inbox.answer_hold', 'inbox.answer_tip') : '',
  ].filter(Boolean);
  return html`<div class="card pend mb8" data-id="${pe.id}" data-action="${action}">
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
    ${answers.length ? html`<div class="row mt6">${answers}</div>` : ''} ${answered}
  </div>`;
}

/** @param {Ctx} c */
export function render(c) {
  const { i, pending: doc, scope } = c;
  const mine = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project));
  const merges = mine.filter((e) => actionCode(e.action) === 'merge');
  const held = mine.filter((e) => e.held === true && !merges.includes(e));
  const items = mine.filter((e) => e.item != null && !merges.includes(e) && !held.includes(e));
  const projs = mine.filter((e) => e.item == null && !merges.includes(e) && !held.includes(e));
  // With a project chosen, the numbers are the project's; under "all", orq's own.
  const count = scope === 'all' && typeof doc.count === 'number' ? doc.count : mine.length;
  const heldN = scope === 'all' && typeof doc.held === 'number' ? doc.held : held.length;
  const sec = (/** @type {string} */ key, /** @type {Partial<import('../docs.js').PendingEntry>[]} */ list, /** @type {string} */ emptyKey) =>
    html`<h2>${i.t(key, { n: list.length })}</h2>
      ${list.length ? list.map((e) => card(c, e)) : html`<p class="muted">${i.t(emptyKey)}</p>`}`;
  return html`${heading(i, 'inbox.title', scope, src(i, 'orq pending --json'))}
    <p class="lead">${i.t('inbox.lead')}</p>
    <div class="row mb8">
      <span class="badge ${count ? 'crit' : 'good'}" data-count="${count}">${i.t('inbox.count', { n: count })}</span
      ><span class="badge" data-held="${heldN}">${i.t('inbox.held_count', { n: heldN })}</span>
    </div>
    ${sec('inbox.merges', merges, 'inbox.no_merges')}${sec('inbox.items', items, 'inbox.no_items')}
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
