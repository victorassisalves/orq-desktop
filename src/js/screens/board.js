// @ts-check
// Board: one column per orq status state, or, by phase (pipeline.js), Na fila, one per step and
// Concluído. Order is the queue file's, Concluído's from its end (the newest first); nobody drags
// cards here. A long list shows PAGE cards and "Ver mais"; Rodando is never cut.
import { html } from '../html.js';
import { arr, obj, COLUMNS, columnOf } from '../contract.js';
import {
  src,
  cmd,
  inScope,
  heading,
  limitBadge,
  usedOf,
  itemOf,
  baseBadge,
  STAGES,
  stageOf,
  cardBadge,
  phaseMeta,
  titleOf,
  displayIdOf,
  idTitle,
  closureText,
} from '../ui.js';
import { detailKey, detailPanel } from './detail.js';
import { passes, historyOf, historyShown } from '../filters.js';
import { scopeOf, activeIn, countOf, emptyState } from './fbar.js';
import { PIPELINE_STEPS, STEP_INFO, PHASE_COLUMNS, pipeOf, pipeTrack, phaseColumnOf, boardByOf, boardEntry } from '../pipeline.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

const stateCls = (/** @type {Partial<import('../docs.js').StatusEntry>} */ e) =>
  e.state === 'waits_for_person' ? 'bad' : e.state === 'done' ? 'ok' : e.state === 'running' ? 'run' : 'wait';

/**
 * A running card's "ao vivo", only when its orq watch lists a running session (app.js reads it):
 * opens its panel on the "Ao vivo" section (orq watch, orq item 117). Hidden from screen readers: the card itself opens the same panel, where the section
 * sits right under the title while the item runs.
 * @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>} e
 */
function liveHint(c, e) {
  if (e.state !== 'running' || !(c.liveHints && c.liveHints.has(detailKey(e)))) return '';
  const { i } = c;
  return html`<span class="livehint" aria-hidden="true" data-act="detail-live" data-v="${detailKey(e)}" title="${i.t('live.hint_tip')}"
    ><i></i>${i.t('live.hint')}</span
  >`;
}

/**
 * A short card: the id, the phase or state badge, the phase track, and the reason it waits; the
 * rest opens in the side panel (detail.js) on a click or Enter. A card that waits for you says
 * its reason once, in the track's "parou no…" line.
 * @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>} e
 */
function card(c, e) {
  const { i } = c;
  const it = itemOf(c.status, e.project, e.item);
  const k = detailKey(e);
  const pipe = pipeOf(i, e, it.last_row, it.step);
  const reasonLine =
    pipe && (pipe.mode === 'stop' || pipe.mode === 'you')
      ? ''
      : e.reason
        ? html`<div class="small muted mt4" data-reason>${i.label('reason', e.reason)}</div>`
        : '';
  const closed = closureText(i, e);
  return html`<div
    class="kc ${stateCls(e)}"
    data-entry="${k}"
    data-state="${e.state}"
    data-act="detail"
    data-v="${k}"
    data-key="${'card ' + k}"
    tabindex="0"
    role="button"
    aria-haspopup="dialog"
  >
    ${
      idTitle(it)
        ? html`<div class="t idt" title="${idTitle(it)}">
            <span class="mono" data-display-id>${displayIdOf(it)}</span>${titleOf(it) ? html` - <span data-title>${titleOf(it)}</span>` : ''}
          </div>`
        : html`<div class="t"><span class="mono">${e.project} ${e.item}</span></div>
            ${titleOf(it) ? html`<div class="ttl" title="${titleOf(it)}" data-title>${titleOf(it)}</div>` : ''}`
    }
    <div class="m">${cardBadge(i, e, it.last_row, it.step)}${liveHint(c, e)}</div>
    ${phaseMeta(i, e, it.last_row, it.step)} ${pipeTrack(i, pipe)} ${reasonLine}${closed ? html`<div class="small muted mt4" data-closure>${closed}</div>` : ''}
  </div>`;
}

/** How many cards a list shows at first, and how many more each "Ver mais" adds. */
export const PAGE = 10;

/**
 * The first cards of a list and, when it is longer than PAGE, how to see more or fewer. The
 * column's header keeps the whole count.
 * @param {Ctx} c @param {string} key the list: a column id, or `out-` and the group
 * @param {Partial<import('../docs.js').StatusEntry>[]} l
 * @param {(c: Ctx, e: Partial<import('../docs.js').StatusEntry>) => any} draw
 */
