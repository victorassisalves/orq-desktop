// @ts-check
// "Ver mais": a long list shows its first cards, and more on request (Board columns, the Roadmap's Done).
import { html } from '../html.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

/** How many cards a list shows at first, and how many more each "Ver mais" adds. */
export const PAGE = 10;

/**
 * The first cards of a list and, when it is longer than PAGE, how to see more or fewer. The
 * list's header keeps the whole count.
 * @param {Ctx} c @param {string} key the list: a Board column id, or `roadmap-done`
 * @param {Partial<import('../docs.js').StatusEntry>[]} l
 * @param {(c: Ctx, e: Partial<import('../docs.js').StatusEntry>) => any} draw
 */
export function paged(c, key, l, draw) {
  const { i } = c;
  const n = (c.more && c.more[key]) || PAGE;
  const left = l.length - n;
  const cards = l.slice(0, n).map((e) => draw(c, e));
  if (l.length <= PAGE) return cards;
  return html`${cards}
    <div class="morerow" data-more="${key}">
      ${
        left > 0
          ? html`<button class="btn link sm" data-act="more" data-v="${key}" data-key="${'more ' + key}">
              ${i.t('board.more', { n: Math.min(PAGE, left), left })}
            </button>`
          : ''
      }
      ${n > PAGE ? html`<button class="btn link sm" data-act="less" data-v="${key}" data-key="${'less ' + key}">${i.t('board.less')}</button>` : ''}
    </div>`;
}
