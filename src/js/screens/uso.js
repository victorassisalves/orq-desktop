// @ts-check
// Usage and cost: everything from orq report, one per project. Cost is what claude reports (a
// list-price estimate, not a bill); codex reports none. Tokens are never summed across agents.
import { html } from '../html.js';
import { arr, obj, dict, attempted, RESULT_KEYS } from '../contract.js';
import { src, cmd, heading, latestStart, byNewest, bar, seal } from '../ui.js';

/** @typedef {import('../ui.js').Ctx} Ctx */
const TOKEN_KEYS = ['input', 'cache_read', 'cache_write', 'output', 'reasoning'];

/** Sums for the screen. @param {{ project: string, doc: any }[]} reports */
export function usage(reports) {
  /** @type {import('../docs.js').Attempt[]} */ const atts = [];
  /** @type {{ project: string, it: Partial<import('../docs.js').ReportItem> }[]} */ const items = [];
  for (const r of reports) {
    for (const it of attempted(arr(obj(r.doc).items).map(obj))) {
      items.push({ project: r.project, it });
      for (const a of arr(it.attempts).map(obj)) if (a.result != null) atts.push(a);
    }
  }
  const known = atts.filter((a) => typeof a.cost_usd === 'number');
  const cost = known.reduce((s, a) => s + (a.cost_usd || 0), 0);
  const byAM = dict(),
    byPh = dict(),
    tok = dict();
  for (const a of atts) {
    const k = (a.agent || '?') + ' · ' + (a.model || '');
    const o = (byAM[k] = byAM[k] || { agent: a.agent || '?', model: a.model || null, n: 0, known: 0, cost: 0 });
    o.n++;
    if (typeof a.cost_usd === 'number') {
      o.known++;
      o.cost += a.cost_usd;
    }
    const ph = String(a.phase || '?');
    const p = (byPh[ph] = byPh[ph] || { n: 0, known: 0, cost: 0, ms: 0 });
    p.n++;
    p.ms += typeof a.wall_ms === 'number' ? a.wall_ms : 0;
    if (typeof a.cost_usd === 'number') {
      p.known++;
      p.cost += a.cost_usd;
    }
    const ag = String(a.agent || '?');
    const t = (tok[ag] = tok[ag] || Object.fromEntries(TOKEN_KEYS.map((x) => [x, 0])));
    for (const x of TOKEN_KEYS) {
      const v = obj(a.tokens)[/** @type {keyof NonNullable<typeof a.tokens>} */ (x)];
      if (typeof v === 'number') t[x] += v;
    }
  }
  const itemsCost = items.filter(({ it }) => (obj(it.total).cost_known || 0) > 0).length;
  return { atts, known, cost, byAM, byPh, tok, items, itemsCost };
}

/** A total's cost with how many attempts it covers, or "unknown". @param {import('../ui.js').I18n} i @param {import('../docs.js').Total} t */
function costOf(i, t) {
  if (!t || typeof t.cost_usd !== 'number' || !t.cost_known) return i.t('common.cost_unknown');
  return i.t('uso.cost_of', { cost: i.usd(t.cost_usd), known: i.num(t.cost_known), n: i.num(t.attempts || 0) });
}

