// Leitura dos documentos v1 do orq (orq-status, orq-pending, orq-report).
// Regras do contrato: os documentos v1 só ganham chaves; o app ignora chaves desconhecidas,
// e um valor de código desconhecido (state, reason, action) aparece como o próprio código,
// nunca derruba a tela. Os rótulos vêm dos campos de código, não da prosa em inglês do orq.
(function (root) {
  'use strict';

  const SCHEMAS = { status: 'orq-status', pending: 'orq-pending', report: 'orq-report' };

  // Confere o documento antes de qualquer tela lê-lo. Devolve null quando está ok, ou o motivo.
  function docProblem(kind, doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'o documento não é um objeto JSON';
    if (doc.schema !== SCHEMAS[kind]) return 'schema ' + JSON.stringify(doc.schema) + ', esperado ' + JSON.stringify(SCHEMAS[kind]);
    if (doc.version !== 1) return 'versão ' + JSON.stringify(doc.version) + ' de ' + SCHEMAS[kind] + '; este app lê só a versão 1';
    return null;
  }

  const STATE = { running: 'Rodando', can_start: 'Pode começar', waits: 'Espera', waits_for_person: 'Espera você', done: 'Concluído' };
  const START = { fresh: 'do zero', resume: 'retomando' };
  const REASON = {
    // orq status, state waits
    not_in_now: 'fora de Now', area_held: 'mesma área', project_limit: 'limite do projeto', overall_limit: 'limite geral',
    overall_unknown: 'limite geral desconhecido', project_unread: 'projeto ilegível', stale_base: 'main local atrás',
    no_facts: 'sem dados do projeto', unknown_project: 'projeto fora da fila', started_already: 'já começou', card: 'ficha incompleta',
    // orq status, state waits_for_person
    refused: 'sessão recusou', failed: 'sessão falhou', wrong_test: 'teste errado', ok_end: 'parou depois do PR',
    two_interrupts: 'interrompido duas vezes', no_rows: 'worktree sem linha no journal', branch_exists: 'branch sem worktree',
    old_layout: 'branch no checkout do projeto',
    // orq pending
    merge_wait: 'espera o seu merge',
  };
  const ACTIONS = {
    rerun: 'Rodar de novo', judge_test: 'Julgar o teste', pr_stage: 'Estágio do PR', merge: 'Mesclar o PR',
    clean_branch: 'Limpar a branch', switch_back: 'Voltar ao main', pull: 'Puxar o main', fix_base: 'Arrumar o main',
    fix_project: 'Arrumar o projeto', read_status: 'Ler o orq status',
  };
  const LISTS = { now: 'Now', next: 'Next', later: 'Later' };

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  // Rótulo de um código; desconhecido → o próprio código (ou "—" quando vazio).
  const label = (table, code) => code == null || code === '' ? '—' : has(table, code) ? table[code] : String(code);
  const stateLabel = c => label(STATE, c);
  const reasonLabel = c => label(REASON, c);
  const listLabel = c => label(LISTS, c);
  // O contrato manda tratar uma ação desconhecida como read_status.
  const actionCode = c => has(ACTIONS, c) ? c : 'read_status';
  const actionLabel = c => ACTIONS[actionCode(c)];
  const isKnown = (table, c) => has(table, c);

  const arr = v => Array.isArray(v) ? v : [];
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};

  // Colunas do quadro, pelo state e reason do orq status. Um state desconhecido vai para "Outros".
  const COLUMNS = [
    { id: 'out', name: 'Next e Later', test: e => e.state === 'waits' && e.reason === 'not_in_now' },
    { id: 'can_start', name: 'Pode começar', test: e => e.state === 'can_start' },
    { id: 'waits', name: 'Espera', test: e => e.state === 'waits' && e.reason !== 'not_in_now' },
    { id: 'running', name: 'Rodando', test: e => e.state === 'running' },
    { id: 'waits_for_person', name: 'Espera você', test: e => e.state === 'waits_for_person' },
    { id: 'done', name: 'Concluído', test: e => e.state === 'done' },
  ];
  function columnOf(e) {
    const c = COLUMNS.find(c => c.test(e));
    return c ? c.id : 'other';
  }

  // orq answer <file> <id> retry|hold (item 069): quais ações aceitam cada resposta,
  // como em orq-core/src/pending.rs (PendingChoice). Uma ação desconhecida não aceita nenhuma.
  const ANSWERS = { retry: ['rerun', 'pr_stage'], hold: ['rerun', 'pr_stage', 'judge_test'] };
  const canAnswer = (action, choice) => has(ANSWERS, choice) && ANSWERS[choice].includes(action);

  const api = { ANSWERS, canAnswer, SCHEMAS, STATE, REASON, ACTIONS, START, COLUMNS, docProblem, label, stateLabel, reasonLabel, listLabel, actionCode, actionLabel, isKnown, arr, obj, columnOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Contract = api;
})(this);
