// Filtro de projeto com dois projetos: a fila real (orq) e a descartável (loja) juntas.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../src/js/views.js');

const fx = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', n), 'utf8'));
const count = (h, s) => h.split(s).length - 1;
const A = fx('status-real.json'), B = fx('loja-status.json');
const STATUS = Object.assign({}, A, { projects: A.projects.concat(B.projects), entries: A.entries.concat(B.entries) });
const PENDING = fx('loja-pending.json'); // só entradas da loja
const REPS = [{ project: 'orq', doc: fx('report-real.json') }];

test('cada tela mostra só o projeto escolhido', () => {
  for (const [p, src] of [['orq', A], ['loja', B]]) {
    const ids = src.entries.map(e => e.project + '/' + e.item);
    for (const h of [V.renderBoard(STATUS, { project: p }), V.renderRoadmap(STATUS, { project: p })]) {
      assert.equal(count(h, 'data-entry='), ids.length, p);
      for (const id of ids) assert.ok(h.includes('data-entry="' + id + '"'));
    }
    const pr = V.renderProjetos(STATUS, { project: p });
    assert.equal(count(pr, 'data-project='), 1);
    assert.ok(pr.includes('data-project="' + p + '"'));
  }
  assert.equal(count(V.renderBoard(STATUS), 'data-entry='), STATUS.entries.length);
});

test('os números de espera seguem o filtro, não o total do orq', () => {
  const orq = V.renderInbox(PENDING, { project: 'orq' });
  assert.ok(orq.includes('data-count="0"'));
  assert.ok(orq.includes('0 segurada(s)'));
  assert.ok(V.renderInbox(PENDING, { project: 'loja' }).includes('data-count="2"'));
  assert.ok(V.renderGargalos(STATUS, PENDING, REPS, { project: 'orq' }).includes('data-tile="pending"><div class="v">0<'));
  assert.ok(V.renderGargalos(STATUS, PENDING, REPS, { project: 'loja' }).includes('data-tile="pending"><div class="v">2<'));
  assert.ok(V.renderGargalos(STATUS, PENDING, REPS).includes('data-tile="pending"><div class="v">2<'));
});

test('o report de um projeto não aparece no outro', () => {
  assert.ok(V.renderAgentes(REPS, { project: 'loja' }).includes('Nenhuma tentativa no journal ainda.'));
  assert.equal(count(V.renderRunners(STATUS, REPS, { project: 'loja' }), 'data-pr-row='), 0);
  assert.ok(count(V.renderRunners(STATUS, REPS, { project: 'orq' }), 'data-pr-row=') > 0);
  assert.ok(V.renderGargalos(STATUS, PENDING, REPS, { project: 'loja' }).includes('Sem esperas medidas ainda.'));
});
