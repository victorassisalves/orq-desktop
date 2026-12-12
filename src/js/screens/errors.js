// @ts-check
// What the backend returns when there is no document: a refusal (exit 1, orq's three lines), a
// usage error, a failure, a deadline, a missing orq, a bad document, a busy slot.
import { html } from '../html.js';
import { arr, obj } from '../contract.js';

/** @param {import('../i18n.js').I18n} i @param {string} what @param {unknown} outcome */
export function outcomeCard(i, what, outcome) {
  const out = obj(outcome);
  const r = out.refusal ? obj(out.refusal) : null;
  return html`<div class="card refusal" data-kind="${out.kind}">
    <div class="row"><b class="grow">${i.label('outcome', out.kind)}</b><span class="mono small">${what}</span></div>
    ${
      r
        ? html`<table class="small mt6" data-key="errors-table-1">
            <thead>
              <tr>
                <td class="mono">${i.t('refusal.what')}</td>
                <td class="mono" data-what>${r.what}</td>
              </tr>
            </thead>
            <tbody>
              ${
                r.why
                  ? html`<tr>
                      <td class="mono">${i.t('refusal.why')}</td>
                      <td class="mono" data-why>${r.why}</td>
                    </tr>`
                  : ''
              }${
                r.next
                  ? html`<tr>
                      <td class="mono">${i.t('refusal.next')}</td>
                      <td class="mono" data-next>${r.next}</td>
                    </tr>`
                  : ''
              }
            </tbody>
          </table>`
        : out.stderr
          ? html`<pre class="small pre">${out.stderr}</pre>`
          : ''
    }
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
