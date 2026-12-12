// @ts-check
// Roadmap: the queue file's lists, in the file's order, read from orq status. A list orq adds
// later shows in "other" instead of vanishing.
import { html } from '../html.js';
import { arr, obj, LISTS } from '../contract.js';
import { src, inScope, heading, itemOf, entryTitle, off, gapList, phaseBadge } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** An item card as a badge: complete, or what it lacks (orq's text as the tip). @param {import('../ui.js').I18n} i @param {import('../docs.js').Card} card */
function cardBadge(i, card) {
  if (card.complete === true) return html`<span class="badge">${i.t('roadmap.card_ok', { n: card.criteria })}</span>`;
  if (card.complete === false) return html`<span class="badge warn" title="${card.text}">${i.t('board.card_gaps', { gaps: gapList(i, card.gaps) })}</span>`;
  return '';
}

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  const entries = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project));
  const others = entries.filter((e) => !(/** @type {readonly unknown[]} */ (LISTS).includes(e.list)));
  const lane = (/** @type {string} */ id, /** @type {Partial<import('../docs.js').StatusEntry>[]} */ l) =>
    html`<section class="lane" data-lane="${id}">
      <div class="row"><b class="grow">${i.t('lane.' + id)}</b><span class="muted small">${i.t('roadmap.n_items', { n: l.length })}</span></div>
      <div class="muted small">${i.t('lane.' + id + '.hint')}</div>
      ${l.map((e, n) => {
        const it = itemOf(doc, e.project, e.item),
          card = obj(it.card);
        const st =
          e.state === 'done' ? 'good' : e.state === 'waits_for_person' ? 'crit' : e.state === 'running' ? 'info' : e.reason === 'not_in_now' ? '' : 'warn';
        return html`<div class="ri static" data-entry="${e.project + '/' + e.item}">
          <span class="muted small">${n + 1}</span><span class="mono small nowrap">${e.project} ${e.item}</span
          ><span class="t small muted" title="${it.areas || ''}">${it.areas || ''}</span>${
            (e.state === 'running' && phaseBadge(i, e, it.last_row)) || html`<span class="badge ${st}" title="${e.text}">${entryTitle(i, e)}</span>`
          }${cardBadge(i, card)}
        </div>`;
      })}${l.length ? '' : html`<p class="muted small mt8">${i.t('roadmap.none')}</p>`}
    </section>`;
  return html`${heading(i, 'roadmap.title', scope, src(i, 'orq status --json'))}
    <p class="lead">${i.t('roadmap.lead')}</p>
    <div class="lanes">
      ${LISTS.slice().map((id) =>
        lane(
          id,
          entries.filter((e) => e.list === id),
        ),
      )}
    </div>
    ${others.length ? html`<div class="lanes one mt12">${lane('other', others)}</div>` : ''}
    <div class="row mt12">${off(i, 'roadmap.move', 'roadmap.move_tip')}${off(i, 'roadmap.new_item', 'roadmap.new_item_tip', 'tag.control')}</div>`;
}
