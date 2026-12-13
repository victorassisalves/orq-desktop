// @ts-check
// "Ao vivo": an item's live agent events, read with `orq watch <queue> <project> <id> --json
// --after=<next> --limit=<n>` (orq item 117, the orq-watch v1 document as amended at orq
// 79953f1). This module holds the panel's state and rules, with no DOM; the screen is
// screens/live.js, and app.js reads while a card's panel is open. The rules are the doc's "For
// the desktop app" and its choice 21, as the prototype validated them (its README, "2026-12-13,
// 'Ao vivo'"):
// - each event carries `session` (the events file's <n>): the list, the tabs and the header
//   group by it;
// - a session's state comes from `sessions[]` only (`ended`, `running`, `unknown`; another value
//   reads as `unknown`), never from the events held: a gap or a page can hide an end;
// - a session that leaves `sessions[]` left by retention: it keeps its last state, `running`
//   becoming `unknown`, and is never shown as stopped;
// - `unknown` with live false reads "confirming" on the session's first such read, and "ended
//   without a result" on its second in a row (counted per session);
// - each page's `dropped_before` is its own marker, kept where it came, never merged;
// - a restart (a page's `next` below the cursor passed, or a first seq not above it) drops all
//   that is held for the item, markers and session states included, before the page applies.
import { arr, obj, docProblem } from './contract.js';

/** Events one page asks for (orq's default is 100; a smaller page keeps each call short). */
export const WATCH_LIMIT = 25;
/** How often the open panel reads (the contract asks every 1 to 2 s). */
export const WATCH_POLL_MS = 1500;
/** Most pages one read follows while `more` is true. */
export const WATCH_MAX_PAGES = 40;
/** Most rows "Todas" draws; older ones are counted above the list. */
export const WATCH_SHOW = 400;
/** Sessions that get a tab of their own. */
export const WATCH_TABS = 5;
/** Reads in a row with live false where a session is `unknown`, before it reads "ended without a result". */
export const SETTLE_READS = 2;
/** The states orq writes; any other reads as `unknown`. */
const STATES = ['ended', 'running', 'unknown'];

/**
 * An event as orq-watch v1 carries it (keys the app does not read are kept, not used).
 * @typedef {{ seq: number, session: number, at?: string | null, role?: string | null, agent?: string | null, model?: string | null,
 *   kind: string, summary?: string | null, truncated?: boolean | null, text?: string | null, result?: string | null }} WatchEvent
 * A row of what the panel holds: an event, or a gap (`gap`: the page's first kept seq; `after`: the cursor it came after).
 * @typedef {WatchEvent | { gap: number, after: number }} Held
 * A session as the panel knows it: `sessions[]`'s entry, `gone` once it left the list, the
 * `result` of its held session_end, and its reads in a row with live false while `unknown`.
 * @typedef {{ session: number, role: string, agent: string, model: string | null, state: 'ended' | 'running' | 'unknown',
 *   gone: boolean, result: string | null, unkFalse: number }} Known
 * The panel's state for one item. `phase`: `loading` before the first answer, `ok`, `unsupported`
 * (the installed orq has no `watch`), `error` (no good read yet). `err` is the last failed read.
 * @typedef {{
 *   key: string, project: string, item: string,
 *   cursor: string, held: Held[], known: Map<number, Known>, live: boolean, doc: any,
 *   phase: 'loading' | 'ok' | 'unsupported' | 'error', err: any,
 *   polls: number, pages: number, restarts: number,
 *   sess: string, follow: boolean, unseen: number, seenSeq: number | null, trimStart: number | null,
 * }} WatchState
 */

/** @param {string} project @param {string} item @returns {WatchState} */
export function createWatch(project, item) {
  return {
    key: project + '/' + item,
    project,
    item,
    cursor: '0',
    held: [],
    known: new Map(),
    live: false,
    doc: null,
    phase: 'loading',
    err: null,
    polls: 0,
    pages: 0,
    restarts: 0,
    sess: 'all',
    follow: true,
    unseen: 0,
    seenSeq: null,
    trimStart: null,
  };
}

/**
 * The cursor as a number, to see a restart: orq's `next` is opaque (item 117 L8), today a decimal
 * seq. A cursor of another form is never compared (null).
 */
const cursorSeq = (/** @type {unknown} */ c) => (typeof c === 'string' && /^\d+$/.test(c) ? Number(c) : null);
/** @param {Held} h @returns {h is { gap: number, after: number }} */
export const isGap = (h) => 'gap' in h;

/** Takes a page's `sessions[]`: the state of each listed session; one no longer listed keeps its last, `running` turning `unknown`. */
function know(/** @type {WatchState} */ w, /** @type {any[]} */ listed) {
  const seen = new Set();
  for (const s of listed.map(obj)) {
    const n = Number(s.session);
    const end = /** @type {WatchEvent | undefined} */ (w.held.find((h) => !isGap(h) && h.session === n && h.kind === 'session_end'));
    const prev = w.known.get(n);
    w.known.set(n, {
      session: n,
      role: String(s.role ?? ''),
      agent: String(s.agent ?? ''),
      model: typeof s.model === 'string' ? s.model : null,
      state: STATES.includes(String(s.state)) ? /** @type {Known['state']} */ (s.state) : 'unknown',
      gone: false,
      result: end && typeof end.result === 'string' ? end.result : null,
      unkFalse: prev ? prev.unkFalse : 0,
    });
    seen.add(n);
  }
  for (const [n, k] of w.known)
    if (!seen.has(n) && !k.gone) {
      k.gone = true;
      if (k.state === 'running') k.state = 'unknown';
    }
}

