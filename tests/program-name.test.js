// @ts-check
// Victor, 2026-12-14: "transfere tudo pra shipmaster". Every visible text that names the
// program says shipmaster, in both languages: the prose that cites a command ("o shipmaster
// status diz…"), the outcome titles and the notice. What stays is contract or data: the schemas
// orq-* v1, "by":"orq", .orq and .git/orq, ORQ_SESSION, and the project named "orq" (the search
// example "orq 070"). Commands drawn on screen still follow the binary found (bin-names.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGS } from '../src/js/catalog.js';
import { str } from '../src/js/html.js';
import { SCREENS, PT, EN, STATUS, PENDING, ctx } from './helpers.js';

/** Every string value of a catalog, plural forms included, with its key. */
const values = (/** @type {Record<string, any>} */ c) =>
  Object.entries(c).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : Object.entries(v).map(([f, s]) => [k + '.' + f, String(s)])));

test('no catalog text names the program orq; the project "orq" in the search example stays', () => {
  for (const [lang, c] of Object.entries(CATALOGS)) {
    for (const [k, v] of values(c)) {
      const rest = k === 'filter.empty_q' ? v.replace('orq 070', '') : v;
      assert.doesNotMatch(rest, /\borq\b/, lang + ' ' + k + ': ' + v);
    }
    assert.match(c['filter.empty_q'], /orq 070/, lang);
    assert.match(c['answer_reason.in_session'], /SHIPMASTER_SESSION (ou|or) ORQ_SESSION/, lang);
  }
});

test('the accepted offers: the prose says shipmaster, and so does the not-found title', () => {
  assert.equal(PT.t('outcome.not_found'), 'shipmaster não encontrado');
  assert.equal(EN.t('outcome.not_found'), 'shipmaster not found');
  assert.equal(PT.t('board.lead'), 'Cada item da fila, pelo que o shipmaster status diz dele agora.');
  assert.equal(EN.t('board.lead'), 'Each queue item, by what shipmaster status says of it now.');
  assert.equal(PT.t('notice.title'), 'shipmaster: precisa de você');
  assert.equal(PT.t('refusal.by', { by: 'shipcraft' }), 'Recusa do shipcraft, repassada pelo shipmaster.');
});

test('drawn with the orq binary, the prose still says shipmaster; only commands say orq', () => {
  const info = { bin: 'orq' };
  for (const i of [PT, EN]) {
    const h = str(SCREENS.board.render(ctx({ i, info, status: STATUS, pending: PENDING })));
    assert.match(h, i === PT ? /pelo que o shipmaster status diz/ : /by what shipmaster status says/);
    assert.match(h, />orq status --json</);
  }
});

test('the notice page payload names shipmaster', () => {
  const doc = JSON.parse(readFileSync(new URL('../fixtures/notice-config.json', import.meta.url), 'utf8'));
  assert.match(JSON.stringify(doc), /"shipmaster: precisa de você"/);
  assert.doesNotMatch(JSON.stringify(doc), /\borq\b/);
});
