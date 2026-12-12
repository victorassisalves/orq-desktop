// Casca do app: navegação, barra do topo e o laço de leitura.
// Uma consulta ao orq por vez (o backend também recusa sobreposição): status e pending a cada
// 15 s, em sequência; report só quando a tela Uso e custo abre ou no botão, no máximo a cada 2 min.
(function () {
  'use strict';
  const C = window.Contract, Vw = window.Views, esc = Vw.esc;
  const $ = id => document.getElementById(id);
  const invoke = window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__.core.invoke : null;

  const POLL_MS = 15000, REPORT_MIN_MS = 120000;
  const S = {
    view: 'board', project: 'all', info: null, queue: null,
    status: null, pending: null, reports: {}, reportAt: 0,
    err: { status: null, pending: null, report: {} }, at: { status: 0, pending: 0 },
    busy: false, timer: null,
  };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* sem armazenamento */ } },
  };

  const ICONS = {
    board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="9.5" y="4" width="5" height="11" rx="1.5"/><rect x="16" y="4" width="5" height="14" rx="1.5"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l1 2.5h6l1-2.5h5"/>',
    uso: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5v11M15 9.6c0-1.3-1.3-2-3-2s-3 .7-3 2 1.3 1.9 3 2.4 3 1.1 3 2.4-1.3 2-3 2-3-.7-3-2"/>',
    roadmap: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    runners: '<rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9.5 2.5v3.5M14.5 2.5v3.5M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>',
    gargalos: '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>',
    projetos: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    reload: '<path d="M4 5v5h5M4.6 10A8 8 0 1 1 5 15"/>',
  };
  const ico = k => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[k] || '') + '</svg>';
  // As telas do protótipo fora deste marco: na navegação, desabilitadas.
  const LATER = [['Gestor (PM)', '0.3 Control'], ['Agentes e modelos', 'próximo marco'], ['Diagnóstico', 'orq doctor'], ['Configurações', 'próximo marco']];
  // Telas que leem o orq report (lido sob demanda, no máximo a cada 2 min).
  const NEEDS_REPORT = new Set(['uso', 'runners', 'gargalos']);

  function applyTheme() { document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  function toast(msg) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; $('toasts').appendChild(d); setTimeout(() => d.remove(), 3200); }

  // Chama o backend e confere o documento no front também.
  async function read(sub, path) {
    if (!invoke) return { kind: 'invalid_request', detail: 'Abra pelo app (npm run dev): no navegador não há backend para rodar o orq.' };
    let out;
    try { out = await invoke('orq_read', { sub, path }); } catch (e) { return { kind: 'spawn_failed', detail: String(e) }; }
    if (out && out.kind === 'ok') {
      const p = C.docProblem(sub, out.doc);
      if (p) return { kind: 'bad_json', detail: p };
    }
    return out;
  }

  async function refreshQueue() {
    if (S.busy) return;
    S.busy = true; renderTop();
    try {
      for (const sub of ['status', 'pending']) {
        const out = await read(sub, S.queue);
        if (out.kind === 'ok') { S[sub] = out.doc; S.err[sub] = null; S.at[sub] = Date.now(); }
        else if (out.kind !== 'busy') S.err[sub] = out;
      }
    } finally { S.busy = false; }
    render();
    if (NEEDS_REPORT.has(S.view)) refreshReports(false);
  }

  async function refreshReports(force) {
    if (S.busy || !S.status) return;
    if (!force && Date.now() - S.reportAt < REPORT_MIN_MS) return;
    S.busy = true; renderTop();
    try {
      const projects = C.arr(S.status.projects).map(C.obj).filter(p => p.path && !p.problem);
      for (const p of projects) {
        const out = await read('report', p.path);
        if (out.kind === 'ok') { S.reports[p.name] = out.doc; delete S.err.report[p.name]; }
        else if (out.kind !== 'busy') S.err.report[p.name] = out;
      }
      S.reportAt = Date.now();
    } finally { S.busy = false; }
    render();
  }

  function renderNav() {
    const need = S.pending && typeof S.pending.count === 'number' ? S.pending.count : 0;
    const projects = S.status ? C.arr(S.status.projects).map(C.obj) : [];
    const item = (id, n) => '<button class="navitem ' + (S.view === id ? 'on' : '') + '" data-act="go" data-v="' + id + '"' + (S.view === id ? ' aria-current="page"' : '') + '>' + ico(id) + esc(n) +
      (id === 'inbox' && need ? '<span class="count">' + need + '</span>' : '') + '</button>';
    $('nav').innerHTML = '<div class="brand"><span class="logo" aria-hidden="true">orq</span><span>Orquestrador<small title="hash do front embutido no binário">app só leitura' + (S.info && S.info.front ? ' · front ' + esc(S.info.front.slice(0, 7)) : '') + '</small></span></div>' +
      '<div class="navgroup">Projetos</div>' +
      ['all'].concat(projects.map(p => p.name)).map(n => '<button class="navitem proj ' + (S.project === n ? 'sel' : '') + '" data-act="project" data-v="' + esc(n) + '"' + (S.project === n ? ' aria-pressed="true"' : '') + '><span class="pdot' + (n === 'all' ? ' all' : '') + '"></span><span class="pname">' + (n === 'all' ? 'Todos' : esc(n)) + '</span></button>').join('') +
      '<div class="navgroup">Operação</div>' + item('board', 'Quadro') + item('roadmap', 'Roadmap') + item('runners', 'Vagas, PR e CI') + item('inbox', 'Precisa de você') + item('gargalos', 'Gargalos') + item('uso', 'Uso e custo') +
      '<div class="navgroup">Bastidores</div>' + item('projetos', 'Projetos') +
      '<div class="navgroup">Depois</div>' + LATER.map(([n, why]) => '<button class="navitem" disabled title="Fora do primeiro marco: ' + esc(why) + '" style="opacity:.5;cursor:default">' + esc(n) + '</button>').join('');
  }

  function renderTop() {
    const age = S.at.status ? new Date(S.at.status).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'nunca';
    $('top').innerHTML = '<form class="row grow" data-form="queue" style="gap:6px"><label class="small muted" for="qf">Fila</label>' +
      '<input id="qf" type="text" class="grow mono small" value="' + esc(S.queue || '') + '" spellcheck="false" style="min-width:240px;max-width:520px"><button class="btn sm" type="submit">Abrir</button></form>' +
      '<span class="small muted">' + (S.busy ? 'consultando o orq…' : 'lido às ' + esc(age)) + '</span>' +
      '<button class="btn icon" data-act="reload" title="Ler de novo agora" aria-label="Ler de novo agora"' + (S.busy ? ' disabled' : '') + '>' + ico('reload') + '</button>';
  }

  function setupProblem() {
    const i = S.info || {};
    let h = '';
    if (i.orq_error) h += '<div class="card refusal" data-kind="not_found" style="border-left:3px solid var(--fill-crit)"><b>orq não encontrado</b><p class="small mono">' + esc(i.orq_error) + '</p><p class="small">Ponha o caminho em <span class="mono">' + esc(i.config_file || 'config.json') + '</span>, chave <span class="mono">"orq"</span>, ou rode com <span class="mono">ORQ_BIN</span>. Veja o README.</p></div>';
    if (i.config_error) h += '<div class="attention"><b>config.json ilegível.</b> <span class="mono small">' + esc(i.config_error) + '</span></div>';
    return h;
  }

  function renderView() {
    let h = setupProblem();
    const opt = { project: S.project };
    if (S.view === 'board') {
      if (S.err.status) h += Vw.renderOutcomeError('orq status ' + S.queue + ' --json', S.err.status);
      h += S.status ? Vw.renderBoard(S.status, opt) : (S.err.status ? '' : '<p class="muted">Lendo o orq status…</p>');
    } else if (S.view === 'inbox') {
      if (S.err.pending) h += Vw.renderOutcomeError('orq pending ' + S.queue + ' --json', S.err.pending);
      h += S.pending ? Vw.renderInbox(S.pending, opt) : (S.err.pending ? '' : '<p class="muted">Lendo o orq pending…</p>');
    } else if (S.view === 'roadmap' || S.view === 'projetos') {
      if (S.err.status) h += Vw.renderOutcomeError('orq status ' + S.queue + ' --json', S.err.status);
      if (S.status) h += S.view === 'roadmap' ? Vw.renderRoadmap(S.status, opt) : Vw.renderProjetos(S.status, opt);
    } else if (S.view === 'runners' || S.view === 'gargalos') {
      if (S.err.status) h += Vw.renderOutcomeError('orq status ' + S.queue + ' --json', S.err.status);
      Object.entries(S.err.report).filter(([n]) => S.project === 'all' || n === S.project).forEach(([n, out]) => { h += Vw.renderOutcomeError('orq report ' + n + ' --json', out); });
      // null enquanto nenhum report chegou e nenhum falhou: a tela mostra "lendo", não zero.
      const names = Object.keys(S.reports);
      const reps = names.length || Object.keys(S.err.report).length || S.reportAt ? names.map(n => ({ project: n, doc: S.reports[n] })) : null;
      if (S.status) h += S.view === 'runners' ? Vw.renderRunners(S.status, reps, opt) : Vw.renderGargalos(S.status, S.pending, reps, opt);
    } else if (S.view === 'uso') {
      const names = Object.keys(S.reports).filter(n => S.project === 'all' || n === S.project);
      const errs = Object.entries(S.err.report).filter(([n]) => S.project === 'all' || n === S.project);
      errs.forEach(([n, out]) => { h += Vw.renderOutcomeError('orq report ' + n + ' --json', out); });
      h += names.length ? Vw.renderUso(names.map(n => ({ project: n, doc: S.reports[n] })), { partial: errs.length ? errs.map(([n]) => n).join(', ') : '' }) :
        (errs.length ? '' : '<p class="muted">' + (S.status ? 'Lendo o orq report de cada projeto (leva alguns segundos)…' : 'Esperando o orq status para saber os projetos…') + '</p>');
      h += '<p class="small muted" style="margin-top:12px">O report roda quando esta tela abre, no máximo a cada 2 min; o botão ↻ lê de novo agora.</p>';
    }
    $('view').innerHTML = h;
  }

  function render() { renderNav(); renderTop(); renderView(); }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const v = b.dataset.v;
    if (b.dataset.act === 'go') { S.view = v; render(); if (NEEDS_REPORT.has(v)) refreshReports(false); }
    else if (b.dataset.act === 'project') { S.project = v; render(); }
    else if (b.dataset.act === 'reload') { if (NEEDS_REPORT.has(S.view)) refreshReports(true); else refreshQueue(); }
    else if (b.dataset.act === 'copy') {
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject(new Error('sem área de transferência')))
        .then(() => toast('Comando copiado. Rode no terminal.'), err => toast('Não copiou: ' + err.message));
    }
  });
  document.addEventListener('submit', e => {
    if (!e.target.matches('[data-form="queue"]')) return;
    e.preventDefault();
    const q = $('qf').value.trim();
    if (!q) return;
    S.queue = q; store.set('queue', q);
    S.status = S.pending = null; S.reports = {}; S.reportAt = 0; S.err = { status: null, pending: null, report: {} };
    render(); refreshQueue();
  });

  async function start() {
    applyTheme();
    if (invoke) { try { S.info = await invoke('app_info'); } catch (e) { S.info = { orq_error: String(e) }; } }
    S.queue = store.get('queue') || (S.info && S.info.queue) || '~/queues/queue.toml';
    render();
    await refreshQueue();
    S.timer = setInterval(() => { if (!document.hidden) refreshQueue(); }, POLL_MS);
  }
  start();
})();