/** Drops all that is held for the item: the history started again. */
function restart(/** @type {WatchState} */ w) {
  w.held = [];
  w.known.clear();
  w.restarts++;
  w.sess = 'all';
  w.seenSeq = null;
  w.trimStart = null;
}

/**
 * One read: pages one after another while `more` is true, each with `--after=<next>` exactly as
 * orq gave it. `read(after, limit)` is the backend's orq_watch.
 * - An orq without `watch` answers with its bare usage line (exit 2, no orq-error document):
 *   `unsupported`, and no more reads. A usage document from an orq that has `watch` is a failed read.
 * - `busy` (another watch in flight) on the first page changes nothing; on a later page, the pages
 *   already read count, with no stale mark. Any other failure keeps what is held.
 * - The per-session count of reads with live false is taken only on a read that reached the end
 *   of what is kept: while catching up, an end may still be ahead.
 * @param {WatchState} w @param {(after: string, limit: number) => Promise<any>} read
 */
export async function pollWatch(w, read) {
  if (w.phase === 'unsupported') return;
  let n = 0;
  let failed = false;
  /** @type {any} */
  let doc = null;
  for (;;) {
    let out;
    try {
      out = await read(w.cursor, WATCH_LIMIT);
    } catch (e) {
      out = { kind: 'spawn_failed', detail: String(e) };
    }
    out = out || { kind: 'spawn_failed', detail: 'no answer' };
    if (out.kind === 'usage' && !out.refusal) {
      w.phase = 'unsupported';
      w.err = out;
      return;
    }
    if (out.kind === 'busy') {
      // Another watch holds the backend's slot: keep the pages already read, and go on next time.
      if (!n) return;
      failed = true;
      break;
    }
    if (out.kind === 'ok') {
      const p = docProblem('watch', out.doc);
      if (p) out = { kind: 'bad_json', detail: p };
    }
    if (out.kind !== 'ok') {
      w.err = out;
      if (w.phase === 'loading') w.phase = 'error';
      if (!n) return;
      failed = true;
      break;
    }
    doc = out.doc;
    n++;
    const after = cursorSeq(w.cursor);
    const next = cursorSeq(doc.next);
    const events = /** @type {WatchEvent[]} */ (arr(doc.events).map(obj));
    const again = after != null && ((next != null && next < after) || (events.length > 0 && events[0].seq <= after));
    if (again) restart(w);
    if (typeof doc.dropped_before === 'number') w.held.push({ gap: doc.dropped_before, after: again ? 0 : (after ?? 0) });
    for (const e of events) w.held.push(e);
    w.cursor = String(doc.next);
    know(w, arr(doc.sessions));
    if (!doc.more || n >= WATCH_MAX_PAGES) break;
  }
  if (!failed) w.err = null;
  w.doc = doc;
  w.live = doc.live === true;
  w.polls++;
  w.pages += n;
  w.phase = 'ok';
  if (!doc.more && !failed) for (const k of w.known.values()) k.unkFalse = !k.gone && !w.live && k.state === 'unknown' ? k.unkFalse + 1 : 0;
}

/** The sessions the panel knows, by session number. @param {WatchState} w */
export const sessionsOf = (w) => [...w.known.values()].sort((a, b) => a.session - b.session);

/**
 * What the panel shows for a session: `ended`, `running`, `unknown` (live true, or it left the
 * list), `confirming` (unknown on its first read with live false) or `noresult` (unknown on its
 * second read in a row with live false: "ended without a result"). Never stopped or failed.
 * @param {WatchState} w @param {Known} s @returns {'ended' | 'running' | 'unknown' | 'confirming' | 'noresult'}
 */
export function sessState(w, s) {
  if (s.state === 'ended' || s.state === 'running') return s.state;
  if (s.gone || w.live) return 'unknown';
  return s.unkFalse >= SETTLE_READS ? 'noresult' : 'confirming';
}

/**
 * Before each redraw: what arrived while the person was not at the end of the list (the events of
 * the view they look at, with a seq above the last one seen while following), and the start of
 * the "Todas" window, which stays put while they are scrolled up.
 * @param {WatchState} w
 */
export function markSeen(w) {
  const sel = w.sess === 'all' ? null : sessionsOf(w).find((s) => String(s.session) === w.sess) || null;
  if (w.sess !== 'all' && !sel) {
    w.sess = 'all';
    w.trimStart = null;
  }
  const rows = sel ? w.held.filter((h) => isGap(h) || h.session === sel.session) : w.held;
  const seqs = rows.filter((h) => !isGap(h)).map((h) => /** @type {WatchEvent} */ (h).seq);
  const top = seqs.length ? Math.max(...seqs) : 0;
  if (w.follow || w.seenSeq == null) w.seenSeq = top;
  const seen = w.seenSeq;
  w.unseen = w.follow ? 0 : seqs.filter((q) => q > seen).length;
  if (!sel && (w.follow || w.trimStart == null || w.trimStart > rows.length)) w.trimStart = Math.max(0, rows.length - WATCH_SHOW);
}

/** Whether a page's `sessions[]` has a running session (the board card's "ao vivo"). */
export const hasRunning = (/** @type {any} */ doc) => arr(obj(doc).sessions).some((s) => obj(s).state === 'running');

/** A tool row's outcome: orq writes the tool's end as its start plus ": ok" or ": failed". */
export function toolEnd(/** @type {unknown} */ summary) {
  const m = typeof summary === 'string' ? /: (ok|failed)$/.exec(summary) : null;
  return m ? { head: /** @type {string} */ (summary).slice(0, -m[0].length), end: /** @type {'ok' | 'failed'} */ (m[1]) } : null;
}
