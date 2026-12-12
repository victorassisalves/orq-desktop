// @ts-check
// Bottlenecks: the snapshot of now (orq status, orq pending) and the measured latencies (orq report).
import { html } from '../html.js';
import { arr, obj, dict } from '../contract.js';
import { src, inScope, heading, median, loading, tile, bar, seal, usedOf } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  const es = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project) && !(e.state === 'waits' && e.reason === 'not_in_now'));
  const groups = dict();
  for (const e of es.filter((e) => e.state === 'waits' || e.state === 'waits_for_person')) {
    const k = e.state + ':' + e.reason;
    (groups[k] = groups[k] || []).push(e);
  }
  const gk = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const max = Math.max(1, ...gk.map((k) => groups[k].length));
  const top = gk[0];
  const wait = c.reports == null;
  const reps = (c.reports || []).filter((r) => inScope(scope, r.project));
  const its = reps.flatMap((r) => arr(obj(r.doc).items).map(obj));
  const prs = reps.flatMap((r) => arr(obj(obj(r.doc).shipcraft).items).flatMap((si) => arr(obj(si).prs).map(obj)));
  const ows = reps
    .map((r) => obj(r.doc).outside_waits)
    .filter(Boolean)
    .map(obj);
  const owItems = ows.flatMap((o) => arr(o.items).map((x) => ({ ...obj(x) })));
  const noFix = its.filter((x) => x.ci_fix_rounds === 0 && x.review_fix_rounds === 0).length;
  const merged = ows.reduce((s, o) => s + (typeof o.median_items === 'number' ? o.median_items : 0), 0);
  const pendingN = c.pending
    ? scope === 'all' && typeof c.pending.count === 'number'
      ? c.pending.count
      : arr(c.pending.entries).filter((e) => inScope(scope, obj(e).project)).length
    : null;
  const L = obj(doc.limits);
  const reading = i.t('ui.reading_report');
  const meter = (/** @type {string} */ label, /** @type {unknown} */ u) => {
    const o = obj(u),
      pct = typeof o.used === 'number' && typeof o.allowed === 'number' && o.allowed > 0 ? (100 * o.used) / o.allowed : 0;
    return html`<div class="meterrow">
      <div class="row small"><span class="grow">${label}</span><span>${usedOf(i, u)}</span></div>
      <div class="meter"><i data-w="${Math.min(100, Math.round(pct))}"></i></div>
    </div>`;
  };
  return html`${heading(i, 'garg.title', scope, src(i, 'orq status + orq pending + orq report'))}
    <p class="lead">${i.t('garg.lead')}</p>
    <div class="grid g6">
      ${tile('merged', merged, i.t('garg.merged'), wait ? reading : i.t('garg.merged_d'), wait)}${tile('outside', ows.length === 1 ? i.dur(ows[0].median_ms) : i.dur(median(owItems.filter((o) => !o.open).map((o) => o.waited_ms))), i.t('garg.outside'), wait ? reading : i.t('garg.outside_d'), wait)}${tile('red-merge', prs.length ? i.dur(median(prs.map((p) => (typeof p.red_to_merge === 'number' ? p.red_to_merge * 1000 : null)))) : i.t('common.no_data'), i.t('garg.red_merge'), wait ? reading : i.t('garg.red_merge_d'), wait)}${tile('first-round', prs.length ? i.pct(prs.filter((p) => p.first_round_approved === true).length / prs.length) : i.t('common.no_data'), i.t('garg.first_round'), wait ? reading : i.t('garg.n_prs', { n: prs.length }), wait)}${tile('no-fix', its.length ? i.pct(noFix / its.length) : i.t('common.no_data'), i.t('garg.no_fix'), wait ? reading : i.t('garg.n_items', { n: its.length }), wait)}${tile('pending', pendingN == null ? i.t('common.none') : pendingN, i.t('garg.pending'), i.t('garg.pending_d'))}
    </div>
    ${top ? html`<div class="verdict" data-top="${groups[top][0].reason}"><b>${i.t('garg.top', { reason: i.label('reason', groups[top][0].reason) })}</b> ${i.t('garg.top_n', { n: groups[top].length, of: es.length })}</div>` : html`<div class="verdict" data-top="">${i.t('garg.no_top')}</div>`}
    <div class="grid g2">
      <div class="card">
        <h2 class="mt0">${i.t('garg.who_waits')}</h2>
        ${
          gk.length
            ? gk.map((k) => {
                const e = groups[k][0];
                return html`<div class="hbar" data-group="${k}" title="${groups[k].map((x) => x.project + ' ' + x.item).join(', ')}">
                  <span class="small">${e.state === 'waits_for_person' ? i.t('garg.you') : ''}${i.label('reason', e.reason)}</span
                  >${bar((100 * groups[k].length) / max, k === top)}<span class="val">${groups[k].length}</span>
                </div>`;
              })
            : html`<p class="muted small">${i.t('garg.nobody')}</p>`
        }
      </div>
      <div class="card">
        <h2 class="mt0">${i.t('garg.resources')}</h2>
        ${meter(i.t('garg.wip_all'), L.wip)}${arr(doc.projects)
          .map(obj)
          .filter((p) => inScope(scope, p.name))
          .map((p) =>
            meter(i.t('garg.wip_project', { project: p.name }), p.wip),
          )}${meter(i.t('garg.sessions'), L.sessions)}${meter(i.t('garg.runners'), L.runners)}
      </div>
    </div>
    <div class="card mt12">
      <h2 class="mt0">${i.t('garg.outside_items')}</h2>
      ${
        wait
          ? html`<p class="small">${loading(i)}</p>`
          : owItems.length
            ? html`<table class="small">
                <tr>
                  <th>${i.t('th.item')}</th>
                  <th>${i.t('th.waits')}</th>
                  <th class="num">${i.t('th.total')}</th>
                  <th>${i.t('th.outside')}</th>
                </tr>
                ${owItems
                  .slice(-12)
                  .reverse()
                  .map(
                    (o) =>
                      html`<tr data-wait="${o.item}">
                        <td class="mono">${o.item}</td>
                        <td>
                          ${arr(o.waits)
                            .map(obj)
                            .map((w) =>
                              w.kind === 'merge'
                                ? i.t('garg.wait_merge', { d: i.dur(w.ms) })
                                : i.t('garg.wait_stop', { phase: w.phase, result: w.result, d: typeof w.ms === 'number' ? i.dur(w.ms) : i.t('garg.open') }),
                            )
                            .join('; ')}
                        </td>
                        <td class="num">${i.dur(o.waited_ms)}</td>
                        <td>
                          ${i.t('garg.outside_actions', { merges: obj(o.outside_actions).merges, reruns: obj(o.outside_actions).reruns, repairs: obj(o.outside_actions).hand_repairs })}
                        </td>
                      </tr>`,
                  )}
              </table>`
            : html`<p class="muted small">${i.t('garg.no_waits')}</p>`
      }
    </div>
    <div class="card mt12">
      <div class="row">
        <h2 class="grow m0">${i.t('garg.history')}</h2>
        ${seal(i, 'garg.history_tip', 'tag.sampled')}
      </div>
    </div>`;
}
