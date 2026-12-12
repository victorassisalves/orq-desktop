// @ts-check
// Reading orq's v1 documents (orq-status, orq-pending, orq-report). Contract rules: v1 documents
// only gain keys; the app ignores unknown keys; an unknown code (state, reason, action) shows as
// the code itself. Before a screen reads a document, `docProblem` checks the envelope and the
// types of the fields the screens use: a wrong type is a bad document, never an empty screen.

export const SCHEMAS = { status: 'orq-status', pending: 'orq-pending', report: 'orq-report' };

/** @param {unknown} v @returns {any[]} */
export const arr = (v) => (Array.isArray(v) ? v : []);
/** @param {unknown} v @returns {Record<string, any>} */
export const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {any} */ (v) : {});
/** A map keyed by document text, with no prototype (no `__proto__` surprises). */
export const dict = () => /** @type {Record<string, any>} */ (Object.create(null));

const isObj = (/** @type {unknown} */ v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (/** @type {unknown} */ v) => typeof v === 'string';
const isStrOrNull = (/** @type {unknown} */ v) => v == null || typeof v === 'string';
const isNumOrNull = (/** @type {unknown} */ v) => v == null || (typeof v === 'number' && isFinite(v));

/**
 * Checks `list[i][key]` with `ok` for every element; returns the first bad place.
 * @param {unknown} list @param {string} where @param {Record<string, (v: unknown) => boolean>} keys
 */
function each(list, where, keys) {
  if (!Array.isArray(list)) return where + ' is not an array';
  for (let i = 0; i < list.length; i++) {
    if (!isObj(list[i])) return where + '[' + i + '] is not an object';
    for (const [k, ok] of Object.entries(keys)) if (!ok(list[i][k])) return where + '[' + i + '].' + k + ' has the wrong type';
  }
  return null;
}

/** @type {Record<string, (doc: Record<string, any>) => string | null>} */
const SHAPES = {
  status: (d) =>
    (!isObj(d.limits) && 'limits is not an object') ||
    each(d.entries, 'entries', { project: isStr, item: isStr, state: isStr, list: isStrOrNull, reason: isStrOrNull, text: isStrOrNull }) ||
    each(d.projects, 'projects', { name: isStr, path: isStrOrNull }) ||
    arr(d.projects)
      .map((p, i) => each(p.items == null ? [] : p.items, 'projects[' + i + '].items', { id: isStr }))
      .find(Boolean) ||
    null,
  pending: (d) =>
    (!isNumOrNull(d.count) && 'count is not a number') ||
    each(d.entries, 'entries', { id: isStr, project: isStr, item: isStrOrNull, reason: isStr, action: isStr, why: isStrOrNull, next: isStrOrNull }) ||
    null,
  report: (d) =>
    each(d.items, 'items', { item: isStr }) ||
    arr(d.items)
      .map((it, i) =>
        each(it.attempts, 'items[' + i + '].attempts', {
          phase: isStrOrNull,
          agent: isStrOrNull,
          started: isStrOrNull,
          cost_usd: isNumOrNull,
          wall_ms: isNumOrNull,
        }),
      )
      .find(Boolean) ||
    null,
};

/**
 * Null when the document can be read, or why not (a technical text, in English).
 * @param {'status' | 'pending' | 'report'} kind @param {unknown} doc
 */
export function docProblem(kind, doc) {
  if (!isObj(doc)) return 'the document is not a JSON object';
  const d = /** @type {Record<string, any>} */ (doc);
  if (d.schema !== SCHEMAS[kind]) return 'schema ' + JSON.stringify(d.schema) + ', expected ' + JSON.stringify(SCHEMAS[kind]);
  if (d.version !== 1) return 'version ' + JSON.stringify(d.version) + ' of ' + SCHEMAS[kind] + '; this app reads version 1 only';
  return SHAPES[kind](d);
}

/** Pending actions the app knows; an unknown one is read as read_status (orq's item 053). */
export const ACTIONS = ['rerun', 'judge_test', 'pr_stage', 'merge', 'clean_branch', 'switch_back', 'pull', 'fix_base', 'fix_project', 'read_status'];
export const actionCode = (/** @type {unknown} */ c) => (typeof c === 'string' && ACTIONS.includes(c) ? c : 'read_status');

// orq answer <file> <id> retry|hold (orq item 069): which actions take which answer, as in
// orq-core/src/pending.rs. The app does not send answers yet (orq item 082).
/** @type {Record<string, string[]>} */
const ANSWERS = { retry: ['rerun', 'pr_stage'], hold: ['rerun', 'pr_stage', 'judge_test'] };
export const canAnswer = (/** @type {unknown} */ action, /** @type {string} */ choice) =>
  Object.prototype.hasOwnProperty.call(ANSWERS, choice) && typeof action === 'string' && ANSWERS[choice].includes(action);

/** Board columns, by orq status's state and reason. An unknown state goes to "other". */
/** @type {{ id: string, test: (e: Record<string, any>) => boolean }[]} */
export const COLUMNS = [
  { id: 'out', test: (e) => e.state === 'waits' && e.reason === 'not_in_now' },
  { id: 'can_start', test: (e) => e.state === 'can_start' },
  { id: 'waits', test: (e) => e.state === 'waits' && e.reason !== 'not_in_now' },
  { id: 'running', test: (e) => e.state === 'running' },
  { id: 'waits_for_person', test: (e) => e.state === 'waits_for_person' },
  { id: 'done', test: (e) => e.state === 'done' },
];
export const columnOf = (/** @type {Record<string, any>} */ e) => (COLUMNS.find((c) => c.test(e)) || { id: 'other' }).id;

/** The attempt results the journal knows (orq item 019); new keys in total.results are ignored. */
export const RESULT_KEYS = ['ok', 'refused', 'failed', 'wrong_test', 'interrupted'];
/** The evidence keys of a pending entry (orq item 053). */
export const EVIDENCE_KEYS = ['item_file', 'journal', 'log', 'worktree', 'wrong_test_report'];
export const LISTS = ['now', 'next', 'later'];
