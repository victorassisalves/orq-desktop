// @ts-check
// The command names on screen follow the binary the app found (prototype v9): app_info.bin
// (orq-desktop 1246c24) is 'shipmaster' or 'orq', and ui.js cmd() writes it in the source
// badges, the read and error lines, the `answer` command to confirm and its result card, the
// "Ao vivo" badge and the not-found card. None found, or another name: shipmaster. What the
// binary prints (text, next, refusal, a pending entry's command) is shown as it arrives;
// schemas, `by`, `.orq`, ORQ_* and project names never change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { str } from '../src/js/html.js';
import { cmd, binOf } from '../src/js/ui.js';
import { offeredAnswers } from '../src/js/contract.js';
import { liveSection } from '../src/js/screens/live.js';
import { SCREENS, PT, EN, ctx } from './helpers.js';

const load = (/** @type {string} */ dir) =>
  Object.fromEntries(
    ['orq-status', 'orq-pending', 'orq-report'].map((s) => [
      s,
      JSON.parse(readFileSync(new URL('../fixtures/' + dir + '/' + s + '.json', import.meta.url), 'utf8')),
    ]),
  );
const ORQ = load('orq-v1');
const SHIP = load('shipmaster-v1');
const OLD_CMD = /\borq (?:status|pending|report|watch|answer|queue|run)\b|\borq report:/;
/**
 * The commands a screen writes: the text of each source badge, <code> and mono element. The
 * Portuguese prose about the product ("pelo que o orq status diz") is another decision.
 */
const commands = (/** @type {string} */ h) =>
  [
    ...h.matchAll(/<(?:span|code|p|div|b)\b[^>]*(?:class="[^"]*\b(?:src|mono)\b[^"]*"|data-answer-command)[^>]*>([^<]*)/g),
    ...h.matchAll(/<code\b[^>]*>([^<]*)/g),
  ]
    .map((m) => m[1])
    .join('\n');

test('cmd: the first word, and each one after "+ ", takes the found binary; nothing else moves', () => {
  const ship = { info: { bin: 'shipmaster' } };
  const orq = { info: { bin: 'orq' } };
  assert.equal(cmd(ship, 'orq status --json'), 'shipmaster status --json');
  assert.equal(cmd(ship, 'orq status + orq pending + orq report'), 'shipmaster status + shipmaster pending + shipmaster report');
  assert.equal(cmd(ship, 'orq report: rounds[]'), 'shipmaster report: rounds[]');
  assert.equal(cmd(ship, 'orq'), 'shipmaster');
  for (const s of ['orq-status', 'orq-desktop status', 'cd .orq', 'ORQ_BIN orq', 'the orq status', 'orqx status', 'shipmaster status'])
    assert.equal(cmd(ship, s), s, s);
  for (const s of ['orq status --json', 'orq status + orq pending + orq report', 'orq report: rounds[]']) assert.equal(cmd(orq, s), s, 'orq: ' + s);
  // None found yet (no app_info, or a missing binary), or a name that is not one of the two: the new name.
  for (const c of [null, undefined, {}, { info: null }, { info: { bin: null } }, { info: { bin: 'my-orq' } }, { info: { bin: 7 } }])
    assert.equal(binOf(/** @type {any} */ (c)), 'shipmaster', JSON.stringify(c));
  assert.equal(binOf(orq), 'orq');
});

/** Every screen, plus the item panel with "Ao vivo", plus the Inbox with a confirmation and a result. */
function draws(/** @type {any} */ D, /** @type {string | null} */ bin) {
  const info = { bin };
  const reports = [{ project: 'p1', path: '/p1', doc: D['orq-report'] }];
  const e = D['orq-status'].entries.find((/** @type {any} */ x) => x.list === 'now');
  const pe = D['orq-pending'].entries.find((/** @type {any} */ x) => (offeredAnswers(x) || []).length);
  assert.ok(e && pe, 'a Now entry and an answerable pending entry in the examples');
  const answer = {
    queue: '/q.toml',
    ask: { id: pe.id, choice: offeredAnswers(pe)[0], phase: 'confirm' },
    last: {
      seq: 1,
      queue: '/q.toml',
      id: pe.id,
      choice: offeredAnswers(pe)[0],
      out: { kind: 'timeout', after_ms: 1 },
      reread: 'ok',
      reading: false,
      before: null,
      unusableTried: false,
    },
  };
  /** @type {[string, string][]} */
  const out = [];
  for (const i of [PT, EN]) {
    const base = { i, info, status: D['orq-status'], pending: D['orq-pending'], reports };
    for (const [name, m] of Object.entries(SCREENS)) out.push([i.locale + ' ' + name, str(m.render(ctx(base)))]);
    out.push([i.locale + ' detail', str(SCREENS.board.render(ctx({ ...base, detail: e.project + '/' + e.item })))]);
    out.push([i.locale + ' answer', str(SCREENS.inbox.render(ctx({ ...base, answer })))]);
  }
  return out;
}

test('with the shipmaster binary, no screen writes an "orq <command>"', () => {
  let badges = 0;
  for (const [where, h] of draws(SHIP, 'shipmaster')) {
    const said = commands(h);
    assert.doesNotMatch(said, OLD_CMD, where + ': ' + (said.split('\n').find((l) => OLD_CMD.test(l)) || ''));
    badges += (h.match(/class="badge src"[^>]*>shipmaster /g) || []).length;
  }
  assert.ok(badges >= 16, 'the source badges say shipmaster: ' + badges);
  const answer = draws(SHIP, 'shipmaster').find(([w]) => w === 'pt-BR answer');
  assert.match(answer?.[1] || '', /data-answer-command>shipmaster answer /);
});

test('with the orq binary the commands say orq, and no command says shipmaster (the prose names shipmaster)', () => {
  for (const [where, h] of draws(ORQ, 'orq')) assert.doesNotMatch(commands(h), /shipmaster/, where);
  const board = draws(ORQ, 'orq').find(([w]) => w === 'pt-BR board');
  assert.match(board?.[1] || '', />orq status --json</);
  const answer = draws(ORQ, 'orq').find(([w]) => w === 'pt-BR answer');
  assert.match(answer?.[1] || '', /data-answer-command>orq answer /);
});

test('none found: the new name, in the badges and the not-found card words', () => {
  for (const [where, h] of draws(SHIP, null)) assert.doesNotMatch(commands(h), OLD_CMD, where);
  assert.equal(PT.t('setup.no_orq', { bin: 'shipmaster' }), 'O app não achou o shipmaster.');
  assert.equal(EN.t('setup.no_orq_hint', { bin: 'orq', file: 'config.json' }), 'Put orq on the PATH, or say where it is in the "orq" key of config.json.');
  assert.match(PT.t('setup.no_orq_wsl_hint', { bin: 'shipmaster' }), /^No Windows, o shipmaster roda pelo WSL/);
});

test('"Ao vivo" names the binary it is given, and the new name when none is', () => {
  assert.match(str(liveSection(PT, null, 'orq')), />orq watch --json</);
  assert.match(str(liveSection(PT, null, 'shipmaster')), />shipmaster watch --json</);
  assert.match(str(liveSection(PT, null)), />shipmaster watch --json</);
});
