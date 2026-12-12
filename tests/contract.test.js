// Testes de contrato do front: as funções de tela reais sobre as fixtures reais do orq 0.39.0.
// Rodar: npm test (node --test tests/)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/js/contract.js');
const V = require('../src/js/views.js');

const fx = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const count = (h, needle) => h.split(needle).length - 1;
const attr = s => V.esc(s);

const STATUS = fx('status-real.json');           // a fila real de 2026-12-11: 3 done, 1 running
const STATUS_LOJA = fx('loja-status.json');      // fila descartável: 2 esperando você, 1 esperando área
const PENDING_EMPTY = fx('pending-real-empty.json');
const PENDING = fx('loja-pending.json');         // refused (rerun) e ok_end (pr_stage) com PR e recusa
const REPORT = fx('report-real.json');           // o journal real do orq, 54 itens

const ALL = [['status', STATUS], ['status', STATUS_LOJA], ['pending', PENDING_EMPTY], ['pending', PENDING], ['report', REPORT]];
const render = (kind, doc) => kind === 'status' ? V.renderBoard(doc) : kind === 'pending' ? V.renderInbox(doc) : V.renderUso([{ project: 'orq', doc }]);

// Põe uma chave desconhecida em todo objeto do documento, em qualquer profundidade.
function inject(v, n = { i: 0 }) {
  if (Array.isArray(v)) return v.map(x => inject(x, n));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = inject(x, n);
    const i = n.i++;
    o['chave_nova_' + i] = [null, 'texto <b>novo</b>', 42, { aninhado: [1, { x: true }] }, [], false][i % 6];
    return o;
  }
  return v;
}

test('as fixtures reais passam na conferência de schema e versão', () => {
  for (const [kind, doc] of ALL) assert.equal(C.docProblem(kind, doc), null, kind);
});

test('schema errado, versão 2 e documento que não é objeto são recusados', () => {
  assert.match(C.docProblem('pending', STATUS), /schema "orq-status", esperado "orq-pending"/);
  const v2 = clone(PENDING); v2.version = 2;
  assert.match(C.docProblem('pending', v2), /versão 2/);
  assert.match(C.docProblem('report', []), /não é um objeto/);
  assert.match(C.docProblem('status', null), /não é um objeto/);
});

test('o app ignora chaves desconhecidas: a tela sai igual com e sem elas', () => {
  for (const [kind, doc] of ALL) {
    const withKeys = inject(clone(doc));
    assert.equal(C.docProblem(kind, withKeys), null);
    assert.equal(render(kind, withKeys), render(kind, doc), kind + ' mudou com chaves novas');
  }
});

test('Quadro: cada entrada do orq status vira um cartão na coluna do seu state', () => {
  for (const doc of [STATUS, STATUS_LOJA]) {
    const h = V.renderBoard(doc);
    for (const e of doc.entries) assert.equal(count(h, 'data-entry="' + attr(e.project + '/' + e.item) + '"'), 1, e.item);
    for (const col of C.COLUMNS) {
      const n = doc.entries.filter(col.test).length;
      assert.ok(h.includes('data-col="' + col.id + '"><header><span>' + col.name + '</span><span class="n">' + n + '</span>'), col.id + ' = ' + n);
    }
    assert.ok(!h.includes('data-col="other"'), 'sem coluna Outros quando todo state é conhecido');
  }
});

test('Quadro real: 3 concluídos, 1 rodando, limites usados de permitidos', () => {
  const h = V.renderBoard(STATUS);
  assert.equal(count(h, 'data-state="done"'), 3);
  assert.equal(count(h, 'data-state="running"'), 1);
  assert.ok(h.includes('work in progress ' + STATUS.limits.wip.used + ' de ' + STATUS.limits.wip.allowed));
  assert.ok(h.includes('sessions ' + STATUS.limits.sessions.used + ' de ' + STATUS.limits.sessions.allowed));
  assert.ok(h.includes('Rodando'));
  assert.ok(!h.includes('data-attention="person"'));
});

test('Quadro com gente esperando: o aviso conta as entradas waits_for_person e o rótulo vem do reason', () => {
  const h = V.renderBoard(STATUS_LOJA);
  const n = STATUS_LOJA.entries.filter(e => e.state === 'waits_for_person').length;
  assert.equal(n, 2);
  assert.ok(h.includes('Esperando você (2)'));
  assert.ok(h.includes('Espera você: sessão recusou'));
  assert.ok(h.includes('Espera você: parou depois do PR'));
  assert.ok(h.includes('Espera: mesma área'));
});

test('Quadro filtra por projeto', () => {
  assert.equal(count(V.renderBoard(STATUS, { project: 'outro' }), 'data-entry='), 0);
  assert.equal(count(V.renderBoard(STATUS, { project: 'orq' }), 'data-entry='), STATUS.entries.length);
});

test('Precisa de você: cada entrada com id, ação traduzida, recusa, PR e comando', () => {
  const h = V.renderInbox(PENDING);
  assert.ok(h.includes('data-count="' + PENDING.count + '"'));
  for (const e of PENDING.entries) {
    assert.equal(count(h, 'data-id="' + attr(e.id) + '"'), 1, e.id);
    assert.ok(h.includes('data-action="' + e.action + '"'));
    for (const line of e.refusal || []) assert.ok(h.includes(V.esc(line)), line);
    if (e.command) assert.ok(h.includes('data-command>' + V.esc(e.command.text) + '</code>'));
  }
  assert.ok(h.includes('Rodar de novo'));
  assert.ok(h.includes('Estágio do PR'));
  assert.ok(h.includes('data-pr="80"'));
  assert.ok(h.includes('Itens parados (2)'));
});

