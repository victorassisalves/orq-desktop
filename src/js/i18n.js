// @ts-check
// The interface text lives in the catalogs, one per language (orq's ADR-008): Portuguese and
// English. Labels come from orq's codes (state, reason, action, phase, result…), never from
// orq's English prose. Numbers, money, plurals, dates and times go through Intl in the chosen
// language.
import { CATALOGS } from './catalog.js';

export const LOCALES = /** @type {const} */ (['pt-BR', 'en']);
/** @typedef {typeof LOCALES[number]} Locale */
/** @typedef {string | Partial<Record<Intl.LDMLPluralRule, string>>} Entry */

/** Placeholder names whose numbers are identifiers, not quantities: never grouped (1.234). */
const RAW_VARS = new Set(['pid', 'code', 'pr', 'hash', 'year']);

/** Keys asked for that the chosen catalog lacks, as `locale:key` (the tests require none). */
export const missing = new Set();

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

/**
 * @param {Locale} locale
 * @param {{ now?: () => number, onMissing?: (text: string) => void }} [opts] `now` for tests: "today"
 * decides whether a time shows its date. `onMissing` gets each missing key once (the app logs it).
 */
export function makeI18n(locale, opts = {}) {
  const now = opts.now || (() => Date.now());
  const onMissing = opts.onMissing || ((/** @type {string} */ text) => console.warn(text));
  /** @type {Record<string, Entry>} */
  const cat = CATALOGS[locale] || CATALOGS['pt-BR'];
  /** @type {Record<string, Entry>} */
  const other = CATALOGS[locale === 'en' ? 'pt-BR' : 'en'];
  const nf = new Intl.NumberFormat(locale);
  const plural = new Intl.PluralRules(locale);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
  const pctf = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const timef = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const timesf = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const whenf = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const yearf = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const dayf = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const listf = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'long' });
  const rtfShort = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'short' });
  const own = (/** @type {object} */ o, /** @type {string} */ k) => Object.prototype.hasOwnProperty.call(o, k);
  const has = (/** @type {string} */ k) => own(cat, k);
  const isNum = (/** @type {unknown} */ n) => typeof n === 'number' && isFinite(n);

  /** The entry for a key: this catalog, else the other one (and the key is recorded), else the key. */
  const entry = (/** @type {string} */ key) => {
    if (own(cat, key)) return cat[key];
    if (!missing.has(locale + ':' + key)) {
      missing.add(locale + ':' + key);
      onMissing('i18n: ' + locale + ' has no key ' + key);
    }
    return own(other, key) ? other[key] : key;
  };
  /**
   * A catalog text with `{name}` filled in. An entry with plural forms picks one by `vars.n`.
   * Numbers are formatted for the language, except identifiers (RAW_VARS).
   * @param {string} key
   * @param {Record<string, unknown>} [vars]
   */
  const t = (key, vars) => {
    const e = entry(key);
    let s;
    if (typeof e === 'string') s = e;
    else {
      const n = vars && isNum(vars.n) ? /** @type {number} */ (vars.n) : 0;
      // Zero takes `zero` when the entry has it, else `other`: pt-BR's rules put 0 with `one`
      // ("0 pendência"), and both languages say "0 pendências" / "0 entries".
      s = (n === 0 ? (e.zero ?? e.other) : e[plural.select(n)]) ?? e.other ?? key;
    }
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, (m, k) => {
      if (!(k in vars)) return m;
      const v = vars[k];
      return isNum(v) && !RAW_VARS.has(k) ? nf.format(/** @type {number} */ (v)) : String(v);
    });
  };
  /** @param {unknown} iso */
  const date = (iso) => {
    const d = new Date(typeof iso === 'string' || typeof iso === 'number' ? iso : NaN);
    return isNaN(d.getTime()) ? null : d;
  };
  const today = (/** @type {Date} */ d) => new Date(now()).toDateString() === d.toDateString();
  const thisYear = (/** @type {Date} */ d) => new Date(now()).getFullYear() === d.getFullYear();
  return {
    locale,
    t,
    has,
    /** A code's label, or the code itself when the catalog has none. */
    label: (/** @type {string} */ group, /** @type {unknown} */ code) => {
      if (code == null || code === '') return t('common.none');
      const key = group + '.' + code;
      // This catalog, else the other one (recorded as missing), else the code as orq wrote it.
      return has(key) || own(other, key) ? t(key) : String(code);
    },
    num: (/** @type {unknown} */ n) => (isNum(n) ? nf.format(/** @type {number} */ (n)) : t('common.no_data')),
    usd: (/** @type {unknown} */ n) => (isNum(n) ? money.format(/** @type {number} */ (n)) : t('common.cost_unknown')),
    pct: (/** @type {unknown} */ x) => (isNum(x) ? pctf.format(/** @type {number} */ (x)) : t('common.no_data')),
    list: (/** @type {string[]} */ xs) => listf.format(xs),
    /** A duration in ms: "8m 20s", "1h 05m". */
    dur: (/** @type {unknown} */ ms) => {
      if (!isNum(ms)) return t('common.no_data');
      const s = Math.round(/** @type {number} */ (ms) / 1000),
        m = Math.floor(s / 60);
      return m >= 60
        ? t('fmt.hm', { h: String(Math.floor(m / 60)), m: String(m % 60).padStart(2, '0') })
        : t('fmt.ms', { m: String(m), s: String(s % 60).padStart(2, '0') });
    },
    /** A time of day; with the day and month when it is not today, and the year when not this year. */
    time: (/** @type {unknown} */ iso) => {
      const d = date(iso);
      return d ? (today(d) ? timef : thisYear(d) ? whenf : yearf).format(d) : '';
    },
    /** A time with seconds; with the date when it is not today (and the year when not this year). */
    timeSec: (/** @type {unknown} */ iso) => {
      const d = date(iso);
      return d ? (today(d) ? timesf : thisYear(d) ? whenf : yearf).format(d) : '';
    },
    /** How long ago: "há 3 minutos", "2 hours ago" ("há 3 min.", "2 hr. ago" when short); whole units, never in the future. */
    ago: (/** @type {unknown} */ iso, short = false) => {
      const d = date(iso);
      if (!d) return '';
      const f = short ? rtfShort : rtf;
      const s = Math.max(0, Math.floor((now() - d.getTime()) / 1000));
      if (s < 60) return f.format(-s, 'second');
      if (s < 3600) return f.format(-Math.floor(s / 60), 'minute');
      if (s < 48 * 3600) return f.format(-Math.floor(s / 3600), 'hour');
      return f.format(-Math.floor(s / 86400), 'day');
    },
    day: (/** @type {unknown} */ iso) => {
      const d = date(iso);
      return d ? dayf.format(d) : t('common.none');
    },
  };
}
/** @typedef {ReturnType<typeof makeI18n>} I18n */
