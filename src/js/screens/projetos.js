// @ts-check
// Projects: each project of the queue and what orq status reads of each item.
import { html } from '../html.js';
import { arr, obj } from '../contract.js';
import { src, inScope, heading, limitBadge, lastRowText } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** The card_gate and base badges of a project. @param {Ctx} c @param {Record<string, any>} p */
function badges(c, p) {
  const { i } = c;
  const gate = p.card_gate ? html`<span class="badge">${i.t('th.card_gate')}</span>` : '';
  const base = p.stale_base_behind
    ? html`<span class="badge warn" title="${p.stale_base_detail}">${i.t('board.behind', { n: p.stale_base_behind })}</span>`
    : html`<span class="badge">${i.t('proj.base', { base: i.label('base', p.stale_base) })}</span>`;
  return html`${gate}${base}`;
}

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  const projects = arr(doc.projects)
    .map(obj)
    .filter((p) => inScope(scope, p.name));
  return html`${heading(i, 'proj.title', 'all', src(i, 'orq status --json'))}
    <p class="lead">${i.t('proj.lead')}</p>
    ${projects.length ? '' : html`<p class="muted" data-empty="projects">${i.t('proj.none')}</p>`}
    ${projects.map(
      (p) =>
        html`<div class="card mb12" data-project="${p.name}">
          <div class="row">
            <h2 class="grow m0">${p.name}</h2>
            ${limitBadge(i, 'limit.wip', p.wip)}${badges(c, p)}
          </div>
          <p class="small mono muted">${p.path}</p>
          ${p.problem ? html`<div class="attention"><b>${i.t('proj.unread')}</b> <span class="mono small">${p.problem}</span></div>` : ''}
          <table class="small">
            <tr>
              <th>${i.t('th.item')}</th>
              <th>${i.t('th.areas')}</th>
              <th>${i.t('th.last_row')}</th>
              <th>${i.t('th.item_lock')}</th>
              <th>${i.t('th.worktree')}</th>
              <th>${i.t('th.branches')}</th>
              <th>${i.t('th.card')}</th>
            </tr>
            ${arr(p.items)
              .map(obj)
              .map((it) => {
                const l = it.item_lock ? obj(it.item_lock) : null,
                  card = obj(it.card);
                return html`<tr data-item="${p.name + '/' + it.id}">
                  <td class="mono">${it.id}</td>
                  <td>${it.areas || '*'}</td>
                  <td>${lastRowText(i, it.last_row) || i.t('common.none_f')}</td>
                  <td>
                    ${l ? html`<span data-lock="${l.held ? 'held' : 'free'}">${l.held ? i.t('proj.lock_held') : i.t('proj.lock_free')}${l.pid != null ? i.t('proj.pid', { pid: l.pid }) : ''}</span>` : it.item_lock_error || i.t('common.none_item')}
                  </td>
                  <td class="mono">${it.worktree || i.t('common.none')}</td>
                  <td class="mono">${arr(it.branches).join(', ') || i.t('common.none')}</td>
                  <td>
                    ${card.complete === true ? i.t('proj.card_complete', { n: card.criteria }) : card.complete === false ? i.t('proj.card_missing', { gaps: arr(card.gaps).join(', ') }) : i.t('common.none')}${it.item_file_error ? html`<div class="warn-text">${it.item_file_error}</div>` : ''}
                  </td>
                </tr>`;
              })}
          </table>
        </div>`,
    )}`;
}
