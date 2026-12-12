// patch.js in a real DOM (happy-dom): what it writes, what it leaves alone, and what the person
// had (focus, an open or closed section, scroll) after the markup under it is replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'http://localhost/' });
const g = /** @type {any} */ (globalThis);
g.CSS = win.CSS;
const { patch, forget } = await import('../src/js/patch.js');

function host() {
  const el = /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.createElement('main')));
  win.document.body.replaceChildren(/** @type {any} */ (el));
  return el;
}
const region = (/** @type {string} */ k, /** @type {string} */ body) => `<div data-region="${k}">${body}</div>`;

test('the same markup writes nothing; forget() makes the next patch write it whole', () => {
  const el = host();
  assert.equal(patch(el, '<p>a</p>'), true);
  const p = el.firstElementChild;
  assert.equal(patch(el, '<p>a</p>'), false);
  assert.equal(el.firstElementChild, p);
  forget(el);
  assert.equal(patch(el, '<p>a</p>'), true);
  assert.notEqual(el.firstElementChild, p);
});

test('with the same regions only the changed one is replaced; other regions keep their nodes', () => {
  const el = host();
  patch(el, region('a', '<p>1</p>') + region('b', '<p>2</p>'));
  const [a, b] = [...el.children];
  patch(el, region('a', '<p>1</p>') + region('b', '<p>3</p>'));
  assert.equal(el.children[0], a);
  assert.notEqual(el.children[1], b);
  assert.equal(el.children[1].textContent, '3');
  patch(el, region('a', '<p>1</p>'));
  assert.equal(el.children.length, 1, 'other keys: written whole');
});

test('focus inside a replaced region comes back to the element with the same data-key', () => {
  const el = host();
  patch(el, region('s', '<button data-key="go">x</button><p>1</p>'));
  const old = /** @type {HTMLElement} */ (el.querySelector('[data-key="go"]'));
  old.focus();
  assert.equal(win.document.activeElement, old);
  patch(el, region('s', '<button data-key="go">x</button><p>2</p>'));
  const fresh = el.querySelector('[data-key="go"]');
  assert.notEqual(fresh, old, 'the button is a new node');
  assert.equal(win.document.activeElement, fresh, 'and it has the focus');
});

test('an open or closed section and an inner scroll survive a replaced region', () => {
  const el = host();
  const body = (/** @type {string} */ n) => `<details data-key="d" open><summary>s</summary>${n}</details><div data-key="list" class="scroll">${n}</div>`;
  patch(el, region('s', body('1')));
  /** @type {HTMLDetailsElement} */ (el.querySelector('details')).open = false;
  const list = /** @type {HTMLElement} */ (el.querySelector('[data-key="list"]'));
  list.scrollTop = 80;
  patch(el, region('s', body('2')));
  const list2 = /** @type {HTMLElement} */ (el.querySelector('[data-key="list"]'));
  assert.notEqual(list2, list, 'a new node');
  assert.equal(/** @type {HTMLDetailsElement} */ (el.querySelector('details')).open, false);
  assert.equal(list2.scrollTop, 80);
});

test('bar widths go through the CSSOM (the CSP refuses style=)', () => {
  const el = host();
  patch(el, '<span class="fill" data-w="42"></span>');
  assert.equal(/** @type {HTMLElement} */ (el.querySelector('.fill')).style.width, '42%');
});
