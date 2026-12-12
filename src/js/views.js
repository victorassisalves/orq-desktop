// Telas do primeiro marco: Quadro (orq status), Precisa de você (orq pending), Uso e custo (orq report).
// Funções puras: recebem os documentos e devolvem HTML. Os testes de contrato rodam estas mesmas funções.
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./contract.js') : root.Contract;
  const { arr, obj } = C;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => typeof n === 'number' && isFinite(n) ? n.toLocaleString('pt-BR') : 'sem dado';
  const usd = n => typeof n === 'number' && isFinite(n) ? 'US$ ' + n.toFixed(2).replace('.', ',') : 'custo desconhecido';
  const fmtMs = ms => {
    if (typeof ms !== 'number' || !isFinite(ms)) return 'sem dado';
    const s = Math.round(ms / 1000), m = Math.floor(s / 60);
    return m >= 60 ? Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm' : m + 'm ' + String(s % 60).padStart(2, '0') + 's';
  };
  const hhmm = iso => {
    const d = new Date(iso);
    return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  const srcb = s => '<span class="badge src" title="De onde vem o dado">' + esc(s) + '</span>';
  const NOBACK_TIP = 'O app ainda não roda este comando: neste marco ele só lê orq status, orq pending e orq report.';
  const seal = (txt, tip) => '<span class="badge seal" title="' + esc(tip || NOBACK_TIP) + '">ainda sem back' + (txt ? ' · ' + esc(txt) : '') + '</span>';
  const off = (label, txt, tip) => '<button class="btn sm" disabled title="' + esc(tip || NOBACK_TIP) + '">' + esc(label) + '</button>' + seal(txt, tip);
  const meterBadge = (name, l) => {
    l = obj(l);
    const used = l.used == null ? '?' : l.used, allowed = l.allowed == null ? '?' : l.allowed;
    const full = typeof l.used === 'number' && typeof l.allowed === 'number' && l.used >= l.allowed;
    return '<span class="badge ' + (full ? 'warn' : 'info') + '">' + esc(name) + ' ' + esc(used) + ' de ' + esc(allowed) + '</span>';
  };

  // ---------- Quadro: orq status ----------
  const stateCls = e => e.state === 'waits_for_person' ? 'bad' : e.state === 'done' ? 'ok' : e.state === 'running' ? 'run' : 'wait';
  function lastRowText(r) {
    r = obj(r);
    if (!r.phase) return '';
    const res = r.kind === 'start' ? 'começou' : r.result || '';
    return 'última: ' + r.phase + ' ' + (r.attempt == null ? '' : r.attempt) + ' ' + res + (r.at ? ' às ' + hhmm(r.at) : '');
  }
  function itemOf(doc, project, id) {
    const p = arr(doc.projects).find(p => obj(p).name === project);
    return p ? arr(p.items).find(i => obj(i).id === id) || null : null;
  }
  function entryTitle(e) {
    let t = C.stateLabel(e.state);
    if (e.reason) t += ': ' + C.reasonLabel(e.reason);
    if (e.state === 'can_start' && e.start) t += ' (' + C.label(C.START, e.start) + ')';
    return t;
  }
  function kcard(doc, e, showProject) {
    const i = obj(itemOf(doc, e.project, e.item));
    const card = obj(i.card);
    return '<div class="kc ' + stateCls(e) + '" data-entry="' + esc(e.project + '/' + e.item) + '" data-state="' + esc(e.state) + '">' +
      '<div class="t"><span class="mono">' + (showProject ? esc(e.project) + ' ' : '') + esc(e.item) + '</span> · ' + esc(entryTitle(e)) + '</div>' +
      '<div class="m"><span>' + esc(C.listLabel(e.list)) + '</span>' + (i.areas ? '<span>' + esc(i.areas) + '</span>' : '') +
      (i.last_row ? '<span>' + esc(lastRowText(i.last_row)) + '</span>' : '') + (e.answer ? '<span>resposta: ' + esc(obj(e.answer).choice) + '</span>' : '') + '</div>' +
      '<div class="st mono" title="Texto do orq status">' + esc(e.text) + '</div>' +
      (card.complete === false && arr(card.gaps).length ? '<div class="small" style="color:var(--warn)">ficha: ' + esc(arr(card.gaps).join(', ')) + '</div>' : '') +
      (i.item_file_error ? '<div class="small" style="color:var(--warn)">item file: ' + esc(i.item_file_error) + '</div>' : '') + '</div>';
  }
  const BOARD_COLS = C.COLUMNS.concat([{ id: 'other', name: 'Outros' }]);

  function renderBoard(doc, opt) {
    opt = opt || {};
    const scope = opt.project || 'all';
    const entries = arr(doc.entries).map(obj).filter(e => scope === 'all' || e.project === scope);
    const L = obj(doc.limits);
    const cols = BOARD_COLS.filter(c => c.id !== 'other' || entries.some(e => C.columnOf(e) === 'other'));
    const byCol = id => entries.filter(e => C.columnOf(e) === id);
    if (!entries.length) {
      return '<div class="row"><h1 class="grow">Quadro' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq status --json') + '</div>' +
        '<div class="card" data-empty="board"><b>A fila não tem entradas' + (scope === 'all' ? '' : ' de ' + esc(scope)) + '.</b><p class="small muted">Ponha itens em Now, Next ou Later no queue.toml (<span class="mono">' + esc(doc.file) + '</span>).</p></div>';
    }
    let h = '<div class="row"><h1 class="grow">Quadro' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq status --json') + '</div>' +
      '<p class="lead">Uma coluna por estado do <span class="mono">orq status</span>. A ordem é a do queue.toml; ninguém arrasta cartão aqui.</p>' +
      '<div class="row" style="margin-bottom:10px">' + meterBadge('work in progress', L.wip) + meterBadge('sessions', L.sessions) + meterBadge('runners', L.runners) +
      '<span class="small muted mono">' + esc(doc.file) + '</span></div>';
    if (doc.item_locks_error) h += '<div class="attention"><b>Os item locks não puderam ser listados.</b> <span class="mono small">' + esc(doc.item_locks_error) + '</span></div>';
    arr(doc.projects).map(obj).filter(p => p.problem && (scope === 'all' || p.name === scope)).forEach(p => {
      h += '<div class="attention"><b>Projeto ' + esc(p.name) + ' ilegível.</b> <span class="mono small">' + esc(p.problem) + '</span></div>';
    });
    const person = byCol('waits_for_person');
    if (person.length) h += '<div class="attention" data-attention="person"><b>Esperando você (' + person.length + ')</b> <span class="muted small">o orq pending lista o motivo, o próximo passo e o comando</span> <button class="btn sm" data-act="go" data-v="inbox">Abrir Precisa de você</button></div>';
    h += '<div class="boardwrap"><div class="board" style="min-width:0;grid-template-columns:repeat(' + cols.length + ',minmax(140px,1fr))">' + cols.map(c => {
      const l = byCol(c.id);
      return '<section class="col" data-col="' + c.id + '"><header><span>' + esc(c.name) + '</span><span class="n">' + l.length + '</span></header><div class="cards">' +
        (l.map(e => kcard(doc, e, scope === 'all')).join('') || '<span class="muted small" style="padding:0 6px">nenhum</span>') + '</div></section>';
    }).join('') + '</div></div>';
    // Projetos: limite e base de cada um.
    h += '<h2>Projetos</h2><table class="small"><tr><th>Projeto</th><th>Caminho</th><th>Em andamento</th><th>Base</th><th>card_gate</th></tr>' +
      arr(doc.projects).map(obj).filter(p => scope === 'all' || p.name === scope).map(p => {
        const w = obj(p.wip);
        return '<tr data-project="' + esc(p.name) + '"><td>' + esc(p.name) + '</td><td class="mono">' + esc(p.path) + '</td><td>' + esc(w.used == null ? '?' : w.used) + ' de ' + esc(w.allowed == null ? '?' : w.allowed) +
          (arr(p.in_progress).length ? ' <span class="mono">(' + esc(arr(p.in_progress).join(', ')) + ')</span>' : '') + '</td><td>' +
          (p.stale_base_behind ? '<span class="badge warn" title="' + esc(p.stale_base_detail) + '">' + esc(p.stale_base_behind) + ' commit(s) atrás</span>' : esc(p.stale_base || '—')) +
          '</td><td>' + (p.card_gate ? 'sim' : 'não') + '</td></tr>';
      }).join('') + '</table>';
    return h;
  }

  // ---------- Precisa de você: orq pending ----------
  const EVIDENCE_KEYS = ['item_file', 'journal', 'log', 'worktree', 'wrong_test_report'];
  function pendingCard(pe, opt) {
    pe = obj(pe); opt = opt || {};
    const action = C.actionCode(pe.action);
    const cmd = obj(pe.command), ev = obj(pe.evidence), pr = pe.pr ? obj(pe.pr) : null;
    const merge = action === 'merge';
    let h = '<div class="card pend" data-id="' + esc(pe.id) + '" data-action="' + esc(action) + '" style="margin-bottom:8px">' +
      '<div class="row"><b class="mono grow">' + esc(pe.id) + '</b><span class="badge' + (merge ? ' info' : '') + '" title="action: ' + esc(pe.action) + '">' + esc(C.actionLabel(pe.action)) + '</span>' +
      '<span class="badge">' + esc(C.reasonLabel(pe.reason)) + '</span></div>' +
      '<div class="small mono" title="why, do orq">' + esc(pe.why) + '</div>' +
      '<div class="small" style="margin-top:4px"><b>Próximo passo (do orq):</b> <span class="mono">' + esc(pe.next) + '</span></div>';
    if (pr) h += '<div class="small" style="margin-top:4px" data-pr="' + esc(pr.number) + '"><b>PR #' + esc(pr.number) + '</b> <span class="mono muted">' + esc(pr.url) + '</span></div>';
    if (arr(pe.refusal).length) h += '<div class="small" style="margin-top:6px" data-refusal><b>Última recusa no log da fila:</b><pre style="margin:4px 0;white-space:pre-wrap">' + esc(arr(pe.refusal).join('\n')) + '</pre></div>';
    if (cmd.text) h += '<div class="row" style="margin-top:6px"><code class="mono small grow" style="word-break:break-all" data-command>' + esc(cmd.text) + '</code><button class="btn sm" data-act="copy" data-v="' + esc(cmd.text) + '">Copiar comando</button></div>';
    else if (!merge) h += '<div class="small muted" style="margin-top:4px">Sem comando: a decisão é sua.</div>';
    if (arr(pe.decisions).length) h += '<div class="small" style="margin-top:6px"><b>Decisões abertas no item file:</b><ul style="margin:4px 0">' + arr(pe.decisions).map(d => '<li><b>(' + esc(obj(d).label) + ')</b> ' + esc(obj(d).text) + '</li>').join('') + '</ul></div>';
    // Só as chaves documentadas da evidência (item 053); uma chave nova não vira linha sozinha.
    const evid = EVIDENCE_KEYS.filter(k => typeof ev[k] === 'string' && ev[k]);
    if (evid.length || pe.wrong_test || arr(pe.branches).length) h += '<div class="small muted" style="margin-top:6px">Evidência: ' +
      evid.map(k => esc(k) + ' <span class="mono">' + esc(ev[k]) + '</span>').concat(pe.wrong_test ? ['wrong_test <span class="mono">' + esc(pe.wrong_test) + '</span>'] : [])
        .concat(arr(pe.branches).length ? ['branches <span class="mono">' + esc(arr(pe.branches).join(', ')) + '</span>'] : []).join(' · ') + '</div>';
    if (pe.item != null && !merge) h += '<div class="row" style="margin-top:6px">' + ['retry', 'hold'].map(ch => answerBtn(pe, ch, opt)).join('') + '</div>';
    if (pe.answer) h += '<div class="small muted" style="margin-top:4px">Resposta: <b>' + esc(obj(pe.answer).choice) + '</b>' + (obj(pe.answer).at ? ' às ' + esc(hhmm(obj(pe.answer).at)) : '') + '</div>';
    return h + '</div>';
  }

  // Os botões de resposta. Com opt.canAnswer (o back com orq answer --json, item 082) ficam ativos
  // para as ações que aceitam a resposta; sem ele, desabilitados com o selo.
  const ANSWER_TIP = 'O app ainda não roda orq answer: espera o orq answer --json (item 082). Responda no terminal.';
  function answerBtn(pe, choice, opt) {
    const label = 'orq answer ' + choice;
    if (!opt.canAnswer) return off(label, '', ANSWER_TIP);
    if (!C.canAnswer(pe.action, choice)) return '<button class="btn sm" disabled title="' + esc(pe.id) + ' não aceita ' + choice + '">' + label + '</button>';
    return '<button class="btn sm" data-act="answer" data-v="' + esc(pe.id + '|' + choice) + '">' + label + '</button>';
  }

  function renderInbox(doc, opt) {
    opt = opt || {};
    const scope = opt.project || 'all';
    const mine = arr(doc.entries).map(obj).filter(e => scope === 'all' || e.project === scope);
    const merges = mine.filter(e => C.actionCode(e.action) === 'merge');
    const held = mine.filter(e => e.held === true && !merges.includes(e));
    const items = mine.filter(e => e.item != null && !merges.includes(e) && !held.includes(e));
    const projs = mine.filter(e => e.item == null && !merges.includes(e) && !held.includes(e));
    // Com um projeto escolhido, os números são do projeto; em Todos, os do orq.
    const count = scope === 'all' && typeof doc.count === 'number' ? doc.count : mine.length;
    const heldN = scope === 'all' && typeof doc.held === 'number' ? doc.held : mine.filter(e => e.held === true).length;
    const card = e => pendingCard(e, opt);
    const sec = (title, list, empty) => '<h2>' + esc(title) + ' (' + list.length + ')</h2>' + (list.map(card).join('') || '<p class="muted">' + esc(empty) + '</p>');
    return '<div class="row"><h1 class="grow">Precisa de você' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq pending --json') + '</div>' +
      '<p class="lead">Só o que espera uma pessoa, com o motivo, o próximo passo, o comando e as evidências. O orq nunca mescla; o app só lê.</p>' +
      '<div class="row" style="margin-bottom:8px"><span class="badge ' + (count ? 'crit' : 'good') + '" data-count="' + esc(count) + '">' + esc(count) + ' esperando</span>' +
      '<span class="badge">' + esc(heldN) + ' segurada(s)</span>' + '</div>' +
      sec('Seu merge', merges, 'Nenhum PR esperando o seu merge.') +
      sec('Itens parados', items, 'Nenhum item parado esperando você.') +
      (held.length ? '<details class="card" open><summary><b>Seguradas por resposta (' + held.length + ')</b></summary>' + held.map(card).join('') + '</details>' : '') +
      sec('Projetos', projs, 'Nenhum projeto com main atrás ou ilegível.');
  }

  // ---------- Uso e custo: orq report ----------
  // Os resultados de tentativa do journal (item 019); chaves novas em total.results são ignoradas.
  const RESULT_KEYS = ['ok', 'refused', 'failed', 'wrong_test', 'interrupted'];
  // reports: [{ project, doc }], um orq report por projeto.
  function usage(reports) {
    const atts = [], items = [];
    reports.forEach(({ project, doc }) => arr(obj(doc).items).map(obj).forEach(i => {
      items.push({ project, i });
      arr(i.attempts).map(obj).filter(a => a.result != null).forEach(a => atts.push(a));
    }));
    const known = atts.filter(a => typeof a.cost_usd === 'number');
    const cost = known.reduce((s, a) => s + a.cost_usd, 0);
    const byAM = {}, byPh = {}, tok = {};
    atts.forEach(a => {
      const k = (a.agent || '?') + ' · ' + (a.model || 'padrão');
      const o = byAM[k] = byAM[k] || { n: 0, known: 0, cost: 0 };
      o.n++; if (typeof a.cost_usd === 'number') { o.known++; o.cost += a.cost_usd; }
      const p = byPh[a.phase || '?'] = byPh[a.phase || '?'] || { n: 0, known: 0, cost: 0, ms: 0 };
      p.n++; p.ms += typeof a.wall_ms === 'number' ? a.wall_ms : 0; if (typeof a.cost_usd === 'number') { p.known++; p.cost += a.cost_usd; }
      const t = tok[a.agent || '?'] = tok[a.agent || '?'] || { input: 0, cache_read: 0, cache_write: 0, output: 0, reasoning: 0 };
      Object.keys(t).forEach(k => { const v = obj(a.tokens)[k]; if (typeof v === 'number') t[k] += v; });
    });
    const itemsCost = items.filter(({ i }) => obj(i.total).cost_known > 0).length;
    return { atts, known, cost, byAM, byPh, tok, items, itemsCost };
  }

  function renderUso(reports, opt) {
    opt = opt || {};
    const u = usage(reports);
    const maxC = Math.max(0.01, ...Object.values(u.byAM).map(o => o.cost));
    const notMeasured = [...new Set(reports.flatMap(({ doc }) => arr(obj(doc).not_measured)))];
    const shipcraftOff = reports.filter(({ doc }) => obj(obj(doc).shipcraft).measured === false);
    let h = '<div class="row"><h1 class="grow">Uso e custo</h1>' + srcb('orq report <projeto> --json') + '</div>' +
      '<p class="lead">Tudo vem do orq report' + (reports.length > 1 ? ', somado de ' + reports.length + ' projetos (um orq report por projeto)' : '') + '. O custo é o que o claude informa (estimativa a preço de tabela, não fatura); o codex não informa custo. Tokens nunca são somados entre agentes.</p>';
    if (opt.partial) h += '<div class="attention"><b>Parte dos projetos não respondeu.</b> <span class="small">' + esc(opt.partial) + '</span></div>';
    shipcraftOff.forEach(({ project, doc }) => { h += '<p class="small muted">Shipcraft não medido em ' + esc(project) + ': ' + esc(obj(obj(doc).shipcraft).reason) + '</p>'; });
    h += '<div class="grid g3"><div class="card tile" data-tile="cost"><div class="v">' + (u.known.length ? usd(u.cost) : 'custo desconhecido') + '</div><div class="l">Custo conhecido</div><div class="d">para ' + u.known.length + ' de ' + u.atts.length + ' tentativas</div></div>' +
      '<div class="card tile" data-tile="per-item"><div class="v">' + (u.itemsCost ? usd(u.cost / u.itemsCost) : 'sem dado') + '</div><div class="l">Por item com custo conhecido</div><div class="d">' + u.itemsCost + ' de ' + u.items.length + ' itens</div></div>' +
      '<div class="card tile" data-tile="attempts"><div class="v">' + u.atts.length + '</div><div class="l">Tentativas encerradas</div><div class="d">' + u.items.length + ' itens</div></div></div>';
    h += '<div class="grid g2" style="margin-top:12px"><div class="card"><h2>Custo por agente e modelo</h2>' + (Object.keys(u.byAM).length ? Object.entries(u.byAM).map(([k, o]) =>
      '<div class="hbar" title="' + esc(k) + ': ' + o.n + ' tentativas, custo conhecido em ' + o.known + '"><span class="small mono">' + esc(k) + '</span><div class="track"><i style="width:' + (100 * o.cost / maxC) + '%"></i></div><span class="val">' + (o.known ? usd(o.cost) : 'custo desconhecido') + '</span></div>').join('') : '<p class="muted">Sem uso ainda.</p>') + '</div>' +
      '<div class="card"><h2>Tokens por agente</h2><div style="overflow-x:auto"><table class="small"><tr><th>Agente</th><th class="num">input</th><th class="num">cache_read</th><th class="num">cache_write</th><th class="num">output</th><th class="num">reasoning</th></tr>' +
      Object.entries(u.tok).map(([ag, t]) => '<tr data-agent="' + esc(ag) + '"><td>' + esc(ag) + '</td>' + ['input', 'cache_read', 'cache_write', 'output', 'reasoning'].map(k => '<td class="num">' + num(t[k]) + '</td>').join('') + '</tr>').join('') +
      '</table></div><p class="small muted">O input do codex inclui as leituras de cache e o do claude não; por isso não há total entre agentes.</p></div></div>';
    const phases = Object.keys(u.byPh);
    h += '<div class="card" style="margin-top:12px"><h2>Por fase</h2><table class="small"><tr><th>Fase</th><th class="num">Tentativas</th><th class="num">Tempo</th><th class="num">Custo</th></tr>' +
      phases.map(k => { const p = u.byPh[k]; return '<tr data-phase="' + esc(k) + '"><td>' + esc(k) + '</td><td class="num">' + p.n + '</td><td class="num">' + fmtMs(p.ms) + '</td><td class="num">' + (p.known ? usd(p.cost) + ' para ' + p.known + ' de ' + p.n : 'custo desconhecido') + '</td></tr>'; }).join('') + '</table></div>';
    const rows = u.items.slice(-20).reverse();
    h += '<div class="card" style="margin-top:12px"><h2>Por item <span class="small muted">(os 20 mais recentes)</span></h2>' + (rows.length ? '<table class="small"><tr><th>Item</th><th>Tentativas</th><th class="num">Tempo</th><th class="num">Custo</th><th>Rodadas de correção</th><th>Tokens (output por agente)</th></tr>' +
      rows.map(({ project, i }) => {
        const t = obj(i.total), r = obj(t.results);
        const res = RESULT_KEYS.filter(k => typeof r[k] === 'number' && r[k]).map(k => k + ' ' + r[k]).join(', ');
        return '<tr data-item="' + esc(project + '/' + i.item) + '"><td class="mono">' + esc(project) + ' ' + esc(i.item) + '</td><td>' + esc(t.attempts) + (res ? ' (' + esc(res) + ')' : '') + '</td><td class="num">' + fmtMs(t.wall_ms) + '</td><td class="num">' +
          (typeof t.cost_usd === 'number' && t.cost_known ? usd(t.cost_usd) + ' para ' + esc(t.cost_known) + ' de ' + esc(t.attempts) : 'custo desconhecido') + '</td><td>ci ' + esc(i.ci_fix_rounds == null ? '—' : i.ci_fix_rounds) + ', review ' + esc(i.review_fix_rounds == null ? '—' : i.review_fix_rounds) + '</td><td>' +
          arr(t.tokens).map(x => esc(obj(x).agent) + ' ' + num(obj(x).output)).join('; ') + '</td></tr>';
      }).join('') + '</table>' : '<p class="muted small">Nenhum item com tentativa ainda.</p>') + '</div>';
    const ow = reports.map(({ project, doc }) => ({ project, o: obj(doc).outside_waits })).filter(x => x.o);
    if (ow.length) h += '<div class="card" style="margin-top:12px"><h2>Esperas fora do orq</h2>' + ow.map(({ project, o }) => '<p class="small" data-outside="' + esc(project) + '">' + esc(project) + ': mediana ' + fmtMs(obj(o).median_ms) + ' em ' + esc(obj(o).median_items) + ' itens mesclados. <span class="muted">' + esc(obj(o).effort_not_measured) + '</span></p>').join('') + '</div>';
    h += '<div class="grid g2" style="margin-top:12px"><div class="card"><div class="row"><h3 class="grow" style="margin:0">Limites de assinatura</h3>' + seal('', 'O orq não lê cota de conta; nenhuma versão do roadmap planeja.') + '</div></div><div class="card"><div class="row"><h3 class="grow" style="margin:0">Orçamento do dia que para a fila</h3>' + seal('', 'O orq queue não tem limite de custo.') + '</div></div></div>';
    if (notMeasured.length) h += '<details class="card" style="margin-top:12px"><summary><b>O que o orq report não mede</b></summary><ul class="small">' + notMeasured.map(x => '<li class="mono">' + esc(x) + '</li>').join('') + '</ul></details>';
    return h;
  }

  // ---------- Erros: o que o backend devolve quando não há documento ----------
  const KIND_PT = {
    refused: 'O orq recusou', usage: 'Erro de uso do orq', failed: 'O orq falhou', timeout: 'O orq passou do prazo', not_found: 'orq não encontrado',
    spawn_failed: 'Não deu para iniciar o orq', bad_json: 'Documento fora do contrato', busy: 'Outra consulta em curso', invalid_request: 'Pedido recusado pelo app',
  };
  function renderOutcomeError(what, out) {
    out = obj(out);
    const title = C.label(KIND_PT, out.kind);
    let h = '<div class="card refusal" data-kind="' + esc(out.kind) + '" style="border-left:3px solid var(--fill-crit)"><div class="row"><b class="grow">' + esc(title) + '</b><span class="mono small">' + esc(what) + '</span></div>';
    const r = out.refusal ? obj(out.refusal) : null;
    if (r) h += '<table class="small" style="margin-top:6px"><tr><td class="mono">orq refused</td><td class="mono" data-what>' + esc(r.what) + '</td></tr>' +
      (r.why ? '<tr><td class="mono">Why</td><td class="mono" data-why>' + esc(r.why) + '</td></tr>' : '') + (r.next ? '<tr><td class="mono">Next</td><td class="mono" data-next>' + esc(r.next) + '</td></tr>' : '') + '</table>';
    else if (out.stderr) h += '<pre class="small" style="white-space:pre-wrap;margin:6px 0">' + esc(out.stderr) + '</pre>';
    if (out.detail) h += '<p class="small mono" style="margin:6px 0 0">' + esc(out.detail) + '</p>';
    if (out.kind === 'timeout') h += '<p class="small" style="margin:6px 0 0">Parado depois de ' + fmtMs(out.after_ms) + '.</p>';
    if (out.kind === 'failed') h += '<p class="small" style="margin:6px 0 0">exit ' + esc(out.exit == null ? 'por sinal' : out.exit) + '</p>';
    return h + '</div>';
  }

  // ---------- Marco 2: telas só de leitura a partir dos mesmos três documentos ----------
  const median = xs => {
    const v = xs.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  const pct = x => typeof x === 'number' && isFinite(x) ? Math.round(x * 100) + '%' : 'sem dado';
  const tile = (key, v, l, d, wait) => '<div class="card tile" data-tile="' + esc(key) + '"' + (wait ? ' data-loading' : '') + '><div class="v">' + (wait ? '<span class="muted">…</span>' : v) + '</div><div class="l">' + esc(l) + '</div><div class="d">' + esc(d || '') + '</div></div>';
  const inScope = (scope, project) => scope === 'all' || project === scope;
  // reports === null: o orq report ainda não chegou. A tela mostra "lendo", nunca zero.
  const LOADING = '<span class="muted" data-loading>lendo o orq report…</span>';

  // Roadmap: as três listas do queue.toml, na ordem do arquivo, lidas do orq status.
  function renderRoadmap(doc, opt) {
    const scope = (opt || {}).project || 'all';
    const entries = arr(doc.entries).map(obj).filter(e => inScope(scope, e.project));
    const lane = (list, name, desc) => {
      const l = entries.filter(e => e.list === list);
      return '<section class="lane" data-lane="' + list + '"><div class="row"><b class="grow">' + esc(name) + '</b><span class="muted small">' + l.length + ' itens</span></div><div class="muted small">' + esc(desc) + '</div>' +
        l.map((e, n) => {
          const i = obj(itemOf(doc, e.project, e.item)), card = obj(i.card);
          const st = e.state === 'done' ? 'good' : e.state === 'waits_for_person' ? 'crit' : e.state === 'running' ? 'info' : e.reason === 'not_in_now' ? '' : 'warn';
          return '<div class="ri" style="cursor:default" data-entry="' + esc(e.project + '/' + e.item) + '"><span class="muted small">' + (n + 1) + '</span><span class="mono small" style="white-space:nowrap">' + esc(e.project) + ' ' + esc(e.item) + '</span>' +
            '<span class="t small muted">' + esc(i.areas || '') + '</span><span class="badge ' + st + '" title="' + esc(e.text) + '">' + esc(entryTitle(e)) + '</span>' +
            (card.complete === true ? '<span class="badge">ficha ok · ' + esc(card.criteria) + ' critérios</span>' : card.complete === false ? '<span class="badge warn" title="' + esc(card.text) + '">ficha: ' + esc(arr(card.gaps).join(', ')) + '</span>' : '') + '</div>';
        }).join('') + (l.length ? '' : '<p class="muted small" style="margin:8px 0 0">Nenhum item.</p>') + '</section>';
    };
    return '<div class="row"><h1 class="grow">Roadmap' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq status --json: entries[].list') + '</div>' +
      '<p class="lead">As três listas do queue.toml, que você edita à mão: o orq nunca escreve esse arquivo. O orq queue puxa só de Now, de cima para baixo.</p>' +
      '<div class="lanes">' + lane('later', 'Later', 'Ideias sem compromisso.') + lane('next', 'Next', 'Próximas; nunca puxadas.') + lane('now', 'Now', 'O orq queue puxa daqui.') + '</div>' +
      '<div class="row" style="margin-top:12px">' + off('Mover entre listas', '', 'O app não escreve o queue.toml: edite o arquivo à mão.') + off('Novo item', '0.3 Control', 'Criar item por ferramenta é da 0.3 Control.') + '</div>';
  }

  // Vagas, PR e CI: slots do orq status; rodadas e PRs do orq report.
  function renderRunners(doc, reports, opt) {
    const scope = (opt || {}).project || 'all';
    const L = obj(doc.limits), slots = obj(doc.slots);
    const cell = (sl, kind) => {
      sl = obj(sl);
      const busy = sl.state && sl.state !== 'free';
      return '<div class="slot' + (busy ? ' busy' : '') + '" data-slot="' + esc(kind + '-' + sl.index) + '"><b>' + esc(kind + '-' + sl.index) + '</b> <span class="muted small">' + esc(busy ? sl.state + (sl.pid != null ? ', pid ' + sl.pid : '') : 'livre') + '</span>' +
        (sl.session_dir ? '<div class="small mono" style="word-break:break-all">' + esc(sl.session_dir) + '</div>' : '') + (sl.detail ? '<div class="small">' + esc(sl.detail) + '</div>' : '') + '</div>';
    };
    const loading = reports == null;
    const reps = (reports || []).filter(r => inScope(scope, r.project));
    const fixRows = reps.flatMap(({ project, doc }) => arr(obj(doc).items).map(obj).filter(i => arr(i.rounds).length).map(i => ({ project, i })));
    const prRows = reps.flatMap(({ project, doc }) => arr(obj(obj(doc).shipcraft).items).map(obj).flatMap(si => arr(si.prs).map(pr => ({ project, item: si.item, pr: obj(pr) }))));
    const merges = reps.flatMap(({ doc }) => arr(obj(obj(doc).outside_waits).items).flatMap(o => arr(obj(o).waits).map(obj).filter(w => w.kind === 'merge').map(w => w.ms)));
    const card = (title, used, k) => '<div class="card"><div class="row"><h2 class="grow" style="margin:0">' + esc(title) + '</h2>' + meterBadge('', used) + '</div><div class="slots" style="margin-top:8px">' + arr(slots[k]).map(s => cell(s, k === 'runners' ? 'runner' : 'session')).join('') + '</div></div>';
    return '<div class="row"><h1 class="grow">Vagas, PR e CI' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq status + orq report') + '</div>' +
      '<p class="lead">Cada <span class="mono">shipcraft pr</span> roda o CI local e a revisão nesta máquina e segura uma vaga de runner e uma de sessão.</p>' +
      '<div class="grid g2">' + card('Vagas de runner', L.runners, 'runners') + card('Vagas de sessão', L.sessions, 'sessions') + '</div>' +
      '<div class="grid g2" style="margin-top:12px"><div class="card"><h2 style="margin-top:0">Rodadas de correção ' + srcb('orq report: rounds[]') + '</h2>' +
      (loading ? '<p class="small">' + LOADING + '</p>' : fixRows.length ? '<table class="small"><tr><th>Item</th><th>ci</th><th>review</th><th>Rodadas</th></tr>' + fixRows.slice(-12).reverse().map(({ project, i }) => '<tr data-fix="' + esc(project + '/' + i.item) + '"><td class="mono">' + esc(project + ' ' + i.item) + '</td><td>' + esc(i.ci_fix_rounds) + '</td><td>' + esc(i.review_fix_rounds) + '</td><td>' + arr(i.rounds).map(x => esc(obj(x).reason) + ' (' + esc(obj(x).last) + ')').join(', ') + '</td></tr>').join('') + '</table>' : '<p class="muted small">Nenhuma rodada ainda.</p>') + '</div>' +
      '<div class="card"><h2 style="margin-top:0">PRs mesclados ' + srcb('orq report: shipcraft.prs[]') + '</h2><p class="small" data-merge-median>Do CI verde até o seu merge: ' + (loading ? LOADING : 'mediana ' + fmtMs(median(merges)) + ' em ' + merges.length + ' merges.') + '</p>' +
      (loading ? '' : prRows.length ? '<table class="small"><tr><th>PR</th><th>Item</th><th>Rodadas de revisão</th><th>Aprovado de primeira</th><th class="num">RED até o merge</th></tr>' + prRows.slice(-10).reverse().map(({ project, item, pr }) => '<tr data-pr-row="' + esc(pr.pr) + '"><td>#' + esc(pr.pr) + '</td><td class="mono">' + esc(project + ' ' + item) + '</td><td>' + esc(pr.rounds) + '</td><td>' + (pr.first_round_approved === true ? 'sim' : pr.first_round_approved === false ? 'não' : '—') + '</td><td class="num">' + fmtMs(typeof pr.red_to_merge === 'number' ? pr.red_to_merge * 1000 : null) + '</td></tr>').join('') + '</table>' : '<p class="muted small">Nenhum PR mesclado ainda.</p>') + '</div></div>' +
      '<div class="card" style="margin-top:12px"><div class="row"><h2 class="grow" style="margin:0">Releases</h2>' + seal('Later', 'O orq não sabe de release; o trem de release está em Later.') + '</div></div>';
  }

  // Gargalos: retrato de agora (status, pending) e latências medidas (report).
  function renderGargalos(doc, pending, reports, opt) {
    const scope = (opt || {}).project || 'all';
    const es = arr(doc.entries).map(obj).filter(e => inScope(scope, e.project) && !(e.state === 'waits' && e.reason === 'not_in_now'));
    const groups = {};
    es.filter(e => e.state === 'waits' || e.state === 'waits_for_person').forEach(e => { const k = e.state + ':' + e.reason; (groups[k] = groups[k] || []).push(e); });
    const gk = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length), max = Math.max(1, ...gk.map(k => groups[k].length));
    const loading = reports == null;
    const reps = (reports || []).filter(r => inScope(scope, r.project));
    const its = reps.flatMap(({ doc }) => arr(obj(doc).items).map(obj));
    const prs = reps.flatMap(({ doc }) => arr(obj(obj(doc).shipcraft).items).flatMap(si => arr(obj(si).prs).map(obj)));
    const ows = reps.map(({ doc }) => obj(doc).outside_waits).filter(Boolean).map(obj);
    const owItems = ows.flatMap(o => arr(o.items).map(obj));
    const noFix = its.filter(i => i.ci_fix_rounds === 0 && i.review_fix_rounds === 0).length;
    const L = obj(doc.limits);
    const meter = (l, u) => { u = obj(u); const a = typeof u.allowed === 'number' && u.allowed > 0 ? u.allowed : null; return '<div style="margin:8px 0"><div class="row small"><span class="grow">' + esc(l) + '</span><span>' + esc(u.used == null ? '?' : u.used) + ' de ' + esc(u.allowed == null ? '?' : u.allowed) + '</span></div><div class="meter"><i style="width:' + (a && typeof u.used === 'number' ? Math.min(100, Math.round(100 * u.used / a)) : 0) + '%"></i></div></div>'; };
    const top = gk[0];
    const medianItems = ows.reduce((s, o) => s + (typeof o.median_items === 'number' ? o.median_items : 0), 0);
    return '<div class="row"><h1 class="grow">Gargalos' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq status + orq pending + orq report') + '</div>' +
      '<p class="lead">O retrato de agora (orq status, sem histórico) e as latências medidas por item (orq report).</p>' +
      '<div class="grid g6">' + tile('merged', medianItems, 'Itens mesclados', loading ? 'lendo o orq report…' : 'median_items do orq report', loading) +
      tile('outside', ows.length === 1 ? fmtMs(ows[0].median_ms) : fmtMs(median(owItems.filter(o => !o.open).map(o => o.waited_ms))), 'Espera fora do orq', loading ? 'lendo o orq report…' : 'mediana; latência, não esforço', loading) +
      tile('red-merge', prs.length ? fmtMs(median(prs.map(p => typeof p.red_to_merge === 'number' ? p.red_to_merge * 1000 : null))) : 'sem dado', 'RED até o merge', loading ? 'lendo o orq report…' : 'Shipcraft, mediana', loading) +
      tile('first-round', prs.length ? pct(prs.filter(p => p.first_round_approved === true).length / prs.length) : 'sem dado', 'Revisão aprovada de primeira', loading ? 'lendo o orq report…' : prs.length + ' PRs', loading) +
      tile('no-fix', its.length ? pct(noFix / its.length) : 'sem dado', 'Itens sem rodada de correção', loading ? 'lendo o orq report…' : its.length + ' itens', loading) +
      tile('pending', pending ? (scope === 'all' && typeof pending.count === 'number' ? pending.count : arr(pending.entries).map(obj).filter(e => inScope(scope, e.project)).length) : '—', 'Esperando você agora', 'orq pending') + '</div>' +
      (top ? '<div class="verdict" data-top="' + esc(groups[top][0].reason) + '"><b>Onde está parado agora: ' + esc(C.reasonLabel(groups[top][0].reason)) + '.</b> ' + groups[top].length + ' de ' + es.length + ' entradas ativas.</div>' : '<div class="verdict" data-top="">Nenhuma entrada de Now esperando agora.</div>') +
      '<div class="grid g2"><div class="card"><h2 style="margin-top:0">Quem espera agora e por quê</h2>' +
      (gk.length ? gk.map(k => { const e = groups[k][0]; return '<div class="hbar" data-group="' + esc(k) + '" title="' + esc(groups[k].map(x => x.project + ' ' + x.item).join(', ')) + '"><span class="small">' + (e.state === 'waits_for_person' ? 'você: ' : '') + esc(C.reasonLabel(e.reason)) + '</span><div class="track"><i' + (k === top ? ' class="top"' : '') + ' style="width:' + (100 * groups[k].length / max) + '%"></i></div><span class="val">' + groups[k].length + '</span></div>'; }).join('') : '<p class="muted small">Ninguém espera.</p>') + '</div>' +
      '<div class="card"><h2 style="margin-top:0">Recursos agora</h2>' + meter('Itens em andamento (geral)', L.wip) + arr(doc.projects).map(obj).filter(p => inScope(scope, p.name)).map(p => meter('Em andamento em ' + p.name, p.wip)).join('') + meter('Sessões de agente', L.sessions) + meter('Vagas de runner', L.runners) + '</div></div>' +
      '<div class="card" style="margin-top:12px"><h2 style="margin-top:0">Esperas fora do orq por item</h2>' +
      (loading ? '<p class="small">' + LOADING + '</p>' : owItems.length ? '<table class="small"><tr><th>Item</th><th>Esperas</th><th class="num">Total</th><th>Fora do orq</th></tr>' + owItems.slice(-12).reverse().map(o => '<tr data-wait="' + esc(o.item) + '"><td class="mono">' + esc(o.item) + '</td><td>' + arr(o.waits).map(obj).map(w => w.kind === 'merge' ? 'merge ' + fmtMs(w.ms) : 'parou (' + esc(w.phase) + ' ' + esc(w.result) + ') ' + (typeof w.ms === 'number' ? fmtMs(w.ms) : 'aberta')).join('; ') + '</td><td class="num">' + fmtMs(o.waited_ms) + '</td><td>merges ' + esc(obj(o.outside_actions).merges) + ', reruns ' + esc(obj(o.outside_actions).reruns) + ', reparos ' + esc(obj(o.outside_actions).hand_repairs) + '</td></tr>').join('') + '</table>' : '<p class="muted small">Sem esperas medidas ainda.</p>') + '</div>' +
      '<div class="card" style="margin-top:12px"><div class="row"><h2 class="grow" style="margin:0">Entradas por estado ao longo do tempo</h2>' + seal('amostrado pelo app', 'O orq status é um retrato; o histórico precisaria ser amostrado pelo app.') + '</div></div>';
  }

  // Projetos: cada projeto da fila e os seus itens, do orq status.
  function renderProjetos(doc, opt) {
    const scope = (opt || {}).project || 'all';
    return '<div class="row"><h1 class="grow">Projetos</h1>' + srcb('orq status --json: projects[]') + '</div>' +
      '<p class="lead">Os projetos do queue.toml e o que o orq status lê de cada item: áreas, lock, worktree, branches e ficha.</p>' +
      arr(doc.projects).map(obj).filter(p => inScope(scope, p.name)).map(p => {
        const w = obj(p.wip);
        return '<div class="card" style="margin-bottom:12px" data-project="' + esc(p.name) + '"><div class="row"><h2 class="grow" style="margin:0">' + esc(p.name) + '</h2>' + meterBadge('work in progress', w) +
          (p.card_gate ? '<span class="badge">card_gate</span>' : '') + (p.stale_base_behind ? '<span class="badge warn" title="' + esc(p.stale_base_detail) + '">' + esc(p.stale_base_behind) + ' commit(s) atrás</span>' : '<span class="badge">base: ' + esc(p.stale_base || '—') + '</span>') + '</div>' +
          '<p class="small mono muted">' + esc(p.path) + '</p>' + (p.problem ? '<div class="attention"><b>Ilegível.</b> <span class="mono small">' + esc(p.problem) + '</span></div>' : '') +
          '<table class="small"><tr><th>Item</th><th>Áreas</th><th>Última linha</th><th>Item lock</th><th>Worktree</th><th>Branches</th><th>Ficha</th></tr>' +
          arr(p.items).map(obj).map(i => {
            const l = i.item_lock ? obj(i.item_lock) : null, card = obj(i.card);
            return '<tr data-item="' + esc(p.name + '/' + i.id) + '"><td class="mono">' + esc(i.id) + '</td><td>' + esc(i.areas || '*') + '</td><td>' + esc(lastRowText(i.last_row) || 'nenhuma') + '</td><td>' +
              (l ? (l.held ? 'segurado' : 'livre') + (l.pid != null ? ', pid ' + esc(l.pid) : '') : esc(i.item_lock_error || 'nenhum')) + '</td><td class="mono">' + esc(i.worktree || '—') + '</td><td class="mono">' + esc(arr(i.branches).join(', ') || '—') + '</td><td>' +
              (card.complete === true ? 'completa, ' + esc(card.criteria) + ' critérios' : card.complete === false ? 'faltando: ' + esc(arr(card.gaps).join(', ')) : '—') + (i.item_file_error ? '<div style="color:var(--warn)">' + esc(i.item_file_error) + '</div>' : '') + '</td></tr>';
          }).join('') + '</table></div>';
      }).join('');
  }

  // ---------- Agentes e modelos: quem fez cada fase, do orq report (agent, model, effort por tentativa) ----------
  function agentsData(reports) {
    const rows = {}, lastByPhase = {};
    reports.forEach(({ project, doc }) => arr(obj(doc).items).map(obj).forEach(i => arr(i.attempts).map(obj).forEach(a => {
      const phase = a.phase || '?';
      const key = phase + '|' + (a.agent || '?') + '|' + (a.model || '') + '|' + (a.effort || '');
      const r = rows[key] = rows[key] || { phase, agent: a.agent || '?', model: a.model || null, effort: a.effort || null, n: 0, closed: 0, ok: 0, ms: [], known: 0, cost: 0, last: null };
      r.n++;
      if (a.result != null) { r.closed++; if (a.result === 'ok') r.ok++; if (typeof a.wall_ms === 'number') r.ms.push(a.wall_ms); }
      if (typeof a.cost_usd === 'number') { r.known++; r.cost += a.cost_usd; }
      if (a.started && (!r.last || a.started > r.last)) r.last = a.started;
      const cur = lastByPhase[phase];
      if (a.started && (!cur || a.started > cur.started)) lastByPhase[phase] = { started: a.started, agent: a.agent, model: a.model, effort: a.effort, project, item: i.item };
    })));
    return { rows: Object.values(rows), lastByPhase };
  }
  const PHASE_ORDER = ['red', 'green', 'fix', 'draft'];
  const phaseRank = p => { const i = PHASE_ORDER.indexOf(p); return i < 0 ? PHASE_ORDER.length : i; };

  function renderAgentes(reports, opt) {
    const scope = (opt || {}).project || 'all';
    let h = '<div class="row"><h1 class="grow">Agentes e modelos' + (scope === 'all' ? '' : ' · ' + esc(scope)) + '</h1>' + srcb('orq report: attempts[].agent, model, effort') + '</div>' +
      '<p class="lead">Quem fez cada fase, lido das tentativas do journal. Os papéis em si ficam no <span class="mono">[roles]</span> do <span class="mono">.shipcraft.toml</span> de cada projeto, que você edita à mão.</p>';
    if (reports == null) return h + '<p class="small">' + LOADING + '</p>';
    const d = agentsData(reports.filter(r => inScope(scope, r.project)));
    if (!d.rows.length) return h + '<p class="muted">Nenhuma tentativa no journal ainda.</p>';
    const phases = Object.keys(d.lastByPhase).sort((a, b) => phaseRank(a) - phaseRank(b) || a.localeCompare(b));
    h += '<h2>Último por fase</h2><div class="grid g4">' + phases.map(p => {
      const l = d.lastByPhase[p];
      return '<div class="card tile" data-last-phase="' + esc(p) + '"><div class="l">' + esc(p) + '</div><div class="v" style="font-size:18px">' + esc(l.agent || '?') + '</div><div class="d mono">' + esc(l.model || 'modelo padrão') + (l.effort ? ' · effort ' + esc(l.effort) : '') + '</div><div class="d">' + esc(l.project + ' ' + l.item) + ' · ' + esc(hhmm(l.started)) + '</div></div>';
    }).join('') + '</div>';
    const rows = d.rows.sort((a, b) => phaseRank(a.phase) - phaseRank(b.phase) || b.n - a.n);
    h += '<div class="card" style="margin-top:12px"><h2 style="margin-top:0">Por fase, agente e modelo</h2><table class="small"><tr><th>Fase</th><th>Agente</th><th>Modelo</th><th>Effort</th><th class="num">Tentativas</th><th class="num">ok</th><th class="num">Tempo mediano</th><th class="num">Custo</th><th>Última</th></tr>' +
      rows.map(r => '<tr data-agent-row="' + esc(r.phase + '|' + r.agent + '|' + (r.model || '')) + '"><td>' + esc(r.phase) + '</td><td>' + esc(r.agent) + '</td><td class="mono">' + esc(r.model || 'padrão') + '</td><td>' + esc(r.effort || '—') + '</td><td class="num">' + r.n + '</td><td class="num">' + (r.closed ? pct(r.ok / r.closed) : 'sem dado') + '</td><td class="num">' + fmtMs(median(r.ms)) + '</td><td class="num">' + (r.known ? usd(r.cost) + ' para ' + r.known + ' de ' + r.n : 'custo desconhecido') + '</td><td>' + esc(r.last ? r.last.slice(0, 10) : '—') + '</td></tr>').join('') + '</table>' +
      '<p class="small muted">"ok" conta só as tentativas encerradas. O codex não informa custo.</p></div>' +
      '<div class="row" style="margin-top:12px">' + off('Trocar o agente de uma fase', '', 'Os papéis ficam no [roles] do .shipcraft.toml; o app não escreve esse arquivo.') + '</div>';
    return h;
  }

  const api = { renderAgentes, agentsData, renderRoadmap, renderRunners, renderGargalos, renderProjetos, median, esc, fmtMs, usd, renderBoard, renderInbox, renderUso, renderOutcomeError, pendingCard, usage, seal, off };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Views = api;
})(this);
