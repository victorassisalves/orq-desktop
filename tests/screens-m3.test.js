// Marco 3: Agentes e modelos, respostas preparadas (desligadas até o item 082) e estados vazios.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/js/contract.js');
const V = require('../src/js/views.js');

const fx = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', n), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const count = (h, s) => h.split(s).length - 1;
const STATUS = fx('status-real.json'), PENDING = fx('loja-pending.json'), REPORT = fx('report-real.json');
const REPS = [{ project: 'orq', doc: REPORT }];

function inject(v, n = { i: 0 }) {
  if (Array.isArray(v)) return v.map(x => inject(x, n));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = inject(x, n);
    o['chave_nova_' + n.i] = [null, '<b>x</b>', 7, { a: [1] }, [], true][n.i++ % 6];
    return o;
  }
  return v;
}

test('Agentes e modelos: o último agente de cada fase é o da tentativa mais recente do journal', () => {
  const atts = REPORT.items.flatMap(i => i.attempts.map(a => Object.assign({ item: i.item }, a)));
  const h = V.renderAgentes(REPS);
  for (const phase of new Set(atts.map(a => a.phase))) {
    const last = atts.filter(a => a.phase === phase).sort((a, b) => a.started < b.started ? 1 : -1)[0];
    const m = h.match(new RegExp('data-last-phase="' + phase + '">.*?<div class="v"[^>]*>([^<]*)</div><div class="d mono">([^<]*)</div>'));
    assert.ok(m, phase);
    assert.equal(m[1], last.agent);
    assert.ok(m[2].startsWith(last.model || 'modelo padrão'), m[2]);
  }
  const rows = new Set(atts.map(a => a.phase + '|' + a.agent + '|' + (a.model || '') + '|' + (a.effort || '')));
  assert.equal(count(h, 'data-agent-row='), rows.size);
  const n = V.agentsData(REPS).rows.reduce((s, r) => s + r.n, 0);
  assert.equal(n, atts.length);
});

test('Agentes e modelos: lendo, vazio, filtro de projeto e chaves desconhecidas', () => {
  assert.ok(V.renderAgentes(null).includes('data-loading'));
  assert.ok(V.renderAgentes([]).includes('Nenhuma tentativa no journal ainda.'));
  assert.ok(V.renderAgentes(REPS, { project: 'outro' }).includes('Nenhuma tentativa no journal ainda.'));
  assert.equal(V.renderAgentes([{ project: 'orq', doc: inject(clone(REPORT)) }]), V.renderAgentes(REPS));
});

test('as regras de resposta seguem o orq: retry em rerun e pr_stage; hold também em judge_test', () => {
  assert.ok(C.canAnswer('rerun', 'retry') && C.canAnswer('pr_stage', 'retry') && !C.canAnswer('judge_test', 'retry'));
  assert.ok(C.canAnswer('judge_test', 'hold') && !C.canAnswer('merge', 'hold') && !C.canAnswer('acao_nova', 'hold'));
  assert.ok(!C.canAnswer('rerun', 'apagar'));
});

test('sem o back (padrão), orq answer fica desabilitado com o selo; com canAnswer, ativo só onde o orq aceita', () => {
  const off = V.renderInbox(PENDING);
  assert.ok(!off.includes('data-act="answer"'));
  assert.ok(off.includes('item 082'));
  const on = V.renderInbox(PENDING, { canAnswer: true });
  for (const e of PENDING.entries) for (const ch of ['retry', 'hold']) {
    const has = on.includes('data-act="answer" data-v="' + V.esc(e.id + '|' + ch) + '"');
    assert.equal(has, C.canAnswer(e.action, ch), e.id + ' ' + ch);
  }
  assert.ok(!on.includes('ainda sem back</span>') || !on.includes('item 082'));
});

test('estados vazios: fila sem entradas e lista do roadmap vazia', () => {
  const s = clone(STATUS); s.entries = [];
  assert.ok(V.renderBoard(s).includes('data-empty="board"'));
  assert.ok(V.renderBoard(STATUS, { project: 'outro' }).includes('A fila não tem entradas de outro.'));
  assert.equal(count(V.renderRoadmap(STATUS), 'Nenhum item.'), 2, 'Next e Later vazios na fila real');
  assert.ok(V.renderBoard(STATUS).includes('nenhum</span>'));
});
