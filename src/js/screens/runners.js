// @ts-check
// Slots, PR and CI: slots from orq status; fix rounds and PRs from orq report.
import { html } from '../html.js';
import { arr, obj } from '../contract.js';
import { src, cmd, inScope, heading, limitBadge, median, latestStart, byNewest, loading, seal } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  const L = obj(doc.limits),
    slots = obj(doc.slots);
  const wait = c.reports == null;
  const reps = (c.reports || []).filter((r) => inScope(scope, r.project));
  const items = reps.flatMap((r) => arr(obj(r.doc).items).map((it) => ({ project: r.project, it: obj(it) })));
  const byItem = new Map(items.map((x) => [x.project + '/' + x.it.item, latestStart(x.it)]));
  const fixRows = items
    .filter((x) => arr(x.it.rounds).length)
    .sort((a, b) => byNewest(latestStart(a.it), latestStart(b.it)))
    .slice(0, 12);
  const prRows = reps
    .flatMap((r) =>
      arr(obj(obj(r.doc).shipcraft).items)
        .map(obj)
        .flatMap((si) => arr(si.prs).map((pr) => ({ project: r.project, item: si.item, pr: obj(pr) }))),
    )
    .sort((a, b) => byNewest(byItem.get(a.project + '/' + a.item) || '', byItem.get(b.project + '/' + b.item) || '') || (b.pr.pr || 0) - (a.pr.pr || 0))
    .slice(0, 10);
  const merges = reps.flatMap((r) =>
    arr(obj(obj(r.doc).outside_waits).items).flatMap((o) =>
      arr(obj(o).waits)
        .map(obj)
        .filter((w) => w.kind === 'merge')
        .map((w) => w.ms),
    ),
  );
  const cell = (/** @type {import('../docs.js').Slot} */ s, /** @type {string} */ kind) => {
    const sl = obj(s),
      busy = sl.state && sl.state !== 'free';
    return html`<div class="slot${busy ? ' busy' : ''}" data-slot="${kind + '-' + sl.index}">
      <b>${i.t('runners.slot_name', { kind: i.label('slotkind', kind), n: sl.index })}</b>
      <span class="muted small">${busy ? i.label('slot', sl.state) + (sl.pid != null ? i.t('proj.pid', { pid: sl.pid }) : '') : i.t('slot.free')}</span
      >${sl.session_dir ? html`<div class="small mono break">${sl.session_dir}</div>` : ''}${sl.detail ? html`<div class="small" lang="en">${sl.detail}</div>` : ''}
    </div>`;
  };
  const slotCard = (/** @type {string} */ key, /** @type {string} */ limit, /** @type {'runners' | 'sessions'} */ k, /** @type {string} */ kind) =>
    html`<div class="card">
      <div class="row">
        <h2 class="grow m0">${i.t(key)}</h2>
        ${limitBadge(i, limit, L[k])}
      </div>
      <div class="slots mt8">${arr(slots[k]).map((s) => cell(s, kind))}</div>
    </div>`;
  return html`${heading(i, 'runners.title', scope, src(i, cmd(c, 'orq status + orq report')))}
    <p class="lead">${i.t('runners.lead')}</p>
    <div class="grid g2">
      ${slotCard('runners.runner_slots', 'limit.runners', 'runners', 'runner')}${slotCard('runners.session_slots', 'limit.sessions', 'sessions', 'session')}
    </div>
    <div class="grid g2 mt12">
      <div class="card">
        <h2 class="mt0">${i.t('runners.fix_rounds')} ${src(i, cmd(c, 'orq report: rounds[]'))}</h2>
        ${
          wait
            ? html`<p class="small">${loading(i)}</p>`
            : fixRows.length
              ? html`<table class="small" data-key="runners-table-1">
                  <thead>
                    <tr>
                      <th scope="col">${i.t('th.item')}</th>
                      <th scope="col">${i.t('th.ci')}</th>
                      <th scope="col">${i.t('th.review')}</th>
                      <th scope="col">${i.t('th.rounds')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${fixRows.map(
                      ({ project, it }) =>
                        html`<tr data-fix="${project + '/' + it.item}">
                          <td class="mono">${project} ${it.item}</td>
                          <td>${i.num(it.ci_fix_rounds)}</td>
                          <td>${i.num(it.review_fix_rounds)}</td>
                          <td>
                            ${i.list(
                              arr(it.rounds)
                                .map(obj)
                                .map((x) => i.t('runners.round', { reason: i.label('round', x.reason), last: i.label('result', x.last) })),
                            )}
                          </td>
                        </tr>`,
                    )}
                  </tbody>
                </table>`
              : html`<p class="muted small">${i.t('runners.no_rounds')}</p>`
        }
      </div>
      <div class="card">
        <h2 class="mt0">${i.t('runners.merged_prs')} ${src(i, cmd(c, 'orq report: shipcraft.prs[]'))}</h2>
        <p class="small" data-merge-median>${wait ? loading(i) : i.t('runners.merge_median', { d: i.dur(median(merges)), n: merges.length })}</p>
        ${
          wait
            ? ''
            : prRows.length
              ? html`<table class="small" data-key="runners-table-2">
                  <thead>
                    <tr>
                      <th scope="col">${i.t('th.pr')}</th>
                      <th scope="col">${i.t('th.item')}</th>
                      <th scope="col">${i.t('th.review_rounds')}</th>
                      <th scope="col">${i.t('th.first_round')}</th>
                      <th scope="col" class="num">${i.t('th.red_to_merge')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${prRows.map(
                      ({ project, item, pr }) =>
                        html`<tr data-pr-row="${pr.pr}">
                          <td>${i.t('inbox.pr', { pr: pr.pr })}</td>
                          <td class="mono">${project} ${item}</td>
                          <td>${i.num(pr.rounds)}</td>
                          <td>
                            ${pr.first_round_approved === true ? i.t('common.yes') : pr.first_round_approved === false ? i.t('common.no') : i.t('common.none')}
                          </td>
                          <td class="num">${i.dur(typeof pr.red_to_merge === 'number' ? pr.red_to_merge * 1000 : null)}</td>
                        </tr>`,
                    )}
                  </tbody>
                </table>`
              : html`<p class="muted small">${i.t('runners.no_prs')}</p>`
        }
      </div>
    </div>
    <div class="card mt12">
      <div class="row">
        <h2 class="grow m0">${i.t('runners.releases')}</h2>
        ${seal(i, 'runners.releases_tip', 'tag.later')}
      </div>
    </div>`;
}