function paged(c, key, l, draw) {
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

/**
 * Running, split by where each run is (stageOf): one stacked group per stage that has a card,
 * in STAGES order, with its header and count.
 * @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>[]} l
 */
function stages(c, l) {
  const { i } = c;
  const by = (/** @type {string} */ s) =>
    l.filter((e) => {
      const it = itemOf(c.status, e.project, e.item);
      return stageOf(e, it.last_row, it.step) === s;
    });
  return STAGES.filter((s) => by(s).length).map(
    (s) =>
      html`<section class="stage" data-stage="${s}">
        <header><span>${i.t('stage.' + s)}</span><span class="n">${i.num(by(s).length)}</span></header>
        ${by(s).map((e) => card(c, e))}
      </section>`,
  );
}

/**
 * The done items outside the queue file (orq item 135; ADR-017, question c), at the end of
 * Concluído: "Fora da fila", open, and "Fechados na migração", folded. A search that finds
 * something here opens its group. orq gives no PR for the ones without a `closure`.
 * @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>[]} l
 */
function outGroups(c, l) {
  const { i } = c;
  const searching = !!(c.filter && c.filter.q.trim());
  return /** @type {const} */ (['merged', 'migration']).map((g) => {
    const mine = l.filter((e) => (e.closure ? 'migration' : 'merged') === g);
    if (!mine.length) return '';
    const open = searching || (c.outOpen ? c.outOpen[g] : g === 'merged');
    return html`<section class="stage outg" data-out="${g}">
      <button
        class="outh"
        data-act="out-open"
        data-v="${g}"
        data-key="${'out ' + g}"
        aria-expanded="${open ? 'true' : 'false'}"
        title="${g === 'merged' ? i.t('board.out_merged_tip') : i.t('board.out_migration_tip')}"
      >
        <span><span aria-hidden="true">${open ? '▾ ' : '▸ '}</span>${g === 'merged' ? i.t('board.out_merged') : i.t('board.out_migration')}</span
        ><span class="n">${i.num(mine.length)}</span>
      </button>
      ${open ? paged(c, 'out-' + g, mine, outCard) : ''}
    </section>`;
  });
}

/** One of them: its id and title (the number alone without a title) and how it left. @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>} e */
function outCard(c, e) {
  const { i } = c;
  const it = itemOf(c.status, e.project, e.item);
  const k = detailKey(e);
  const id = displayIdOf(it) || e.project + ' ' + e.item;
  const t = titleOf(it);
  return html`<div
    class="kc ok"
    data-entry="${k}"
    data-state="${e.state}"
    data-act="detail"
    data-v="${k}"
    data-key="${'card ' + k}"
    tabindex="0"
    role="button"
    aria-haspopup="dialog"
  >
    <div class="t idt" title="${t ? id + ' - ' + t : id}"><span class="mono">${id}</span>${t ? html` - <span data-title>${t}</span>` : ''}</div>
    <div class="small muted mt4" data-left>${closureText(i, e) || i.label('list', 'unlisted')}</div>
  </div>`;
}

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  const all = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project));
  // The board is the execution: Now only. Next and Later are planning, on the Roadmap.
  // A merge that waits for you is in Espera você, even while its orq run is alive (pipeline.js boardEntry).
  const entries = all.filter((e) => e.list === 'now').map((e) => boardEntry(c.pending, e));
  const later = all.filter((e) => e.list === 'next' || e.list === 'later').length;
  const head = heading(i, 'board.title', scope, src(i, cmd(c, 'orq status --json')));
  const toRoadmap = later
    ? html`<p class="small muted" data-later="${later}">
        ${i.t('board.later', { n: later })} <button class="btn link sm" data-act="go" data-v="roadmap">${i.t('board.see_roadmap')}</button>
      </p>`
    : '';
  const outAll = c.onlyQueue ? [] : historyOf(doc, scope);
  if (!entries.length && !outAll.length) {
    return html`${head}${toRoadmap}${detailPanel(c)}
      <div class="card" data-empty="board">
        <b>${scope === 'all' ? i.t('board.empty') : i.t('board.empty_project', { project: scope })}</b>
        <p class="small muted">${i.t('board.empty_hint', { file: doc.file })}</p>
      </div>`;
  }
  const L = obj(doc.limits);
  const byPhase = boardByOf(c.boardBy) === 'phase';
  // `out` (Next and Later) is not on the board; a Now entry orq would put there shows in `other`.
  const colOf = (/** @type {Partial<import('../docs.js').StatusEntry>} */ e) => {
    if (byPhase) {
      const it = itemOf(c.status, e.project, e.item);
      return phaseColumnOf(i, e, it.last_row, it.step);
    }
    return columnOf(e) === 'out' ? 'other' : columnOf(e);
  };
  const cols = byPhase
    ? PHASE_COLUMNS
    : [...COLUMNS.map((x) => x.id).filter((id) => id !== 'out'), 'other'].filter((id) => id !== 'other' || entries.some((e) => colOf(e) === 'other'));
  const steps = /** @type {readonly string[]} */ (PIPELINE_STEPS);
  const colHead = (/** @type {string} */ id) => {
    if (!byPhase) return i.t('col.' + id);
    if (id === 'queue') return i.t('col.queue');
    if (id === 'done') return i.t('col.done');
    const info = STEP_INFO[/** @type {import('../pipeline.js').Step} */ (id)];
    return steps.includes(id) && info ? html`<span class="colstep ${info.cls}">${i.t(info.key)}</span>` : id;
  };
  // The filters narrow the cards; the "waits for you" banner always counts them all.
  const fs = scopeOf(c);
  const fa = activeIn(c);
  const shown = fa ? entries.filter((e) => passes(fs, e)) : entries;
  const out = fa ? historyShown(fs, outAll) : outAll;
  const inCol = (/** @type {string} */ id, l = shown) => l.filter((e) => colOf(e) === id);
  const person = inCol('waits_for_person', entries);
  const hidden = fa ? person.filter((e) => !passes(fs, e)).length : 0;
  const problems = arr(doc.projects)
    .map(obj)
    .filter((p) => p.problem && inScope(scope, p.name));
  return html`${head}
    <p class="lead">${i.t('board.lead')}</p>
    ${toRoadmap}
    <div class="row mb10">
      ${limitBadge(i, 'limit.wip', L.wip)}${limitBadge(i, 'limit.sessions', L.sessions)}${limitBadge(i, 'limit.runners', L.runners)}<span
        class="small muted mono"
        >${doc.file}</span
      >
    </div>
    ${doc.item_locks_error ? html`<div class="attention"><b>${i.t('board.locks_error')}</b> <span class="mono small">${doc.item_locks_error}</span></div>` : ''}
    ${problems.map((p) => html`<div class="attention"><b>${i.t('board.project_unread', { project: p.name })}</b> <span class="mono small" lang="en">${p.problem}</span></div>`)}
    ${
      person.length
        ? html`<div class="attention" data-attention="person">
            <b>${i.t('board.waiting_you', { n: person.length })}</b> <span class="muted small">${i.t('board.waiting_you_hint')}</span>
            <button class="btn sm" data-act="go" data-v="inbox">${i.t('board.open_inbox')}</button>${
              hidden
                ? html` <span class="small" data-hidden-by-filters="${hidden}">· ${i.t('filter.hidden', { n: hidden })}</span>
                    <button class="btn link sm" data-act="f-clear" data-key="f-clear-banner">${i.t('filter.show')}</button>`
                : ''
            }
          </div>`
        : ''
    }
    ${
      fa && !shown.length && !out.length
        ? emptyState(c)
        : html`<div class="boardwrap" data-key="board-columns">
            <div class="board cols-${cols.length}${byPhase ? ' byphase' : ''}" data-board-by="${byPhase ? 'phase' : 'state'}">
              ${cols.map((id) => {
                const l = inCol(id);
                const o = id === 'done' ? out : [];
                const total = inCol(id, entries).length + (id === 'done' ? outAll.length : 0);
                return html`<section class="col" data-col="${id}">
                  <header><span>${colHead(id)}</span><span class="n">${countOf(c, l.length + o.length, total)}</span></header>
                  <div class="cards">
                    ${
                      !l.length && !o.length
                        ? html`<span class="muted small pad6">${i.t('common.none_item')}</span>`
                        : id === 'running' && !byPhase
                          ? stages(c, l)
                          : html`${paged(c, id, id === 'done' ? [...l].reverse() : l, card)}${outGroups(c, o)}`
                    }
                  </div>
                </section>`;
              })}
            </div>
          </div>`
    }
    <h2>${i.t('board.projects')}</h2>
    <table class="small" data-key="board-table-1">
      <thead>
        <tr>
          <th scope="col">${i.t('th.project')}</th>
          <th scope="col">${i.t('th.path')}</th>
          <th scope="col">${i.t('th.in_progress')}</th>
          <th scope="col">${i.t('th.base')}</th>
          <th scope="col">${i.t('th.card_gate')}</th>
        </tr>
      </thead>
      <tbody>
        ${arr(doc.projects)
          .map(obj)
          .filter((p) => inScope(scope, p.name))
          .map(
            (p) =>
              html`<tr data-project="${p.name}">
                <td>${p.name}</td>
                <td class="mono">${p.path}</td>
                <td>
                  ${usedOf(i, p.wip)}${arr(p.in_progress).length ? html` <span class="mono">${i.t('ui.paren', { x: i.list(arr(p.in_progress).map(String)) })}</span>` : ''}
                </td>
                <td>${baseBadge(i, p)}</td>
                <td>${p.card_gate ? i.t('common.yes') : i.t('common.no')}</td>
              </tr>`,
          )}
      </tbody>
    </table>
    ${detailPanel(c)}`;
}
