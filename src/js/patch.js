// @ts-check
// Writes markup into an element without needless DOM work. The markup last written is cached
// per element (a WeakMap, so a removed element takes its entry with it): the same markup writes
// nothing. When both the old and the new markup are a row of keyed regions
// (`<div data-region="k">`) with the same keys, only the regions whose markup changed are
// replaced; anything else is replaced whole. Either way, what the person had is kept: focus (by
// `data-key`), open `<details data-key>`, and the scroll of the element and of its `[data-key]`
// children, and a textarea's text and caret. Bar widths (`data-w`) go through the CSSOM: the CSP refuses inline styles.

/** @type {WeakMap<Element, { markup: string, regions: Map<string, string> | null }>} */
const cache = new WeakMap();

/** Drops what is cached for `el`, so the next patch writes it whole (after an error, say). */
export function forget(/** @type {Element} */ el) {
  cache.delete(el);
}

/** @param {DocumentFragment} frag @returns {Map<string, string> | null} */
function regionsOf(frag) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const n of frag.childNodes) {
    if (n.nodeType === 3 && !(n.textContent || '').trim()) continue;
    const el = /** @type {HTMLElement} */ (n);
    if (n.nodeType !== 1 || !el.dataset.region || out.has(el.dataset.region)) return null;
    out.set(el.dataset.region, el.outerHTML);
  }
  return out.size ? out : null;
}

/** What the person had in `el` that new markup would wipe. */
function remember(/** @type {HTMLElement} */ el) {
  const act = /** @type {HTMLElement | null} */ (el.ownerDocument.activeElement);
  /** @type {Map<string, boolean>} */
  const open = new Map();
  for (const d of el.querySelectorAll('details[data-key]'))
    open.set(/** @type {HTMLElement} */ (d).dataset.key || '', /** @type {HTMLDetailsElement} */ (d).open);
  /** @type {Map<string, [number, number]>} */
  const scroll = new Map();
  for (const s of el.querySelectorAll('[data-key]'))
    if (s.scrollTop || s.scrollLeft) scroll.set(/** @type {HTMLElement} */ (s).dataset.key || '', [s.scrollTop, s.scrollLeft]);
  // A textarea is drawn empty (its text is the app's state): what is in it, and the caret.
  /** @type {Map<string, [string, number, number]>} */
  const typed = new Map();
  for (const t of el.querySelectorAll('textarea[data-key]')) {
    const a = /** @type {HTMLTextAreaElement} */ (t);
    typed.set(a.dataset.key || '', [a.value, a.selectionStart, a.selectionEnd]);
  }
  return { focus: act && act !== el && el.contains(act) ? act.dataset.key || '' : '', open, scroll, typed, top: el.scrollTop };
}

function restore(/** @type {HTMLElement} */ el, /** @type {ReturnType<typeof remember>} */ was) {
  for (const d of el.querySelectorAll('details[data-key]')) {
    const o = was.open.get(/** @type {HTMLElement} */ (d).dataset.key || '');
    if (o !== undefined) /** @type {HTMLDetailsElement} */ (d).open = o;
  }
  for (const b of el.querySelectorAll('[data-w]')) /** @type {HTMLElement} */ (b).style.width = /** @type {HTMLElement} */ (b).dataset.w + '%';
  for (const t of el.querySelectorAll('textarea[data-key]')) {
    const a = /** @type {HTMLTextAreaElement} */ (t);
    const v = was.typed.get(a.dataset.key || '');
    if (v && a.value !== v[0]) {
      a.value = v[0];
      a.setSelectionRange(v[1], v[2]);
    }
  }
  for (const s of el.querySelectorAll('[data-key]')) {
    const p = was.scroll.get(/** @type {HTMLElement} */ (s).dataset.key || '');
    if (p) [s.scrollTop, s.scrollLeft] = p;
  }
  if (was.focus && !el.contains(el.ownerDocument.activeElement)) {
    const f = /** @type {HTMLElement | null} */ (el.querySelector('[data-key="' + CSS.escape(was.focus) + '"]'));
    if (f) f.focus();
  }
  el.scrollTop = was.top;
}

/** Writes `markup` into `el`; false when it was already there. */
export function patch(/** @type {HTMLElement} */ el, /** @type {string} */ markup) {
  const prev = cache.get(el);
  if (prev && prev.markup === markup) return false;
  const tpl = el.ownerDocument.createElement('template');
  tpl.innerHTML = markup;
  const regions = regionsOf(tpl.content);
  const was = remember(el);
  const same = prev && prev.regions && regions && prev.regions.size === regions.size && [...prev.regions.keys()].every((k, n) => [...regions.keys()][n] === k);
  if (same && prev && prev.regions && regions) {
    const fresh = /** @type {HTMLElement[]} */ ([...tpl.content.children]);
    const old = /** @type {HTMLElement[]} */ ([...el.children]);
    fresh.forEach((n, k) => {
      const key = n.dataset.region || '';
      if (prev.regions?.get(key) !== regions.get(key) && old[k]) old[k].replaceWith(n);
    });
  } else {
    el.replaceChildren(tpl.content);
  }
  cache.set(el, { markup, regions });
  restore(el, was);
  return true;
}
