// ADR-008: interface text comes from the catalogs. Both catalogs have the same keys and the same
// placeholders, every key the code asks for exists, labels cover orq's known codes, numbers and
// dates go through Intl, and no screen template carries text of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CATALOGS } from '../src/js/catalog.js';
import { pickLocale, LOCALES } from '../src/js/i18n.js';
import { ESLint } from 'eslint';
import { ACTIONS, COLUMNS, LISTS } from '../src/js/contract.js';
import { setStaticsSink, str } from '../src/js/html.js';
import { outcomeCard, screenError } from '../src/js/screens/errors.js';
import { ROOT, SCREENS, STATUS, STATUS_LOJA, PENDING, PENDING_EMPTY, PT, EN, ctx } from './helpers.js';

const holes = (/** @type {string} */ s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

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

test('labels cover every code the app knows: states, reasons, actions, lists, columns, outcomes', () => {
  const pt = CATALOGS['pt-BR'];
  const codes = {
    state: ['running', 'can_start', 'waits', 'waits_for_person', 'done'],
    reason: [
      'not_in_now',
      'area_held',
      'project_limit',
      'overall_limit',
      'overall_unknown',
      'project_unread',
      'stale_base',
      'no_facts',
      'unknown_project',
      'started_already',
      'card',
      'refused',
      'failed',
      'wrong_test',
      'ok_end',
      'two_interrupts',
      'no_rows',
      'branch_exists',
      'old_layout',
      'merge_wait',
    ],
    action: ACTIONS,
    list: LISTS,
    col: [...COLUMNS.map((c) => c.id), 'other'],
    lane: [...LISTS, 'other'],
    outcome: ['ok', 'refused', 'usage', 'failed', 'timeout', 'not_found', 'spawn_failed', 'bad_json', 'busy', 'invalid_request', 'too_large'],
    nav: Object.keys(SCREENS),
  };
  for (const [group, list] of Object.entries(codes)) for (const c of list) assert.ok(group + '.' + c in pt, group + '.' + c);
  for (const l of LISTS) assert.ok('lane.' + l + '.hint' in pt, l);
  // A code the catalog does not know shows as itself.
  assert.equal(PT.label('reason', 'brand_new'), 'brand_new');
  assert.equal(PT.label('reason', null), '—');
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

test('no template carries interface text of its own (text nodes and static title/aria-label)', () => {
  /** @type {Set<string>} */
  const seen = new Set();
  setStaticsSink((s) => seen.add(s.join('\uE000')));
  try {
    for (const i of [PT, EN])
      for (const status of [STATUS, STATUS_LOJA])
        for (const pending of [PENDING, PENDING_EMPTY])
          for (const reports of [null, undefined])
            for (const m of Object.values(SCREENS)) str(m.render(ctx({ i, status, pending, ...(reports === null ? { reports } : {}) })));
    for (const kind of ['refused', 'failed', 'timeout', 'too_large', 'bad_json'])
      str(outcomeCard(PT, 'x', { kind, exit: 1, refusal: { what: 'a', why: 'b', next: 'c' } }));
    str(screenError(PT, new Error('x')));
  } finally {
    setStaticsSink(null);
  }
  assert.ok(seen.size > 50);
  const bad = [];
  for (const t of seen) {
    const text = t.replace(/<[^>]*>/g, ' ').replace(/\uE000/g, ' ');
    if (/\p{L}/u.test(text)) bad.push('text: ' + JSON.stringify(text.trim().slice(0, 80)));
    for (const m of t.matchAll(/(?:title|aria-label|placeholder|alt)="([^"\uE000]*)"/g)) if (/\p{L}/u.test(m[1])) bad.push('attribute: ' + m[0]);
  }
  assert.deepEqual(bad, []);
});

test('the lint that refuses fixed text passes over the front (it reads every template, taken or not)', async () => {
  const eslint = new ESLint({ cwd: ROOT });
  const results = await eslint.lintFiles(['src/js']);
  const msgs = results.flatMap((r) => r.messages.map((m) => path.relative(ROOT, r.filePath) + ':' + m.line + ' ' + (m.ruleId || '') + ' ' + m.message));
  assert.deepEqual(msgs, []);
});
