// @ts-check
// A tagged template that escapes every value by default. Only `raw()` and nested `html`
// results go in as markup. Text a person reads never sits in a template's static parts: it
// comes from the catalog (i18n.js); the lint rule orq/no-prose (eslint.config.js) reads every
// template's static parts and refuses it.

/** Markup that is already safe. */
export class Safe {
  /** @param {string} s */
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}

/** @type {Record<string, string>} */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} s */
export function escape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
}

/** @param {unknown} v @returns {string} */
function part(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return escape(v);
}

/**
 * @param {TemplateStringsArray} strings
 * @param {...unknown} values
 */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1];
  return new Safe(out);
}

/** Markup made elsewhere and known to be safe (an SVG icon written in this repo). */
export const raw = (/** @type {string} */ s) => new Safe(s);

/** The final string of a template. */
export const str = (/** @type {unknown} */ v) => part(v);
