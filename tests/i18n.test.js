// ADR-008: interface text comes from the catalogs. Both catalogs have the same keys and the same
// placeholders, every key the code asks for exists, labels cover orq's known codes, numbers and
// dates go through Intl, and no screen template carries text of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CATALOGS } from '../src/js/catalog.js';
import { pickLocale, makeI18n, missing, LOCALES } from '../src/js/i18n.js';
import { ESLint } from 'eslint';
import { CODES, COLUMNS, LISTS } from '../src/js/contract.js';
import { str } from '../src/js/html.js';
import { outcomeCard, screenError } from '../src/js/screens/errors.js';
import { ROOT, SCREENS, STATUS, STATUS_LOJA, PENDING, PENDING_EMPTY, PT, EN, ctx } from './helpers.js';

/** The placeholders of an entry; a plural entry's forms all count. */
const holes = (/** @type {import('../src/js/i18n.js').Entry} */ e) =>
  [...new Set((typeof e === 'string' ? [e] : Object.values(e)).flatMap((s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();

test('both catalogs have the same keys and the same placeholders', () => {
  const pt = CATALOGS['pt-BR'],
    en = CATALOGS.en;
  assert.deepEqual(Object.keys(pt).sort(), Object.keys(en).sort());
  for (const k of Object.keys(pt)) assert.deepEqual(holes(pt[k]), holes(en[k]), k);
  assert.deepEqual(Object.keys(CATALOGS).sort(), [...LOCALES].sort());
});

function sources() {
  const out = [];
  const walk = (/** @type {string} */ d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.js') && f.name !== 'catalog.js') out.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(ROOT, 'src/js'));
  return out.join('\n');
}

test('every literal key the code asks for exists', () => {
  const src = sources();
  const keys = new Set();
  // i.t('a.b'), t('a.b'), seal(i, 'a.b', 'c.d'), off(i, 'a', 'b', 'c'), heading(i, 'a.b', ...), limitBadge(i, 'a.b', ...), slotCard('a.b', 'c.d', ...)
  for (const m of src.matchAll(/'([a-z_]+\.[a-z_][a-z_0-9.]*)'/g)) keys.add(m[1]);
  const missing = [...keys].filter((k) => !(k in CATALOGS['pt-BR']) && !/\.(js|json|toml)$/.test(k));
  assert.deepEqual(missing, []);
});

test('labels cover every code of the contract (CODES), in both catalogs, and nothing it lacks', () => {
  for (const [locale, cat] of Object.entries(CATALOGS)) {
    for (const [group, list] of Object.entries(CODES)) for (const c of list) assert.ok(group + '.' + c in cat, locale + ' ' + group + '.' + c);
    // No label for a code orq never writes (slot.running was one). `outcome.*` also holds the
    // outcome cards' sentences, so it is left out of this check.
    for (const k of Object.keys(cat)) {
      const [group, code] = k.split('.');
      if (group in CODES && group !== 'outcome' && !(/** @type {readonly string[]} */ (CODES[/** @type {keyof typeof CODES} */ (group)]).includes(code)))
        assert.fail(locale + ' labels ' + k + ', which is not in CODES');
    }
  }
  const pt = CATALOGS['pt-BR'];
  for (const c of [...COLUMNS.map((c) => c.id), 'other']) assert.ok('col.' + c in pt, c);
  for (const l of [...LISTS, 'other']) assert.ok('lane.' + l in pt, l);
  for (const l of LISTS) assert.ok('lane.' + l + '.hint' in pt, l);
  for (const n of Object.keys(SCREENS)) assert.ok('nav.' + n in pt, n);
  // A code no catalog knows shows as itself.
  assert.equal(PT.label('reason', 'brand_new'), 'brand_new');
  assert.equal(PT.label('reason', null), '—');
});

test('label() falls back to the other catalog when this one lacks the code', () => {
  const saved = CATALOGS.en['slot.orphan'];
  const warn = console.warn;
  console.warn = () => {};
  try {
    delete CATALOGS.en['slot.orphan'];
    const seen = /** @type {string[]} */ ([]);
    const en = makeI18n('en', { onMissing: (t) => seen.push(t) });
    assert.equal(en.label('slot', 'orphan'), CATALOGS['pt-BR']['slot.orphan']);
    assert.deepEqual(seen, ['i18n: en has no key slot.orphan'], 'the missing key reaches the hook (the app logs it)');
  } finally {
    CATALOGS.en['slot.orphan'] = saved;
    missing.delete('en:slot.orphan');
    console.warn = warn;
  }
});

test('the locale comes from the saved choice, then the system, then Portuguese', () => {
  assert.equal(pickLocale('en', ['pt-BR']), 'en');
  assert.equal(pickLocale(null, ['en-GB']), 'en');
  assert.equal(pickLocale(null, ['pt-PT']), 'pt-BR');
  assert.equal(pickLocale('xx', ['de']), 'pt-BR');
});

test('numbers, money, percentages, durations and dates go through Intl in the chosen language', () => {
  assert.equal(PT.num(1234.5), '1.234,5');
  assert.equal(EN.num(1234.5), '1,234.5');
  assert.equal(PT.usd(12.5).replace(/\s/g, ' '), 'US$ 12,50');
  assert.equal(EN.usd(12.5), '$12.50');
  assert.equal(EN.pct(0.42), '42%');
  assert.equal(EN.dur(3_900_000), '1h 05m');
  assert.equal(EN.dur(500_000), '8m 20s');
  assert.equal(EN.usd(null), EN.t('common.cost_unknown'));
  assert.equal(
    EN.day('2026-12-11T10:00:00Z'),
    new Intl.DateTimeFormat('en', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date('2026-12-11T10:00:00Z')),
  );
  assert.equal(EN.time('not a date'), '');
});

test('the same screen reads differently in each language', () => {
  for (const [name, m] of Object.entries(SCREENS)) assert.notEqual(str(m.render(ctx({ i: PT }))), str(m.render(ctx({ i: EN }))), name);
});

test('plural forms come from Intl.PluralRules and numbers in placeholders are formatted', () => {
  assert.equal(PT.t('roadmap.n_items', { n: 1 }), '1 item');
  assert.equal(PT.t('roadmap.n_items', { n: 2 }), '2 itens');
  assert.equal(EN.t('roadmap.n_items', { n: 1 }), '1 item');
  assert.equal(EN.t('roadmap.n_items', { n: 1234 }), '1,234 items');
  assert.equal(PT.t('roadmap.n_items', { n: 1234 }), '1.234 itens');
  // Identifiers stay as they are.
  assert.equal(PT.t('proj.pid', { pid: 12345 }), ', pid 12345');
  assert.equal(PT.t('inbox.pr', { pr: 1234 }), 'PR #1234');
});

test('a key missing from a catalog falls back to the other one and is recorded', async () => {
  const { missing } = await import('../src/js/i18n.js');
  const CAT = CATALOGS.en;
  const saved = CAT['board.title'];
  const warn = console.warn;
  console.warn = () => {};
  try {
    delete CAT['board.title'];
    const en = (await import('../src/js/i18n.js')).makeI18n('en');
    assert.equal(en.t('board.title'), CATALOGS['pt-BR']['board.title']);
    assert.ok(missing.has('en:board.title'));
  } finally {
    CAT['board.title'] = saved;
    missing.delete('en:board.title');
    console.warn = warn;
  }
});

test('no screen asks for a key the catalogs lack (every screen, both languages, every fixture)', () => {
  missing.clear();
  for (const i of [PT, EN])
    for (const status of [STATUS, STATUS_LOJA])
      for (const pending of [PENDING, PENDING_EMPTY])
        for (const reports of [null, undefined])
          for (const m of Object.values(SCREENS)) str(m.render(ctx({ i, status, pending, ...(reports === null ? { reports } : {}) })));
  for (const kind of ['refused', 'failed', 'timeout', 'too_large', 'bad_json', 'busy', 'usage'])
    str(outcomeCard(PT, 'x', { kind, exit: 1, refusal: { what: 'a', why: 'b', next: 'c' } }));
  str(screenError(PT, new Error('x')));
  assert.deepEqual([...missing], []);
});

test('a time from another day shows its date; today shows only the time', () => {
  const noon = Date.parse('2026-12-12T12:00:00');
  const i = makeI18n('pt-BR', { now: () => noon });
  assert.equal(i.time('2026-12-12T09:05:00'), '09:05');
  assert.match(i.time('2026-12-10T09:05:00'), /^10\/12,? 09:05$/);
  assert.match(i.time('2025-12-10T09:05:00'), /^10\/12\/2025,? 09:05$/, 'another year shows the year');
  assert.match(i.timeSec('2025-12-10T09:05:00'), /2025/);
});

test('the lint refuses fixed text in its known forms', async () => {
  const eslint = new ESLint({ cwd: ROOT });
  const bad = {
    'text node': "import { html } from '../html.js'; export const x = () => html`<p>Sem dados</p>`;",
    'single word': "import { html } from '../html.js'; export const x = () => html`<b>Total</b>`;",
    'static title': 'import { html } from \'../html.js\'; export const x = () => html`<p title="Olá">${1}</p>`;',
    'partly interpolated attribute': 'import { html } from \'../html.js\'; export const x = (n) => html`<p title="${n} itens"></p>`;',
    'template without tag': 'export const x = (n) => `${n} itens parados`;',
    'capitalized literal': "export const x = 'Nenhum';",
    'accented literal': "export const x = 'ação';",
    'two words': "export const x = 'no data';",
    'one word put in a template': "import { html } from '../html.js'; export const x = () => html`<p>${'total'}</p>`;",
    'one word given to toast': "export const x = (toast) => toast('copied');",
    'one word set as textContent': "export const x = (el) => (el.textContent = 'reading');",
    'one word set as title': "export const x = (el) => (el.title = 'reload');",
  };
  for (const [name, code] of Object.entries(bad)) {
    const [r] = await eslint.lintText(code, { filePath: path.join(ROOT, 'src/js/screens/probe.js') });
    assert.ok(
      r.messages.some((m) => m.ruleId === 'orq/no-prose'),
      name + ': ' + JSON.stringify(r.messages),
    );
  }
  const fine =
    "import { html } from '../html.js'; export const x = (i, c) => html`<p class=\"small\" data-k=\"${c}\">${i.t('board.title')}</p>`; export const y = 'read_status'; export const z = (log) => log('warn', 'the app refuses the document: ' + 1);";
  const [r] = await eslint.lintText(fine, { filePath: path.join(ROOT, 'src/js/screens/probe.js') });
  assert.deepEqual(
    r.messages.filter((m) => m.ruleId === 'orq/no-prose'),
    [],
  );
});

test('the lint that refuses fixed text passes over the front (it reads every template, taken or not)', async () => {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintFiles(['src/js']);
  const msgs = results.flatMap((r) => r.messages.map((m) => path.relative(ROOT, r.filePath) + ':' + m.line + ' ' + (m.ruleId || '') + ' ' + m.message));
  assert.deepEqual(msgs, []);
});
