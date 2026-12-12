// @ts-check
// The app shell: navigation, the top bar, the language and the screens. Every orq read goes
// through the scheduler (scheduler.js), one call at a time. A screen that throws shows an error
// card; an error anywhere else shows a banner. A refresh that changes nothing touches no DOM.
import { html, raw, str } from './html.js';
import { arr, obj } from './contract.js';
import { LOCALES, makeI18n, pickLocale } from './i18n.js';
import { createScheduler } from './scheduler.js';
import { outcomeCard, screenError } from './screens/errors.js';
import * as board from './screens/board.js';
import * as roadmap from './screens/roadmap.js';
import * as runners from './screens/runners.js';
import * as inbox from './screens/inbox.js';
import * as gargalos from './screens/gargalos.js';
import * as uso from './screens/uso.js';
import * as projetos from './screens/projetos.js';
import * as agentes from './screens/agentes.js';

/** @typedef {import('./ui.js').Ctx} Ctx */
/** @typedef {{ render: (c: Ctx) => unknown, doc?: 'status' | 'pending', report?: boolean }} Screen */

/** @type {Record<string, Screen>} */
export const SCREENS = {
  board: { render: board.render, doc: 'status' },
  roadmap: { render: roadmap.render, doc: 'status' },
  runners: { render: runners.render, doc: 'status', report: true },
  inbox: { render: inbox.render, doc: 'pending' },
  gargalos: { render: gargalos.render, doc: 'status', report: true },
  uso: { render: uso.render, report: true },
  projetos: { render: projetos.render, doc: 'status' },
  agentes: { render: agentes.render, report: true },
};
const NAV = /** @type {const} */ ([
  ['nav.operation', ['board', 'roadmap', 'runners', 'inbox', 'gargalos', 'uso']],
  ['nav.backstage', ['projetos', 'agentes']],
]);
/** Prototype screens outside this app's scope yet: shown, disabled. */
const LATER = /** @type {const} */ ([
  ['nav.pm', 'tag.control'],
  ['nav.doctor', 'tag.doctor'],
  ['nav.settings', 'tag.next'],
]);