/** @param {Ctx} c */
export function render(c) {
  const { i, scope } = c;
  const reps = (c.reports || []).filter((r) => scope === 'all' || r.project === scope);
  const head = heading(i, 'uso.title', scope, src(i, cmd(c, 'orq report <project> --json')));
  if (c.reports == null)
    return html`${head}
      <p class="muted" data-loading>${i.t('uso.reading')}</p>`;
  const u = usage(reps);
  const maxC = Math.max(0.01, ...Object.values(u.byAM).map((o) => o.cost));
  const agentBars = Object.values(u.byAM).map(
    (o) =>
      html`<div class="hbar" title="${i.t('uso.by_agent_tip', { n: o.n, known: o.known })}">
        <span class="small mono">${o.agent}${i.t('ui.dot_sep')}${o.model || i.t('uso.default_model')}</span>${bar((100 * o.cost) / maxC)}
        <span class="val">${o.known ? i.usd(o.cost) : i.t('common.cost_unknown')}</span>
      </div>`,
  );
  const notMeasured = [...new Set(reps.flatMap((r) => arr(obj(r.doc).not_measured).filter((x) => typeof x === 'string')))];
  const rows = u.items
    .slice()
    .sort((a, b) => byNewest(latestStart(a.it), latestStart(b.it)) || (a.project + a.it.item).localeCompare(b.project + b.it.item))
    .slice(0, 20);
  const ow = reps
    .map((r) => ({ project: r.project, o: obj(r.doc).outside_waits }))
    .filter((x) => x.o)
    .map((x) => ({ project: x.project, o: obj(x.o) }));
  const noShipcraft = reps
    .filter((r) => obj(obj(r.doc).shipcraft).measured === false)
    .map((r) => html`<p class="small muted">${i.t('uso.no_shipcraft', { project: r.project, why: obj(obj(r.doc).shipcraft).reason })}</p>`);
  return html`${head}
    <p class="lead">${i.t('uso.lead')}${reps.length > 1 ? html` ${i.t('uso.lead_many', { n: reps.length })}` : ''}</p>
    ${noShipcraft}
    <div class="grid g3">
      <div class="card tile" data-tile="cost">
        <div class="v">${u.known.length ? i.usd(u.cost) : i.t('common.cost_unknown')}</div>
        <div class="l">${i.t('uso.cost')}</div>
        <div class="d">${i.t('uso.cost_d', { known: u.known.length, n: u.atts.length })}</div>
      </div>
      <div class="card tile" data-tile="per-item">
        <div class="v">${u.itemsCost ? i.usd(u.cost / u.itemsCost) : i.t('common.no_data')}</div>
        <div class="l">${i.t('uso.per_item')}</div>
        <div class="d">${i.t('uso.per_item_d', { known: u.itemsCost, n: u.items.length })}</div>
      </div>
      <div class="card tile" data-tile="attempts">
        <div class="v">${i.num(u.atts.length)}</div>
        <div class="l">${i.t('uso.attempts')}</div>
        <div class="d">${i.t('garg.n_items', { n: u.items.length })}</div>
      </div>
    </div>
    <div class="grid g2 mt12">
      <div class="card">
        <h2>${i.t('uso.by_agent')}</h2>
        ${agentBars.length ? agentBars : html`<p class="muted">${i.t('uso.none')}</p>`}
      </div>
      <div class="card">
        <h2>${i.t('uso.tokens')}</h2>
        <div class="scrollx" data-key="uso-scroll-1">
          <table class="small">
            <thead>
              <tr>
                <th scope="col">${i.t('th.agent')}</th>
                ${TOKEN_KEYS.map((k) => html`<th scope="col" class="num">${i.label('tokens', k)}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${Object.entries(u.tok).map(
                ([ag, t]) =>
                  html`<tr data-agent="${ag}">
                    <td>${ag}</td>
                    ${TOKEN_KEYS.map((k) => html`<td class="num">${i.num(t[k])}</td>`)}
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
        <p class="small muted">${i.t('uso.tokens_note')}</p>
      </div>
    </div>
    <div class="card mt12">
      <h2>${i.t('uso.by_phase')}</h2>
      <table class="small" data-key="uso-table-2">
        <thead>
          <tr>
            <th scope="col">${i.t('th.phase')}</th>
            <th scope="col" class="num">${i.t('th.attempts')}</th>
            <th scope="col" class="num">${i.t('th.time')}</th>
            <th scope="col" class="num">${i.t('th.cost')}</th>
          </tr>
        </thead>
        <tbody>
          ${Object.entries(u.byPh).map(
            ([k, p]) =>
              html`<tr data-phase="${k}">
                <td>${i.label('phase', k)}</td>
                <td class="num">${i.num(p.n)}</td>
                <td class="num">${i.dur(p.ms)}</td>
                <td class="num">${p.known ? i.t('uso.cost_of', { cost: i.usd(p.cost), known: p.known, n: p.n }) : i.t('common.cost_unknown')}</td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
    <div class="card mt12">
      <h2>${i.t('uso.by_item')} <span class="small muted">${i.t('uso.latest', { n: 20 })}</span></h2>
      ${
        rows.length
          ? html`<table class="small" data-key="uso-table-3">
              <thead>
                <tr>
                  <th scope="col">${i.t('th.item')}</th>
                  <th scope="col">${i.t('th.attempts')}</th>
                  <th scope="col" class="num">${i.t('th.time')}</th>
                  <th scope="col" class="num">${i.t('th.cost')}</th>
                  <th scope="col">${i.t('th.fix_rounds')}</th>
                  <th scope="col">${i.t('th.tokens_out')}</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(({ project, it }) => {
                  const t = obj(it.total),
                    r = obj(t.results);
                  const res = RESULT_KEYS.filter((k) => typeof r[k] === 'number' && r[k])
                    .map((k) => i.t('uso.result_n', { result: i.label('result', k), n: r[k] }))
                    .join(', ');
                  return html`<tr data-item="${project + '/' + it.item}">
                    <td class="mono">${project} ${it.item}</td>
                    <td>${i.num(t.attempts || 0)}${res ? i.t('ui.paren', { x: res }) : ''}</td>
                    <td class="num">${i.dur(t.wall_ms)}</td>
                    <td class="num">${costOf(i, t)}</td>
                    <td>${i.t('uso.rounds', { ci: it.ci_fix_rounds ?? i.t('common.none'), review: it.review_fix_rounds ?? i.t('common.none') })}</td>
                    <td>
                      ${arr(t.tokens)
                        .map(obj)
                        .map((x) => x.agent + ' ' + i.num(x.output))
                        .join('; ')}
                    </td>
                  </tr>`;
                })}
              </tbody>
            </table>`
          : html`<p class="muted small">${i.t('uso.no_items')}</p>`
      }
    </div>
    ${
      ow.length
        ? html`<div class="card mt12">
            <h2>${i.t('uso.outside')}</h2>
            ${ow.map(
              ({ project, o }) =>
                html`<p class="small" data-outside="${project}">
                  ${i.t('uso.outside_line', { project, d: i.dur(o.median_ms), n: o.median_items })}
                  <span class="muted" lang="en">${o.effort_not_measured}</span>
                </p>`,
            )}
          </div>`
        : ''
    }
    <div class="grid g2 mt12">
      <div class="card">
        <div class="row">
          <h3 class="grow m0">${i.t('uso.quota')}</h3>
          ${seal(i, 'uso.quota_tip')}
        </div>
      </div>
      <div class="card">
        <div class="row">
          <h3 class="grow m0">${i.t('uso.budget')}</h3>
          ${seal(i, 'uso.budget_tip')}
        </div>
      </div>
    </div>
    ${
      notMeasured.length
        ? html`<details class="card mt12" data-key="not-measured">
            <summary><b>${i.t('uso.not_measured')}</b></summary>
            <ul class="small">
              ${notMeasured.map((x) => html`<li class="mono" lang="en">${x}</li>`)}
            </ul>
          </details>`
        : ''
    }`;
}
