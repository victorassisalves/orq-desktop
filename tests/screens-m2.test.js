// Marco 2: Roadmap, Vagas/PR/CI, Gargalos e Projetos sobre as fixtures reais.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../src/js/views.js');

const fx = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', n), 'utf8'));
const clone = v => JSON.parse(JSON.stringify(v));
const count = (h, s) => h.split(s).length - 1;
const STATUS = fx('status-real.json'), LOJA = fx('loja-status.json'), PENDING = fx('loja-pending.json'), REPORT = fx('report-real.json');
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

const SCREENS = {
  roadmap: (s) => V.renderRoadmap(s),
  projetos: (s) => V.renderProjetos(s),
  runners: (s, r) => V.renderRunners(s, r),
  gargalos: (s, r, p) => V.renderGargalos(s, p, r),
};

test('as quatro telas ignoram chaves desconhecidas em todos os documentos', () => {
  for (const [name, f] of Object.entries(SCREENS)) {
    for (const s of [STATUS, LOJA]) {
      const a = f(s, REPS, PENDING);
      const b = f(inject(clone(s)), [{ project: 'orq', doc: inject(clone(REPORT)) }], inject(clone(PENDING)));
      assert.equal(b, a, name);
    }
  }
});

test('Roadmap: cada entrada na lista do queue.toml, na ordem do arquivo', () => {
  const h = V.renderRoadmap(STATUS);
  for (const list of ['now', 'next', 'later']) {
    const n = STATUS.entries.filter(e => e.list === list).length;
    assert.ok(h.includes('data-lane="' + list + '"'));
    assert.ok(h.match(new RegExp('data-lane="' + list + '"><div class="row"><b class="grow">\\w+</b><span class="muted small">' + n + ' itens')), list);
  }
  const order = [...h.matchAll(/data-entry="orq\/(\d+)"/g)].map(m => m[1]);
  assert.deepEqual(order, STATUS.entries.filter(e => e.list === 'now').map(e => e.item));
  assert.ok(/<button class="btn sm" disabled[^>]*>Mover entre listas<\/button>/.test(h));
});

test('Projetos: cada item do projeto com item lock, worktree e ficha', () => {
  const h = V.renderProjetos(STATUS);
  const p = STATUS.projects[0];
  for (const i of p.items) assert.equal(count(h, 'data-item="orq/' + i.id + '"'), 1);
  const held = p.items.filter(i => i.item_lock && i.item_lock.held).length;
  assert.equal(count(h, '>segurado, pid'), held);
  assert.ok(h.includes(V.esc(p.items.find(i => i.worktree).worktree)));
  assert.ok(h.includes('completa, ' + p.items[0].card.criteria + ' critérios'));
});

test('Vagas, PR e CI: uma célula por slot e os PRs e rodadas do report', () => {
  const h = V.renderRunners(STATUS, REPS);
  for (const k of ['sessions', 'runners']) for (const s of STATUS.slots[k]) assert.equal(count(h, 'data-slot="' + (k === 'runners' ? 'runner' : 'session') + '-' + s.index + '"'), 1);
  assert.equal(count(h, 'class="slot busy"'), STATUS.slots.sessions.concat(STATUS.slots.runners).filter(s => s.state !== 'free').length);
  const prs = REPORT.shipcraft.items.flatMap(i => i.prs);
  assert.equal(count(h, 'data-pr-row='), Math.min(10, prs.length));
  assert.ok(h.includes('data-pr-row="' + prs[prs.length - 1].pr + '"'));
  const fixes = REPORT.items.filter(i => i.rounds.length);
  assert.equal(count(h, 'data-fix='), Math.min(12, fixes.length));
  const merges = REPORT.outside_waits.items.flatMap(o => o.waits).filter(w => w.kind === 'merge');
  assert.ok(h.includes('mediana ' + V.fmtMs(V.median(merges.map(w => w.ms))) + ' em ' + merges.length + ' merges'));
});

test('Gargalos: o maior grupo de espera e os números do report', () => {
  const h = V.renderGargalos(LOJA, PENDING, REPS);
  // Na fila loja: 2 esperando você (refused, ok_end) e 1 esperando área: grupos de 1, empate pela ordem.
  assert.equal(count(h, 'data-group='), 3);
  assert.ok(h.includes('data-tile="pending"><div class="v">2<'));
  assert.ok(h.includes('data-tile="merged"><div class="v">' + REPORT.outside_waits.median_items + '<'));
  assert.ok(h.includes('data-tile="outside"><div class="v">' + V.fmtMs(REPORT.outside_waits.median_ms) + '<'));
  const prs = REPORT.shipcraft.items.flatMap(i => i.prs);
  const first = Math.round(100 * prs.filter(p => p.first_round_approved === true).length / prs.length);
  assert.ok(h.includes('data-tile="first-round"><div class="v">' + first + '%<'));
  const hs = V.renderGargalos(STATUS, PENDING, REPS);
  assert.ok(hs.includes('data-top=""'), 'na fila real ninguém espera');
});

test('sem report ainda (ou sem as chaves condicionais), as telas abrem', () => {
  const r = clone(REPORT); delete r.outside_waits; delete r.shipcraft;
  for (const reps of [[], [{ project: 'orq', doc: r }]]) {
    assert.ok(V.renderRunners(STATUS, reps).includes('Nenhum PR mesclado ainda.'));
    assert.ok(V.renderGargalos(STATUS, null, reps).includes('Sem esperas medidas ainda.'));
  }
});

test('median', () => {
  assert.equal(V.median([3, 1, 2]), 2);
  assert.equal(V.median([4, 1, 2, 3]), 2.5);
  assert.equal(V.median([null, 'x']), null);
});

test('enquanto o orq report não chegou, Vagas e Gargalos mostram "lendo", nunca zero', () => {
  const r = V.renderRunners(STATUS, null);
  assert.ok(r.includes('data-loading'));
  assert.ok(!r.includes('Nenhum PR mesclado ainda.'));
  assert.ok(!r.includes('Nenhuma rodada ainda.'));
  assert.ok(!r.includes('em 0 merges'));
  const g = V.renderGargalos(STATUS, PENDING, null);
  for (const k of ['merged', 'outside', 'red-merge', 'first-round', 'no-fix']) assert.ok(g.includes('data-tile="' + k + '" data-loading'), k);
  assert.ok(!g.includes('Sem esperas medidas ainda.'));
  assert.ok(!/data-tile="merged"[^>]*><div class="v">0</.test(g));
  // O que vem do status e do pending continua aparecendo.
  assert.ok(g.includes('data-tile="pending"><div class="v">2<'));
  assert.ok(r.includes('data-slot="session-1"'));
});
