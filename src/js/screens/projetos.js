// @ts-check
// Projects: each project of the queue and what orq status reads of each item.
import { html } from '../html.js';
import { arr, obj, isHistory } from '../contract.js';
import { src, cmd, inScope, heading, limitBadge, lastRowText, baseBadge, gapList } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** The card_gate and base badges of a project. @param {Ctx} c @param {Partial<import('../docs.js').StatusProject>} p */
function badges(c, p) {
  const { i } = c;
  const gate = p.card_gate ? html`<span class="badge">${i.t('th.card_gate')}</span>` : '';
  return html`${gate}${baseBadge(i, p)}`;
}

/** An item's lock: held or free, with its pid; or why it could not be read. @param {Ctx} c @param {Partial<import('../docs.js').Lock> | null} l @param {Partial<import('../docs.js').StatusItem>} it */
function lockText(c, l, it) {
  const { i } = c;
  if (!l) return it.item_lock_error ? html`<span lang="en">${it.item_lock_error}</span>` : i.t('common.none_item');
  const pid = l.pid != null ? i.t('proj.pid', { pid: l.pid }) : '';
  return html`<span data-lock="${l.held ? 'held' : 'free'}">${l.held ? i.t('proj.lock_held') : i.t('proj.lock_free')}${pid}</span>`;
}

/** An item card: complete with its criteria, or what it lacks. @param {Ctx} c @param {import('../docs.js').Card} card */
function cardText(c, card) {
  const { i } = c;
  if (card.complete === true) return i.t('proj.card_complete', { n: card.criteria });
  if (card.complete === false) return i.t('proj.card_missing', { gaps: gapList(i, card.gaps) });
  return i.t('common.none');
}

/** How many done items outside the queue file the table leaves out, when there are any. @param {Ctx} c @param {number} n */
const outLine = (c, n) => (n ? html`<p class="small muted" data-history="${n}">${c.i.t('proj.history', { n })}</p>` : '');

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  // orq item 135: `items` also has the journal's. The done ones outside the queue file are the Board's.
  const history = new Set(
    arr(doc.entries)
      .map(obj)
      .filter(isHistory)
      .map((e) => e.project + '/' + e.item),
  );
  const past = (/** @type {unknown} */ p, /** @type {Partial<import('../docs.js').StatusItem>} */ it) => history.has(p + '/' + it.id);
  const projects = arr(doc.projects)
    .map(obj)
    .filter((p) => inScope(scope, p.name));
  return html`${heading(i, 'proj.title', 'all', src(i, cmd(c, 'orq status --json')))}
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
          ${p.problem ? html`<div class="attention"><b>${i.t('proj.unread')}</b> <span class="mono small" lang="en">${p.problem}</span></div>` : ''}
          <table class="small" data-key="${'projetos-table ' + p.name}">
            <thead>
              <tr>
                <th scope="col">${i.t('th.item')}</th>
                <th scope="col">${i.t('th.areas')}</th>
                <th scope="col">${i.t('th.last_row')}</th>
                <th scope="col">${i.t('th.item_lock')}</th>
                <th scope="col">${i.t('th.worktree')}</th>
                <th scope="col">${i.t('th.branches')}</th>
                <th scope="col">${i.t('th.card')}</th>
              </tr>
            </thead>
            <tbody>
              ${arr(p.items)
                .map(obj)
                .filter((it) => !past(p.name, it))
                .map((it) => {
                  const l = it.item_lock ? obj(it.item_lock) : null,
                    card = obj(it.card);
                  return html`<tr data-item="${p.name + '/' + it.id}">
                    <td class="mono">${it.id}</td>
                    <td>${it.areas || '*'}</td>
                    <td>${lastRowText(i, it.last_row) || i.t('common.none_f')}</td>
                    <td>${lockText(c, l, it)}</td>
                    <td class="mono">${it.worktree || i.t('common.none')}</td>
                    <td class="mono">${arr(it.branches).length ? i.list(arr(it.branches).map(String)) : i.t('common.none')}</td>
                    <td>${cardText(c, card)}${it.item_file_error ? html`<div class="warn-text" lang="en">${it.item_file_error}</div>` : ''}</td>
                  </tr>`;
                })}
            </tbody>
          </table>
          ${outLine(c, arr(p.items).filter((it) => past(p.name, obj(it))).length)}
        </div>`,
    )}`;
}
