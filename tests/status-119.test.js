// @ts-check
// orq item 119 (contract frozen, not on orq's main yet): orq-status v1 gains `projects[].key`
// (the queue file's key, else the project's name in capitals) and `projects[].items[].display_id`
// ("<key>-<id>", for example "SM-099"), a label only: the identity stays project + id. The card,
// the roadmap row and the panel's title show "<display_id> - <title>"; without display_id they
// stay as before. fixtures/status-119-keys.json is status-098-keys.json with the two keys, written
// by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { str } from '../src/js/html.js';
import { docProblem } from '../src/js/contract.js';
import { makeI18n } from '../src/js/i18n.js';
import { displayIdOf, idTitle } from '../src/js/ui.js';
import { SCREENS, ctx, clone, fx } from './helpers.js';

const KEYS = fx('status-119-keys.json');
const OLD = fx('status-098-keys.json');
const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const PT = makeI18n('pt-BR', { now: () => NOW });
const EN = makeI18n('en', { now: () => NOW });
const item = (/** @type {any} */ s, /** @type {string} */ id) => s.projects[0].items.find((/** @type {any} */ x) => x.id === id);
const card = (/** @type {string} */ h, /** @type {string} */ id) => h.slice(h.indexOf('data-entry="orq/' + id + '"')).split('data-entry=')[1];
const flat = (/** @type {string} */ h) => h.replace(/>\s+</g, '><').replace(/\s+/g, ' ');
const draw = (/** @type {string} */ screen, /** @type {any} */ s, i = PT, detail = /** @type {string | null} */ (null)) =>
  flat(str(/** @type {any} */ (SCREENS)[screen].render(ctx({ status: s, i, detail }))));
const T70 = 'orq queue --notify runs a program when an entry needs a person';

test('both keys are in the contract: present, absent, null, and empty', () => {
  assert.equal(docProblem('status', KEYS), null, 'with the keys');
  assert.equal(docProblem('status', OLD), null, 'without them');
  for (const v of [null, '']) {
    const s = clone(KEYS);
    s.projects[0].key = v;
    item(s, '070').display_id = v;
    assert.equal(docProblem('status', s), null, String(v));
  }
});

test('displayIdOf and idTitle: "SM-070 - title", the id alone without a title, nothing without a display id', () => {
  assert.equal(displayIdOf(item(KEYS, '070')), 'SM-070');
  assert.equal(idTitle(item(KEYS, '070')), 'SM-070 - ' + T70);
  assert.equal(idTitle(item(KEYS, '071')), 'SM-071', 'empty title');
  assert.equal(idTitle(item(OLD, '070')), '', 'no key');
  assert.equal(idTitle({ display_id: null, title: 't' }), '');
  assert.equal(idTitle({ display_id: ' ​SM-1\u0007 ', title: null }), 'SM-1', 'hidden characters dropped, trimmed');
});

test('board card: "SM-070 - title" on one line, whole in its tip; the id alone without a title; as before without display_id', () => {
  for (const i of [PT, EN]) {
    const c = card(draw('board', KEYS, i), '070');
    assert.ok(
      c.includes(
        '<div class="t idt" title="SM-070 - ' + T70 + '"><span class="mono" data-display-id>SM-070</span> - <span data-title>' + T70 + '</span></div>',
      ),
      c.slice(0, 500),
    );
    assert.ok(!c.includes('>orq 070<'), 'the orq id is not drawn on the card');
    assert.ok(!c.includes('class="ttl"'), 'no second title line');

    const empty = card(draw('board', KEYS, i), '071');
    assert.ok(empty.includes('<div class="t idt" title="SM-071"><span class="mono" data-display-id>SM-071</span></div>'), empty.slice(0, 400));

    const old = card(draw('board', OLD, i), '070');
    assert.ok(
      old.includes('<div class="t"><span class="mono">orq 070</span></div><div class="ttl" title="' + T70 + '" data-title>' + T70 + '</div>'),
      old.slice(0, 400),
    );
    assert.ok(!old.includes('data-display-id'));
  }
});

test('the identity stays project + id: data-entry, the panel key and the card key do not change', () => {
  const h = draw('board', KEYS);
  assert.ok(h.includes('data-entry="orq/070"'));
  assert.ok(h.includes('data-v="orq/070"'));
  assert.ok(!h.includes('data-entry="SM-070"') && !h.includes('data-v="SM-070"'));
});

test('roadmap row: the display id in place of "orq 070", and "orq 070" without it', () => {
  for (const i of [PT, EN]) {
    const c = card(draw('roadmap', KEYS, i), '070');
    assert.ok(c.includes('<span class="mono small nowrap" data-display-id>SM-070</span>'), c.slice(0, 500));
    assert.ok(c.includes('data-title>' + T70 + '<'));
    const old = card(draw('roadmap', OLD, i), '070');
    assert.ok(old.includes('<span class="mono small nowrap">orq 070</span>'), old.slice(0, 500));
  }
});

test('panel: the title line is "SM-070 - title", and a row gives the display id with the orq id; as before without it', () => {
  for (const i of [PT, EN]) {
    const h = draw('board', KEYS, i, 'orq/070');
    assert.ok(h.includes('<h2 id="drawer-title" class="grow"><span class="mono" data-display-id>SM-070</span> - <span data-title>' + T70 + '</span></h2>'), h);
    assert.ok(
      h.includes(
        'data-field="display_id"><dt>' +
          i.t('detail.display_id') +
          '</dt><dd><span class="mono">SM-070</span><span class="muted small">' +
          i.t('detail.orq_id', { id: 'orq 070' }) +
          '</span></dd>',
      ),
    );
    const notitle = draw('board', KEYS, i, 'orq/071');
    assert.ok(notitle.includes('<h2 id="drawer-title" class="grow"><span class="mono" data-display-id>SM-071</span></h2>'));
    const old = draw('board', OLD, i, 'orq/070');
    assert.ok(old.includes('<h2 id="drawer-title" class="grow mono">orq 070</h2>'));
    assert.ok(!old.includes('data-field="display_id"'));
  }
  assert.equal(PT.t('detail.orq_id', { id: 'orq 070' }), '(orq 070 no shipmaster)');
  assert.equal(EN.t('detail.orq_id', { id: 'orq 070' }), '(orq 070 in shipmaster)');
});

test('a display id with markup is escaped and its hidden characters are not drawn', () => {
  const s = clone(KEYS);
  item(s, '070').display_id = 'S<b>‮M-070';
  const h = draw('board', s, PT, 'orq/070');
  assert.ok(h.includes('S&lt;b&gt;M-070'));
  assert.ok(!h.includes('<b>') && !h.includes('‮'));
});

test('every screen draws with the keys, in both languages', () => {
  for (const i of [PT, EN]) for (const name of Object.keys(SCREENS)) draw(name, KEYS, i);
});
