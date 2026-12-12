// @ts-check
// What the backend returns when there is no document: a refusal (exit 1), a usage error, a
// failure, a deadline, a missing orq, a bad document, a busy slot. A refusal comes from orq's
// orq-error document (orq item 082: a code and its args) or from its three lines on stderr
// (no code: read as `refused`); both show the same what, why and next.
import { html } from '../html.js';
import { arr, obj, refusalCode } from '../contract.js';

/** The rows of orq's own three parts. @param {import('../i18n.js').I18n} i @param {Record<string, any>} r */
const parts = (i, r) =>
  html`<table class="small mt6">
    <tbody>
      <tr>
        <th scope="row" class="mono">${i.t('refusal.what')}</th>
        <td class="mono" data-what>${r.what}</td>
      </tr>
      ${
        r.why
          ? html`<tr>
              <th scope="row" class="mono">${i.t('refusal.why')}</th>
              <td class="mono" data-why>${r.why}</td>
            </tr>`
          : ''
      }${
        r.next
          ? html`<tr>
              <th scope="row" class="mono">${i.t('refusal.next')}</th>
              <td class="mono" data-next>${r.next}</td>
            </tr>`
          : ''
      }
    </tbody>
  </table>`;

/**
 * The title of a refusal: the code's sentence with its args when orq gave a code the app
 * knows and the args it cites are there; else the generic one.
 * @param {import('../i18n.js').I18n} i @param {Record<string, any>} r
 */
function refusalTitle(i, r) {
  const code = refusalCode(r.code);
  const args = obj(r.args);
  const key = 'refusal_code.' + code;
  const needs = REFUSAL_ARGS[code] || [];
  if (code !== 'refused' && needs.every((k) => typeof args[k] === 'string')) return i.t(key, Object.fromEntries(needs.map((k) => [k, args[k]])));
  return i.label('outcome', 'refused');
}

/** The args each code's sentence cites (the 082 table's last column, as far as the sentence uses them). */
/** @type {Record<string, string[]>} */
const REFUSAL_ARGS = {
  argument_not_utf8: ['argument'],
  queue_file_missing: ['file'],
  queue_file_unreadable: ['file'],
  queue_file_invalid: ['file'],
  queue_file_inside_project: ['file'],
  git_missing: [],
  git_failed: [],
  journal_unreadable: [],
  journal_missing: [],
  report_item_unknown: ['item'],
  answer_in_agent_session: [],
  answers_unusable: [],
  answer_id_unknown: ['id'],
  answer_choice_not_taken: ['id', 'choice'],
  usage: [],
};

/** @param {import('../i18n.js').I18n} i @param {string} what @param {unknown} outcome */
export function outcomeCard(i, what, outcome) {
  const out = obj(outcome);
  const r = out.refusal ? obj(out.refusal) : null;
  const code = r ? refusalCode(r.code) : '';
  const title = r ? refusalTitle(i, r) : i.label('outcome', out.kind);
  const hint = r && i.has('refusal_hint.' + code) ? html`<p class="small mt6" data-hint>${i.t('refusal_hint.' + code)}</p>` : '';
  const by = r && r.by && r.by !== 'orq' ? html`<p class="small muted mt4" data-by>${i.t('refusal.by', { by: r.by })}</p>` : '';
  return html`<div class="card refusal" data-kind="${out.kind}" data-code="${code}">
    <div class="row"><b class="grow">${title}</b><span class="mono small">${what}</span></div>
    ${by}${r ? parts(i, r) : out.stderr ? html`<pre class="small pre">${out.stderr}</pre>` : ''}${hint}
    ${out.detail ? html`<p class="small mono mt6">${out.detail}</p>` : ''}
    ${out.kind === 'timeout' ? html`<p class="small mt6">${i.t('outcome.timeout_after', { d: i.dur(out.after_ms) })}</p>` : ''}
    ${out.kind === 'output_held' ? html`<p class="small mt6">${i.t('outcome.output_held_detail', { pipes: i.list(arr(out.stuck).map(String)) })}</p>` : ''}
    ${out.kind === 'too_large' ? html`<p class="small mt6">${i.t('outcome.too_large_limit', { mb: Math.round((out.limit_bytes || 0) / 1048576) })}</p>` : ''}
    ${out.kind === 'failed' ? html`<p class="small mt6">${out.exit == null ? i.t('outcome.by_signal') : i.t('outcome.exit', { code: out.exit })}</p>` : ''}
  </div>`;
}

/** A screen that threw: the error in a card, never a blank screen. */
export const screenError = (/** @type {import('../i18n.js').I18n} */ i, /** @type {unknown} */ err) =>
  html`<div class="card refusal" data-kind="screen_error">
    <b>${i.t('err.screen')}</b>
    <pre class="small pre">${err instanceof Error ? err.stack || err.message : String(err)}</pre>
  </div>`;
