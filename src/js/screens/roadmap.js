// @ts-check
// Roadmap: the queue file's lists, in the file's order, read from orq status. A list orq adds
// later shows in "other" instead of vanishing.
import { html } from '../html.js';
import { arr, obj, LISTS } from '../contract.js';
import { src, inScope, heading, itemOf, off, cardBadge, phaseMeta, titleOf, displayIdOf } from '../ui.js';
import { detailKey, detailPanel } from './detail.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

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
        const it = itemOf(doc, e.project, e.item);
        const k = detailKey(e);
        return html`<div
          class="ri"
          data-entry="${k}"
          data-act="detail"
          data-v="${k}"
          data-key="${'card ' + k}"
          tabindex="0"
          role="button"
          aria-haspopup="dialog"
        >
          <span class="muted small">${n + 1}</span>${
            displayIdOf(it)
              ? html`<span class="mono small nowrap" data-display-id>${displayIdOf(it)}</span>`
              : html`<span class="mono small nowrap">${e.project} ${e.item}</span>`
          }${titleOf(it) ? html`<span class="ttl grow" title="${titleOf(it)}" data-title>${titleOf(it)}</span>` : html`<span class="grow"></span>`}${
            e.reason && e.reason !== 'not_in_now' ? html`<span class="small muted" data-reason>${i.label('reason', e.reason)}</span>` : ''
          }${cardBadge(i, e, it.last_row, it.step)}${phaseMeta(i, e, it.last_row, it.step)}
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
    <div class="row mt12">${off(i, 'roadmap.move', 'roadmap.move_tip')}${off(i, 'roadmap.new_item', 'roadmap.new_item_tip', 'tag.control')}</div>
    ${detailPanel(c)}`;
}
