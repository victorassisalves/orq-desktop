// @ts-check
// Agents and models: who did each phase, from the agent, model and effort of every attempt in
// orq report. The roles themselves live in each project's .shipcraft.toml [roles].
import { html } from '../html.js';
import { arr, obj, dict } from '../contract.js';
import { src, cmd, inScope, heading, loading, median, off } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */
const PHASE_ORDER = ['red', 'green', 'fix', 'draft'];
const rank = (/** @type {string} */ p) => {
  const n = PHASE_ORDER.indexOf(p);
  return n < 0 ? PHASE_ORDER.length : n;
};

/** @param {{ project: string, doc: any }[]} reports */
export function agentsData(reports) {
  const rows = dict(),
    last = dict();
  for (const r of reports) {
    for (const it of arr(obj(r.doc).items).map(obj)) {
      for (const a of arr(it.attempts).map(obj)) {
        const phase = String(a.phase || '?');
        const key = [phase, a.agent || '?', a.model || '', a.effort || ''].join('|');
        const row = (rows[key] = rows[key] || {
          phase,
          agent: String(a.agent || '?'),
          model: a.model || null,
          effort: a.effort || null,
          n: 0,
          closed: 0,
          ok: 0,
          ms: /** @type {number[]} */ ([]),
          known: 0,
          cost: 0,
          last: '',
        });
        row.n++;
        if (a.result != null) {
          row.closed++;
          if (a.result === 'ok') row.ok++;
          if (typeof a.wall_ms === 'number') row.ms.push(a.wall_ms);
        }
        if (typeof a.cost_usd === 'number') {
          row.known++;
          row.cost += a.cost_usd;
        }
        const s = typeof a.started === 'string' ? a.started : '';
        if (s > row.last) row.last = s;
        if (s && (!last[phase] || s > last[phase].started))
          last[phase] = { started: s, agent: a.agent, model: a.model, effort: a.effort, project: r.project, item: it.item };
      }
    }
  }
  return { rows: Object.values(rows), lastByPhase: last };
}

/** @param {Ctx} c */
export function render(c) {
  const { i, scope } = c;
  const head = html`${heading(i, 'agents.title', scope, src(i, cmd(c, 'orq report: attempts[].agent, model, effort')))}
    <p class="lead">${i.t('agents.lead')}</p>`;
  if (c.reports == null)
    return html`${head}
      <p class="small">${loading(i)}</p>`;
  const d = agentsData(c.reports.filter((r) => inScope(scope, r.project)));
  if (!d.rows.length)
    return html`${head}
      <p class="muted" data-empty="agents">${i.t('agents.none')}</p>`;
  const phases = Object.keys(d.lastByPhase).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const rows = d.rows.sort((a, b) => rank(a.phase) - rank(b.phase) || b.n - a.n);
  return html`${head}
    <h2>${i.t('agents.last')}</h2>
    <div class="grid g4">
      ${phases.map((p) => {
        const l = d.lastByPhase[p];
        return html`<div class="card tile" data-last-phase="${p}">
          <div class="l">${i.label('phase', p)}</div>
          <div class="v v18">${l.agent || '?'}</div>
          <div class="d mono">
            ${l.model || i.t('uso.default_model')}${l.effort ? i.t('ui.dot_sep') + i.t('agents.effort', { e: i.label('effort', l.effort) }) : ''}
          </div>
          <div class="d">${l.project} ${l.item}${i.t('ui.dot_sep')}${i.time(l.started)}</div>
        </div>`;
      })}
    </div>
    <div class="card mt12">
      <h2 class="mt0">${i.t('agents.table')}</h2>
      <div class="scrollx" data-key="agentes-scroll-1">
        <table class="small">
          <thead>
            <tr>
              <th scope="col">${i.t('th.phase')}</th>
              <th scope="col">${i.t('th.agent')}</th>
              <th scope="col">${i.t('th.model')}</th>
              <th scope="col">${i.t('th.effort')}</th>
              <th scope="col" class="num">${i.t('th.attempts')}</th>
              <th scope="col" class="num">${i.t('th.ok')}</th>
              <th scope="col" class="num">${i.t('th.median_time')}</th>
              <th scope="col" class="num">${i.t('th.cost')}</th>
              <th scope="col">${i.t('th.last')}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (r) =>
                html`<tr data-agent-row="${r.phase + '|' + r.agent + '|' + (r.model || '')}">
                  <td>${i.label('phase', r.phase)}</td>
                  <td>${r.agent}</td>
                  <td class="mono">${r.model || i.t('uso.default_model')}</td>
                  <td>${i.label('effort', r.effort)}</td>
                  <td class="num">${i.num(r.n)}</td>
                  <td class="num">${r.closed ? i.pct(r.ok / r.closed) : i.t('common.no_data')}</td>
                  <td class="num">${i.dur(median(r.ms))}</td>
                  <td class="num">${r.known ? i.t('uso.cost_of', { cost: i.usd(r.cost), known: r.known, n: r.n }) : i.t('common.cost_unknown')}</td>
                  <td>${i.day(r.last || null)}</td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      <p class="small muted">${i.t('agents.note')}</p>
    </div>
    <div class="row mt12">${off(i, 'agents.change', 'agents.change_tip')}</div>`;
}
