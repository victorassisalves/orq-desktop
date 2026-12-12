// @ts-check
// Board: one column per orq status state. Order is the queue file's; nobody drags cards here.
import { html } from '../html.js';
import { arr, obj, COLUMNS, columnOf } from '../contract.js';
import { src, inScope, heading, limitBadge, usedOf, itemOf, entryTitle, gapList, baseBadge, STAGES, stageOf, phaseBadge, areaChips } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */

const stateCls = (/** @type {Partial<import('../docs.js').StatusEntry>} */ e) =>
  e.state === 'waits_for_person' ? 'bad' : e.state === 'done' ? 'ok' : e.state === 'running' ? 'run' : 'wait';

/** @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>} e */
function card(c, e) {
  const { i } = c;
  const it = itemOf(c.status, e.project, e.item);
  const cardInfo = obj(it.card);
  const gaps = arr(cardInfo.gaps);
  const meta = [
    phaseBadge(i, e, it.last_row),
    areaChips(it.areas),
    e.answer ? html`<span>${i.t('board.answer', { choice: i.label('choice', e.answer) })}</span>` : '',
  ];
  return html`<div class="kc ${stateCls(e)}" data-entry="${e.project + '/' + e.item}" data-state="${e.state}">
    <div class="t"><span class="mono">${c.scope === 'all' ? e.project + ' ' : ''}${e.item}</span>${i.t('ui.dot_sep')}${entryTitle(i, e)}</div>
    <div class="m"><span>${i.label('list', e.list)}</span>${meta}</div>
    <div class="st mono" lang="en" title="${i.t('board.orq_text')}">${e.text}</div>
    ${cardInfo.complete === false && gaps.length ? html`<div class="small warn-text">${i.t('board.card_gaps', { gaps: gapList(i, gaps) })}</div>` : ''}
    ${it.item_file_error ? html`<div class="small warn-text">${i.t('board.item_file', { why: it.item_file_error })}</div>` : ''}
  </div>`;
}

/**
 * Running, split by where each run is (stageOf): one stacked group per stage that has a card,
 * in STAGES order, with its header and count.
 * @param {Ctx} c @param {Partial<import('../docs.js').StatusEntry>[]} l
 */
function stages(c, l) {
  const { i } = c;
  const by = (/** @type {string} */ s) => l.filter((e) => stageOf(e, itemOf(c.status, e.project, e.item).last_row) === s);
  return STAGES.filter((s) => by(s).length).map(
    (s) =>
      html`<section class="stage" data-stage="${s}">
        <header><span>${i.t('stage.' + s)}</span><span class="n">${i.num(by(s).length)}</span></header>
        ${by(s).map((e) => card(c, e))}
      </section>`,
  );
}

/** @param {Ctx} c */
export function render(c) {
  const { i, status: doc, scope } = c;
  const all = arr(doc.entries)
    .map(obj)
    .filter((e) => inScope(scope, e.project));
  // The board is the execution: Now only. Next and Later are planning, on the Roadmap.
  const entries = all.filter((e) => e.list === 'now');
  const later = all.filter((e) => e.list === 'next' || e.list === 'later').length;
  const head = heading(i, 'board.title', scope, src(i, 'orq status --json'));
  const toRoadmap = later
    ? html`<p class="small muted" data-later="${later}">
        ${i.t('board.later', { n: later })} <button class="btn link sm" data-act="go" data-v="roadmap">${i.t('board.see_roadmap')}</button>
      </p>`
    : '';
  if (!entries.length) {
    return html`${head}${toRoadmap}
      <div class="card" data-empty="board">
        <b>${scope === 'all' ? i.t('board.empty') : i.t('board.empty_project', { project: scope })}</b>
        <p class="small muted">${i.t('board.empty_hint', { file: doc.file })}</p>
      </div>`;
  }
  const L = obj(doc.limits);
  // `out` (Next and Later) is not on the board; a Now entry orq would put there shows in `other`.
  const colOf = (/** @type {Partial<import('../docs.js').StatusEntry>} */ e) => (columnOf(e) === 'out' ? 'other' : columnOf(e));
  const cols = [...COLUMNS.map((x) => x.id).filter((id) => id !== 'out'), 'other'].filter((id) => id !== 'other' || entries.some((e) => colOf(e) === 'other'));
  const inCol = (/** @type {string} */ id) => entries.filter((e) => colOf(e) === id);
  const person = inCol('waits_for_person');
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
            <button class="btn sm" data-act="go" data-v="inbox">${i.t('board.open_inbox')}</button>
          </div>`
        : ''
    }
    <div class="boardwrap" data-key="board-columns">
      <div class="board cols-${cols.length}">
        ${cols.map((id) => {
          const l = inCol(id);
          return html`<section class="col" data-col="${id}">
            <header><span>${i.t('col.' + id)}</span><span class="n">${i.num(l.length)}</span></header>
            <div class="cards">
              ${!l.length ? html`<span class="muted small pad6">${i.t('common.none_item')}</span>` : id === 'running' ? stages(c, l) : l.map((e) => card(c, e))}
            </div>
          </section>`;
        })}
      </div>
    </div>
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
    </table>`;
}
