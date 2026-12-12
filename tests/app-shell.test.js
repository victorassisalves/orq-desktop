// Executa o app.js de verdade (com contract.js e views.js) num DOM mínimo de mentira, com um
// invoke que devolve as fixtures. Confere as oito telas antes e depois do report, e com o status recusado.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const fx = n => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', n), 'utf8'));
const tick = () => new Promise(r => setImmediate(r));
async function settle() { for (let i = 0; i < 20; i++) await tick(); }

function boot(responder) {
  const els = {};
  const el = id => (els[id] = els[id] || { id, innerHTML: '', textContent: '', scrollTop: 0, disabled: false, value: '', querySelectorAll: () => [], appendChild() {} });
  const handlers = {};
  const calls = [];
  const document = {
    hidden: false,
    documentElement: { dataset: {} },
    // Um elemento de dentro da barra do topo só existe depois que o HTML dele foi escrito.
    getElementById(id) {
      if (['qf', 'readstate', 'reloadbtn'].includes(id) && !el('top').innerHTML.includes('id="' + id + '"')) return null;
      return el(id);
    },
    createElement: () => ({ remove() {} }),
    addEventListener: (t, f) => { handlers[t] = f; },
  };
  const win = {
    document, console, setTimeout, clearTimeout, setInterval: () => 0, Promise, Date, JSON, Object, Array, Math, Set, String, Number, Buffer,
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    navigator: {},
    confirm: () => false,
    __TAURI__: { core: { invoke: (cmd, args) => { calls.push([cmd, args]); return responder(cmd, args || {}); } } },
  };
  win.window = win;
  const ctx = vm.createContext(win);
  for (const f of ['contract.js', 'views.js', 'app.js']) vm.runInContext(fs.readFileSync(path.join(root, 'src/js', f), 'utf8'), ctx, { filename: f });
  const click = (act, v) => handlers.click({ target: { closest: () => ({ dataset: { act, v }, disabled: false }) } });
  return { el, click, calls, view: () => el('view').innerHTML };
}

const INFO = { queue: '~/queues/queue.toml', orq: '/x/orq', orq_error: null, config_file: '/x/config.json', config_error: null, front: 'abcdef0123456789' };
const ok = doc => Promise.resolve({ kind: 'ok', ms: 1, doc });
const VIEWS = ['board', 'roadmap', 'runners', 'inbox', 'gargalos', 'uso', 'projetos', 'agentes'];

test('o app abre nas oito telas: "lendo" antes do report, dados depois, nenhum erro falso', async () => {
  let release;
  const reportGate = new Promise(r => { release = r; });
  const app = boot((cmd, a) => {
    if (cmd === 'app_info') return Promise.resolve(INFO);
    if (a.sub === 'status') return ok(fx('status-real.json'));
    if (a.sub === 'pending') return ok(fx('loja-pending.json'));
    return reportGate.then(() => ({ kind: 'ok', ms: 1, doc: fx('report-real.json') }));
  });
  await settle();
  assert.ok(app.view().includes('data-col="running"'), 'o Quadro abre');
  assert.ok(!app.view().includes('data-kind='), 'nenhum bloco de erro com o status ok');
  assert.ok(app.el('nav').innerHTML.includes('front abcdef0'));
  assert.ok(app.el('nav').innerHTML.includes('<span class="count">2</span>'));
  for (const v of VIEWS) {
    app.click('go', v);
    await settle();
    const h = app.view();
    assert.ok(!h.includes('data-kind='), v + ': erro falso');
    if (['runners', 'gargalos', 'agentes'].includes(v)) assert.ok(h.includes('data-loading'), v + ': sem "lendo"');
    if (v === 'uso') assert.ok(h.includes('Lendo o orq report'), 'uso: sem "lendo"');
  }
  assert.equal(app.calls.filter(c => c[1] && c[1].sub === 'report').length, 1, 'um report por projeto, sem sobreposição');
  release();
  await settle();
  const after = { uso: 'Custo conhecido', agentes: 'data-last-phase', runners: 'data-pr-row', gargalos: 'data-tile="merged"><div class="v">' };
  for (const [v, marker] of Object.entries(after)) {
    app.click('go', v);
    await settle();
    assert.ok(app.view().includes(marker), v + ' sem ' + marker);
    assert.ok(!app.view().includes('data-loading'), v + ' ainda em "lendo"');
  }
});

test('status recusado: a recusa aparece em todas as telas, inclusive Uso e Agentes, sem "lendo" eterno', async () => {
  const refusal = { kind: 'refused', refusal: { what: 'queue file /q cannot be read', why: '/q does not exist', next: 'give orq the path of a queue file it can read' }, stderr: '' };
  const app = boot((cmd, a) => cmd === 'app_info' ? Promise.resolve(INFO) : a.sub === 'status' ? Promise.resolve(refusal) : ok(fx('pending-real-empty.json')));
  await settle();
  for (const v of VIEWS.filter(v => v !== 'inbox')) {
    app.click('go', v);
    await settle();
    assert.ok(app.view().includes('data-kind="refused"'), v);
    assert.ok(app.view().includes('data-why>/q does not exist<'), v);
  }
});

test('a atualização não apaga o que se digita no campo da fila', async () => {
  const app = boot((cmd, a) => cmd === 'app_info' ? Promise.resolve(INFO) : ok(a.sub === 'status' ? fx('status-real.json') : fx('pending-real-empty.json')));
  await settle();
  const qf = app.el('qf');
  const before = app.el('top').innerHTML;
  qf.value = '~/queues/outra.toml';
  app.click('reload');
  await settle();
  assert.equal(app.el('qf'), qf);
  assert.equal(qf.value, '~/queues/outra.toml');
  assert.equal(app.el('top').innerHTML, before, 'a barra não foi reescrita');
  assert.match(app.el('readstate').textContent, /^lido às /);
});