/** SVG paths written in this file, never data. */
/** @type {Record<string, string>} */
const ICONS = {
  board:
    '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="9.5" y="4" width="5" height="11" rx="1.5"/><rect x="16" y="4" width="5" height="14" rx="1.5"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l1 2.5h6l1-2.5h5"/>',
  uso: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5v11M15 9.6c0-1.3-1.3-2-3-2s-3 .7-3 2 1.3 1.9 3 2.4 3 1.1 3 2.4-1.3 2-3 2-3-.7-3-2"/>',
  roadmap: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  runners:
    '<rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9.5 2.5v3.5M14.5 2.5v3.5M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>',
  gargalos: '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>',
  projetos: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  agentes: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9.5l3 2.5-3 2.5M13 14.5h4"/>',
  reload: '<path d="M4 5v5h5M4.6 10A8 8 0 1 1 5 15"/>',
};
const ico = (/** @type {string} */ k) => raw('<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[k] || '') + '</svg>');

/** Writes markup only when it changed; keeps focus (by data-key), open sections and scroll. */
export function patch(/** @type {HTMLElement} */ el, /** @type {string} */ markup) {
  if (el.dataset.markup === markup) return false;
  const act = /** @type {HTMLElement | null} */ (document.activeElement);
  const focusKey = act && el.contains(act) ? act.dataset.key || '' : '';
  /** @type {Map<string, boolean>} */
  const open = new Map();
  for (const d of el.querySelectorAll('details[data-key]'))
    open.set(/** @type {HTMLElement} */ (d).dataset.key || '', /** @type {HTMLDetailsElement} */ (d).open);
  const top = el.scrollTop;
  el.innerHTML = markup;
  el.dataset.markup = markup;
  for (const d of el.querySelectorAll('details[data-key]')) {
    const was = open.get(/** @type {HTMLElement} */ (d).dataset.key || '');
    if (was !== undefined) /** @type {HTMLDetailsElement} */ (d).open = was;
  }
  // Bar widths go through the CSSOM: the CSP refuses inline style attributes.
  for (const b of el.querySelectorAll('[data-w]')) /** @type {HTMLElement} */ (b).style.width = /** @type {HTMLElement} */ (b).dataset.w + '%';
  if (focusKey) {
    const f = /** @type {HTMLElement | null} */ (el.querySelector('[data-key="' + CSS.escape(focusKey) + '"]'));
    if (f) f.focus();
  }
  el.scrollTop = top;
  return true;
}

/**
 * The shell, built over the page's document and a backend. `invoke` is Tauri's (absent in a
 * plain browser); `storage` is localStorage or a stand-in.
 * @param {{ invoke: ((cmd: string, args?: any) => Promise<any>) | null, storage: { get: (k: string) => string | null, set: (k: string, v: string) => void }, languages: readonly string[], pollMs?: number, reportMs?: number }} env
 */
export function createApp(env) {
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const UI = { view: 'board', project: 'all', info: /** @type {any} */ (null), fatal: /** @type {string | null} */ (null) };
  let i = makeI18n(pickLocale(env.storage.get('locale'), env.languages));

  const sched = createScheduler({
    read: (sub, path) =>
      env.invoke
        ? env.invoke('orq_read', { sub, path })
        : Promise.resolve({ kind: 'invalid_request', detail: 'no backend: open this page through the app (npm run dev)' }),
    onChange: () => render(),
    pollMs: env.pollMs,
    reportMs: env.reportMs,
  });

  async function refreshInfo() {
    if (!env.invoke) return;
    try {
      UI.info = await env.invoke('app_info');
    } catch (e) {
      UI.info = { orq_error: String(e) };
    }
  }

  function toast(/** @type {string} */ msg) {
    const d = document.createElement('div');
    d.className = 'toast';
    d.textContent = msg;
    $('toasts').appendChild(d);
    setTimeout(() => d.remove(), 3200);
  }

  /** @returns {Ctx} */
  const ctx = () => ({ i, scope: UI.project, status: sched.state.status, pending: sched.state.pending, reports: sched.reportList(), info: UI.info });

  function renderNav() {
    const s = sched.state;
    const projects = s.status
      ? arr(s.status.projects)
          .map(obj)
          .map((p) => String(p.name))
      : [];
    if (UI.project !== 'all' && s.status && !projects.includes(UI.project)) UI.project = 'all';
    const need = s.pending
      ? arr(s.pending.entries)
          .map(obj)
          .filter((e) => e.held !== true && (UI.project === 'all' || e.project === UI.project)).length
      : 0;
    const item = (/** @type {string} */ id) =>
      html`<button
        class="navitem ${UI.view === id ? 'on' : ''}"
        data-act="go"
        data-v="${id}"
        data-key="${'nav-' + id}"
        ${UI.view === id ? raw('aria-current="page"') : ''}
      >
        ${ico(id)}${i.t('nav.' + id)}${id === 'inbox' && need ? html`<span class="count">${need}</span>` : ''}
      </button>`;
    const front = UI.info && UI.info.front ? i.t('nav.front', { hash: String(UI.info.front).slice(0, 7) }) : '';
    const markup = str(
      html`<div class="brand">
          <span class="logo" aria-hidden="true">${i.t('nav.app')}</span
          ><span>${i.t('nav.app')}<small title="${i.t('nav.front_tip')}">${i.t('nav.read_only')}${front}</small></span>
        </div>
        <div class="navgroup">${i.t('nav.projects')}</div>
        ${['all', ...projects].map((n) => html`<button class="navitem proj ${UI.project === n ? 'sel' : ''}" data-act="project" data-v="${n}" data-key="${'proj-' + n}" aria-pressed="${UI.project === n ? 'true' : 'false'}"><span class="pdot${n === 'all' ? ' all' : ''}"></span><span class="pname">${n === 'all' ? i.t('nav.all') : n}</span></button>`)}
        ${NAV.map(
          ([g, ids]) =>
            html`<div class="navgroup">${i.t(g)}</div>
              ${ids.map(item)}`,
        )}
        <div class="navgroup">${i.t('nav.later')}</div>
        ${LATER.map(([n, tag]) => html`<button class="navitem dim" disabled title="${i.t(tag)}">${i.t(n)}</button>`)}`,
    );
    patch($('nav'), markup);
  }

  /** The top bar is built once per language; a refresh only updates its state, so typing is never lost. */
  function renderTop() {
    if (!document.getElementById('qf')) {
      $('top').innerHTML = str(
        html`<form class="row grow gap6" data-form="queue">
            <label class="small muted" for="qf">${i.t('top.queue')}</label><input id="qf" type="text" class="grow mono small qf" spellcheck="false" /><button
              class="btn sm"
              type="submit"
            >
              ${i.t('top.open')}
            </button>
          </form>
          <select id="lang" class="small" aria-label="${i.t('top.language')}">
            ${LOCALES.map((l) => html`<option value="${l}">${i.t('lang.' + l)}</option>`)}
          </select>
          <span class="small muted" id="readstate"></span
          ><button class="btn icon" id="reloadbtn" data-act="reload" title="${i.t('top.reload')}" aria-label="${i.t('top.reload')}">${ico('reload')}</button>`,
      );
      /** @type {HTMLInputElement} */ ($('qf')).value = sched.state.queue;
    }
    /** @type {HTMLSelectElement} */ ($('lang')).value = i.locale;
    const s = sched.state;
    $('readstate').textContent = s.busy ? i.t('top.reading') : i.t('top.read_at', { at: s.at.status ? i.timeSec(s.at.status) : i.t('top.never') });
    /** @type {HTMLButtonElement} */ ($('reloadbtn')).disabled = s.busy;
  }

  function setupProblem() {
    const info = UI.info || {};
    return html`${
      info.orq_error
        ? html`<div class="card refusal" data-kind="not_found">
            <b>${i.t('setup.no_orq')}</b>
            <p class="small mono">${info.orq_error}</p>
            <p class="small">${i.t('setup.no_orq_hint', { file: info.config_file || 'config.json' })}</p>
          </div>`
        : ''
    }
    ${info.config_error ? html`<div class="attention"><b>${i.t('setup.bad_config')}</b> <span class="mono small">${info.config_error}</span></div>` : ''}
    ${UI.fatal ? html`<div class="attention" data-kind="app_error"><b>${i.t('err.app')}</b> <span class="mono small">${UI.fatal}</span></div>` : ''}`;
  }

  const errBlock = (/** @type {string} */ what, /** @type {any} */ out, /** @type {number} */ had) =>
    html`${outcomeCard(i, what, out)}${had ? html`<p class="small muted" data-stale>${i.t('err.stale', { at: i.timeSec(had) })}</p>` : ''}`;

  function viewMarkup() {
    const s = sched.state;
    const v = SCREENS[UI.view] || SCREENS.board;
    /** @type {unknown[]} */
    const parts = [setupProblem()];
    if (v.doc) {
      const err = s.err[v.doc];
      if (err) parts.push(errBlock('orq ' + v.doc + ' ' + s.queue + ' --json', err, s[v.doc] ? s.at[v.doc] : 0));
      if (!s[v.doc]) {
        if (!err) parts.push(html`<p class="muted" data-loading>${i.t('ui.reading', { cmd: 'orq ' + v.doc })}</p>`);
        return str(parts);
      }
    } else if (!s.status) {
      // Usage and Agents read no status, but without one there are no projects to report on.
      if (s.err.status)
        parts.push(errBlock('orq status ' + s.queue + ' --json', s.err.status, 0), html`<p class="small muted">${i.t('err.report_needs_status')}</p>`);
      else parts.push(html`<p class="muted" data-loading>${i.t('ui.reading', { cmd: 'orq status' })}</p>`);
      return str(parts);
    }
    if (v.report)
      for (const r of sched.reportErrors().filter((r) => UI.project === 'all' || r.project === UI.project))
        parts.push(errBlock('orq report ' + r.project + ' --json', r.err, r.at));
    try {
      parts.push(v.render(ctx()));
    } catch (e) {
      console.error(e);
      parts.push(screenError(i, e));
    }
    if (v.report) parts.push(html`<p class="small muted mt12">${i.t('ui.report_note')}</p>`);
    return str(parts);
  }

  function render() {
    try {
      renderNav();
      renderTop();
      patch($('view'), viewMarkup());
    } catch (e) {
      console.error(e);
      $('view').textContent = String(e instanceof Error ? e.stack || e.message : e);
    }
  }

  const wantsReports = () => !!(SCREENS[UI.view] || SCREENS.board).report;
  function go(/** @type {string} */ view) {
    UI.view = SCREENS[view] ? view : 'board';
    $('view').scrollTop = 0;
    render();
    return sched.wantReports(wantsReports());
  }
  function setLocale(/** @type {string} */ l) {
    env.storage.set('locale', l);
    i = makeI18n(pickLocale(l, []));
    document.documentElement.lang = i.locale;
    $('top').innerHTML = '';
    render();
  }

  document.addEventListener('click', (ev) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-act]'));
    if (!b || /** @type {HTMLButtonElement} */ (b).disabled) return;
    const v = b.dataset.v || '';
    if (b.dataset.act === 'go') go(v);
    else if (b.dataset.act === 'project') {
      UI.project = v;
      $('view').scrollTop = 0;
      render();
    } else if (b.dataset.act === 'reload') {
      refreshInfo().then(render);
      if (wantsReports()) sched.wantReports(true, true);
      sched.refresh();
    } else if (b.dataset.act === 'copy') {
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject(new Error('no clipboard'))).then(
        () => toast(i.t('toast.copied')),
        (err) => toast(i.t('toast.copy_failed', { why: err.message })),
      );
    }
  });
  document.addEventListener('submit', (ev) => {
    const f = /** @type {HTMLElement} */ (ev.target);
    if (!f.matches('[data-form="queue"]')) return;
    ev.preventDefault();
    const q = /** @type {HTMLInputElement} */ ($('qf')).value.trim();
    if (!q) return;
    env.storage.set('queue', q);
    UI.project = 'all';
    sched.setQueue(q).then(() => sched.wantReports(wantsReports()));
  });
  document.addEventListener('change', (ev) => {
    const el = /** @type {HTMLElement} */ (ev.target);
    if (el.id === 'lang') setLocale(/** @type {HTMLSelectElement} */ (el).value);
  });

  /** One read cycle: app info (it can change: config, orq on the PATH), the queue, due reports. */
  async function cycle() {
    await refreshInfo();
    await sched.refresh();
    await sched.wantReports(wantsReports());
  }

  async function start() {
    document.documentElement.lang = i.locale;
    await refreshInfo();
    const queue = env.storage.get('queue') || (UI.info && UI.info.queue) || '~/queues/queue.toml';
    render();
    await sched.setQueue(queue);
  }

  return {
    start,
    cycle,
    go,
    setLocale,
    render,
    sched,
    ui: UI,
    /** A global error shows as a banner over the screen. */
    fatal(/** @type {string} */ msg) {
      UI.fatal = msg;
      render();
    },
  };
}

// In the app (or a browser) the module starts itself; tests set __ORQ_TEST__ and call createApp.
if (typeof window !== 'undefined' && !(/** @type {any} */ (window).__ORQ_TEST__)) {
  const tauri = /** @type {any} */ (window).__TAURI__;
  const app = createApp({
    invoke: tauri && tauri.core ? tauri.core.invoke : null,
    storage: {
      get: (k) => {
        try {
          return localStorage.getItem(k);
        } catch {
          return null;
        }
      },
      set: (k, v) => {
        try {
          localStorage.setItem(k, v);
        } catch {
          /* no storage */
        }
      },
    },
    languages: navigator.languages || [navigator.language || ''],
  });
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const theme = () => {
    document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
  };
  dark.addEventListener('change', theme);
  theme();
  window.addEventListener('error', (ev) => app.fatal(ev.message || String(ev.error)));
  window.addEventListener('unhandledrejection', (ev) => app.fatal(String(ev.reason)));
  // The window coming back reads again right away; the timer keeps reading while it is shown.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) app.cycle();
  });
  window.addEventListener('focus', () => app.cycle());
  app.start();
  setInterval(() => {
    if (!document.hidden) app.cycle();
  }, app.sched.pollMs);
}
