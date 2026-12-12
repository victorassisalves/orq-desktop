// @ts-check
// The interface text lives here, one catalog per language (orq's ADR-008): Portuguese and
// English. Labels come from orq's codes (state, reason, action), never from orq's English prose.
// Dates, numbers and money go through Intl in the chosen language.
import { CATALOGS } from './catalog.js';

export const LOCALES = /** @type {const} */ (['pt-BR', 'en']);
/** @typedef {typeof LOCALES[number]} Locale */

/**
 * The saved choice, else the first system language we have, else Portuguese.
 * @param {string | null | undefined} saved
 * @param {readonly string[]} system
 * @returns {Locale}
 */
export function pickLocale(saved, system) {
  const all = /** @type {readonly string[]} */ (LOCALES);
  if (saved && all.includes(saved)) return /** @type {Locale} */ (saved);
  for (const l of system) {
    if (all.includes(l)) return /** @type {Locale} */ (l);
    const base = l.split('-')[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'en') return 'en';
  }
  return 'pt-BR';
}

/** @param {Locale} locale */
export function makeI18n(locale) {
  const cat = CATALOGS[locale] || CATALOGS['pt-BR'];
  const nf = new Intl.NumberFormat(locale);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
  const pctf = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const timef = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const timesf = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dayf = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const has = (/** @type {string} */ k) => Object.prototype.hasOwnProperty.call(cat, k);
  /**
   * @param {string} key
   * @param {Record<string, unknown>} [vars]
   */
  const t = (key, vars) => {
    const s = has(key) ? cat[key] : key;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
  };
  const isNum = (/** @type {unknown} */ n) => typeof n === 'number' && isFinite(n);
  /** @param {unknown} iso */
  const date = (iso) => {
    const d = new Date(typeof iso === 'string' || typeof iso === 'number' ? iso : NaN);
    return isNaN(d.getTime()) ? null : d;
  };
  return {
    locale,
    t,
    has,
    /** A code's label, or the code itself when the catalog has none. */
    label: (/** @type {string} */ group, /** @type {unknown} */ code) =>
      code == null || code === '' ? t('common.none') : has(group + '.' + code) ? t(group + '.' + code) : String(code),
    num: (/** @type {unknown} */ n) => (isNum(n) ? nf.format(/** @type {number} */ (n)) : t('common.no_data')),
    usd: (/** @type {unknown} */ n) => (isNum(n) ? money.format(/** @type {number} */ (n)) : t('common.cost_unknown')),
    pct: (/** @type {unknown} */ x) => (isNum(x) ? pctf.format(/** @type {number} */ (x)) : t('common.no_data')),
    /** A duration in ms: "8m 20s", "1h 05m". */
    dur: (/** @type {unknown} */ ms) => {
      if (!isNum(ms)) return t('common.no_data');
      const s = Math.round(/** @type {number} */ (ms) / 1000),
        m = Math.floor(s / 60);
      return m >= 60 ? t('fmt.hm', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') }) : t('fmt.ms', { m, s: String(s % 60).padStart(2, '0') });
    },
    time: (/** @type {unknown} */ iso) => {
      const d = date(iso);
      return d ? timef.format(d) : '';
    },
    timeSec: (/** @type {unknown} */ iso) => {
      const d = date(iso);
      return d ? timesf.format(d) : '';
    },
    day: (/** @type {unknown} */ iso) => {
      const d = date(iso);
      return d ? dayf.format(d) : t('common.none');
    },
  };
}
/** @typedef {ReturnType<typeof makeI18n>} I18n */