test('Precisa de você: orq answer aparece desabilitado com o selo "ainda sem back"', () => {
  const h = V.renderInbox(PENDING);
  const buttons = h.match(/<button[^>]*>orq answer (retry|hold)<\/button>/g) || [];
  assert.equal(buttons.length, 2 * PENDING.entries.length);
  for (const b of buttons) assert.ok(b.includes(' disabled'), b);
  assert.ok(h.includes('ainda sem back'));
  assert.ok(!/data-act="answer"/.test(h));
});

test('Precisa de você vazio (a fila real agora): contagem 0 e mensagens de vazio', () => {
  const h = V.renderInbox(PENDING_EMPTY);
  assert.ok(h.includes('data-count="0"'));
  assert.ok(h.includes('Nenhum item parado esperando você.'));
  assert.ok(h.includes('Nenhum PR esperando o seu merge.'));
});

test('Uso e custo: números iguais aos calculados direto do orq report real', () => {
  const closed = REPORT.items.flatMap(i => i.attempts).filter(a => a.result != null);
  const known = closed.filter(a => typeof a.cost_usd === 'number');
  const cost = known.reduce((s, a) => s + a.cost_usd, 0);
  const u = V.usage([{ project: 'orq', doc: REPORT }]);
  assert.equal(u.atts.length, closed.length);
  assert.equal(u.known.length, known.length);
  assert.ok(Math.abs(u.cost - cost) < 1e-9);
  const h = V.renderUso([{ project: 'orq', doc: REPORT }]);
  assert.ok(h.includes('para ' + known.length + ' de ' + closed.length + ' tentativas'));
  assert.ok(h.includes(V.usd(cost)));
  for (const agent of new Set(closed.map(a => a.agent))) {
    const out = closed.filter(a => a.agent === agent).reduce((s, a) => s + (a.tokens.output || 0), 0);
    assert.equal(u.tok[agent].output, out, agent);
    assert.ok(h.includes('data-agent="' + agent + '"'));
  }
  for (const ph of new Set(closed.map(a => a.phase))) assert.ok(h.includes('data-phase="' + ph + '"'), ph);
  assert.ok(h.includes('data-outside="orq"'), 'outside_waits presente no report real');
});

test('Uso e custo sem as chaves condicionais (outside_waits, shipcraft) não quebra', () => {
  const r = clone(REPORT); delete r.outside_waits; delete r.shipcraft; delete r.not_measured;
  const h = V.renderUso([{ project: 'orq', doc: r }]);
  assert.ok(!h.includes('data-outside'));
  assert.ok(h.includes('Custo conhecido'));
  assert.ok(V.renderUso([]).includes('Sem uso ainda.'));
});

test('valores de código desconhecidos aparecem como o próprio código; ação desconhecida vira read_status', () => {
  const s = clone(STATUS_LOJA);
  s.entries[0].state = 'pausado_novo'; s.entries[1].reason = 'razao_nova';
  const h = V.renderBoard(s);
  assert.ok(h.includes('data-col="other"'));
  assert.ok(h.includes('pausado_novo'));
  assert.ok(h.includes('Espera você: razao_nova'));
  const p = clone(PENDING);
  p.entries[0].action = 'acao_nova'; p.entries[0].reason = 'razao_nova';
  const hp = V.renderInbox(p);
  assert.ok(hp.includes('data-action="read_status"'));
  assert.ok(hp.includes('Ler o orq status'));
  assert.ok(hp.includes('title="action: acao_nova"'));
  assert.equal(C.actionCode('merge'), 'merge');
  assert.equal(C.stateLabel(undefined), '—');
});

test('texto vindo do orq é escapado', () => {
  const s = clone(STATUS_LOJA);
  s.entries[0].text = '<img src=x onerror=alert(1)>';
  const h = V.renderBoard(s);
  assert.ok(!h.includes('<img src=x'));
  assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('a recusa do orq (três linhas) aparece separada em orq refused, Why e Next', () => {
  const stderr = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'refusal-status.stderr.txt'), 'utf8');
  const [what, why, next] = stderr.trim().split('\n').map(l => l.replace(/^(orq refused|Why|Next): /, ''));
  const h = V.renderOutcomeError('orq status /nonexistent/q.toml --json', { kind: 'refused', refusal: { what, why, next }, stderr });
  assert.ok(h.includes('data-kind="refused"'));
  assert.ok(h.includes('O orq recusou'));
  assert.ok(h.includes('data-what>queue file /nonexistent/q.toml cannot be read<'));
  assert.ok(h.includes('data-why>/nonexistent/q.toml does not exist<'));
  assert.ok(h.includes('data-next>give orq the path of a queue file it can read<'));
  // Sem as três linhas, o stderr cru aparece.
  assert.ok(V.renderOutcomeError('x', { kind: 'failed', exit: 101, stderr: 'panic' }).includes('panic'));
  assert.ok(V.renderOutcomeError('x', { kind: 'timeout', after_ms: 20000 }).includes('passou do prazo'));
  assert.ok(V.renderOutcomeError('x', { kind: 'tipo_novo' }).includes('tipo_novo'));
});
