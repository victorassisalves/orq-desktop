// @ts-check
// Bottlenecks: the snapshot of now (orq status, orq pending) and the measured latencies (orq report).
import { html } from '../html.js';
import { arr, obj, dict, attempted, holdsSlot, isListed, quietWait } from '../contract.js';
import { changeAsked } from '../notes.js';
import { src, cmd, inScope, heading, median, outsideMedian, loading, tile, bar, seal, usedOf } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** "done by hand: 2 merges and 1 rerun", from outside_actions; counts of zero are left out. */
function handActions(/** @type {import('../i18n.js').I18n} */ i, /** @type {import('../docs.js').OutsideActions} */ actions) {
  const a = obj(actions);
  const parts = /** @type {const} */ ([
    ['garg.hand_merges', a.merges],
    ['garg.hand_reruns', a.reruns],
    ['garg.hand_repairs', a.hand_repairs],
  ])
    .filter(([, n]) => typeof n === 'number' && n > 0)
    .map(([k, n]) => i.t(k, { n }));
  return parts.length ? i.t('garg.outside_actions', { list: i.list(parts) }) : '';
}

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  // Outside the queue file only an item that holds a slot weighs here: the old ones wait for
  // `shipmaster close` and block nothing (orq item 135).
  const es = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project) && !(e.state === 'waits' && quietWait(e)) && (isListed(e) || holdsSlot(doc, e)));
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
  const its = attempted(reps.flatMap((r) => arr(obj(r.doc).items).map(obj)));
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
      ? c.pending.count - arr(c.pending.entries).filter((e) => changeAsked(c.status, obj(e))).length
      : arr(c.pending.entries).filter((e) => inScope(scope, obj(e).project) && !changeAsked(c.status, obj(e))).length
    : null;
  const L = obj(doc.limits);
  const reading = i.t('ui.reading_report');
  const meter = (/** @type {string} */ label, /** @type {import('../docs.js').Limit} */ u) => {
    const o = obj(u),
      pct = typeof o.used === 'number' && typeof o.allowed === 'number' && o.allowed > 0 ? (100 * o.used) / o.allowed : 0;
    return html`<div class="meterrow">
      <div class="row small"><span class="grow">${label}</span><span>${usedOf(i, u)}</span></div>
      <div class="meter"><i data-w="${Math.min(100, Math.round(pct))}"></i></div>
    </div>`;
  };
  const sub = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ vars = {}) => (wait ? reading : i.t(key, vars));
  const owMedian = ows.length === 1 ? ows[0].median_ms : outsideMedian(owItems);
  const redMerge = median(prs.map((p) => (typeof p.red_to_merge === 'number' ? p.red_to_merge * 1000 : null)));
  const share = (/** @type {number} */ part, /** @type {number} */ whole) => (whole ? i.pct(part / whole) : i.t('common.no_data'));
  const verdict = top
    ? html`<div class="verdict" data-top="${groups[top][0].reason}">
        <b>${i.t('garg.top', { reason: i.label('reason', groups[top][0].reason) })}</b> ${i.t('garg.top_n', { n: groups[top].length, of: es.length })}
      </div>`
    : html`<div class="verdict" data-top="">${i.t('garg.no_top')}</div>`;
  const tiles = [
    tile('merged', i.num(merged), i.t('garg.merged'), sub('garg.merged_d'), wait),
    tile('outside', i.dur(owMedian), i.t('garg.outside'), sub('garg.outside_d'), wait),
    tile('red-merge', prs.length ? i.dur(redMerge) : i.t('common.no_data'), i.t('garg.red_merge'), sub('garg.red_merge_d'), wait),
    tile(
      'first-round',
      share(prs.filter((p) => p.first_round_approved === true).length, prs.length),
      i.t('garg.first_round'),
      sub('garg.n_prs', { n: prs.length }),
      wait,
    ),
    tile('no-fix', share(noFix, its.length), i.t('garg.no_fix'), sub('garg.n_items', { n: its.length }), wait),
    tile('pending', pendingN == null ? i.t('common.none') : i.num(pendingN), i.t('garg.pending'), i.t('garg.pending_d')),
  ];
  return html`${heading(i, 'garg.title', scope, src(i, cmd(c, 'orq status + orq pending + orq report')))}
    <p class="lead">${i.t('garg.lead')}</p>
    <div class="grid g6">${tiles}</div>
    ${verdict}
    <div class="grid g2">
      <div class="card">
        <h2 class="mt0">${i.t('garg.who_waits')}</h2>
        ${
          gk.length
            ? gk.map((k) => {
                const e = groups[k][0];
                return html`<div
                  class="hbar"
                  data-group="${k}"
                  title="${i.list(groups[k].map((/** @type {{ project: string, item?: string | null }} */ x) => x.project + ' ' + x.item))}"
                >
                  <span class="small"
                    >${e.state === 'waits_for_person' ? i.t('garg.you_reason', { reason: i.label('reason', e.reason) }) : i.label('reason', e.reason)}</span
                  >${bar((100 * groups[k].length) / max, k === top)}<span class="val">${i.num(groups[k].length)}</span>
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
            ? html`<table class="small" data-key="gargalos-table-1">
                <thead>
                  <tr>
                    <th scope="col">${i.t('th.item')}</th>
                    <th scope="col">${i.t('th.waits')}</th>
                    <th scope="col" class="num">${i.t('th.total')}</th>
                    <th scope="col">${i.t('th.outside')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${owItems
                    .slice(-12)
                    .reverse()
                    .map(
                      (o) =>
                        html`<tr data-wait="${o.item}">
                          <td class="mono">${o.item}</td>
                          <td>
                            ${i.list(
                              arr(o.waits)
                                .map(obj)
                                .map((w) =>
                                  w.kind === 'merge'
                                    ? i.t('garg.wait_merge', { d: i.dur(w.ms) })
                                    : i.t('garg.wait_stop', {
                                        phase: i.label('phase', w.phase),
                                        result: i.label('result', w.result),
                                        d: typeof w.ms === 'number' ? i.dur(w.ms) : i.t('garg.open'),
                                      }),
                                ),
                            )}
                          </td>
                          <td class="num">${i.dur(o.waited_ms)}</td>
                          <td>${handActions(i, o.outside_actions)}</td>
                        </tr>`,
                    )}
                </tbody>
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
