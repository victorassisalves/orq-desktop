// @ts-check
// "Ao vivo": an item's live agent events, read with `orq watch <queue> <project> <id> --json
// --after=<next> --limit=<n>` (orq item 117, the orq-watch v1 document). This module holds the
// panel's state and rules, with no DOM: paging, the history restart, the gaps, grouping the
// events into sessions, and when a session counts as stopped. The screen is screens/live.js;
// app.js polls while a card's panel is open.
//
// The contract leaves some points open; the prototype's README ("2026-12-13, 'Ao vivo'")
// settled them, and so does this:
// - item 117's amended contract adds `session` (the events file's <n>) to each event: events
//   that carry it group by it. Without it (the first draft of the contract), they group by role
//   and that role's latest session_start;
// - a later start closes an open session: one of the same role; a RED, GREEN or fix start the
//   other main ones (a run runs one at a time); a GREEN or fix start the draft (a RED start
//   does not: the RED and the draft start together). With `session`, a closed session that
//   writes again was alive after all, and opens again;
// - several dropped_before rows stay apart (MERGE_GAPS), until the contract says otherwise;
// - a gap (dropped_before) may hide a session's end: such a session becomes "end dropped",
//   never "stopped";
// - live false with an open session reads "confirming" first; only a second read in a row
//   says it stopped. Reading goes on while the panel is open, after live turns false too.
import { arr, obj, docProblem } from './contract.js';

/** Events one page asks for (orq's default is 100; a smaller page keeps each call short). */
export const WATCH_LIMIT = 25;
/** How often the open panel reads (the contract asks every 1 to 2 s). */
export const WATCH_POLL_MS = 1500;
/** Most pages one read follows while `more` is true. */
export const WATCH_MAX_PAGES = 40;
/** Most events "Todas" draws; older ones are counted above the list. */
export const WATCH_SHOW = 400;
/** Sessions that get a tab of their own (orq keeps the last 3). */
export const WATCH_TABS = 3;
/** Reads in a row with live false and an open session before it counts as stopped. */
export const DEAD_READS = 2;

const MAIN = ['red', 'green', 'fix'];
/** Whether gap rows that follow one another are drawn as one (item 117 has not decided yet). */
export const MERGE_GAPS = false;

/**
 * An event as orq-watch v1 carries it (keys the app does not read are kept, not used).
 * `session`: the events file's <n> (item 117's amended contract), when present.
 * @typedef {{ seq: number, session?: number | string | null, at?: string | null, role?: string | null, agent?: string | null, model?: string | null,
 *   kind: string, summary?: string | null, truncated?: boolean | null, text?: string | null, result?: string | null }} WatchEvent
 * A row of what the panel holds: an event, or a gap (`gap`: the first kept seq; `after`: the cursor it came after).
 * @typedef {WatchEvent | { gap: number, after: number }} Held
 * @typedef {{
 *   id: string, role: string, agent: string, model: string | null,
 *   start: WatchEvent | null, end: WatchEvent | null, events: WatchEvent[],
 *   superseded: boolean, by: string, lost: boolean, afterGap: boolean,
 * }} Session
 * The panel's state for one item. `phase`: `loading` before the first answer, `ok`, `unsupported`
 * (the installed orq has no `watch`), `error` (no good read yet). `err` is the last failed read.
 * @typedef {{
 *   key: string, project: string, item: string,
 *   cursor: string, held: Held[], live: boolean, doc: any,
 *   phase: 'loading' | 'ok' | 'unsupported' | 'error', err: any,
 *   polls: number, pages: number, restarts: number, deadReads: number,
 *   sess: string, follow: boolean, unseen: number, seenSeq: number | null,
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
    live: false,
    doc: null,
    phase: 'loading',
    err: null,
    polls: 0,
    pages: 0,
    restarts: 0,
    deadReads: 0,
    sess: 'all',
    follow: true,
    unseen: 0,
    seenSeq: null,
  };
}

/** The cursor as a number, to see a restart: orq's `next` is opaque (item 117 L8), today a decimal seq. */
const cursorSeq = (/** @type {string} */ c) => (/^\d+$/.test(c) ? Number(c) : 0);
/** @param {Held} h @returns {h is { gap: number, after: number }} */
export const isGap = (h) => 'gap' in h;

/**
 * One read: pages one after another while `more` is true, each with `--after=<next>` exactly as
 * orq gave it. `read(after, limit)` is the backend's orq_watch.
 * - A first event whose seq is at or below the cursor: the history started again, what the
 *   panel held goes.
 * - Each `dropped_before` leaves a gap row where it came; gap rows are never merged.
 * - An orq without `watch` answers with its usage line (exit 2): `unsupported`, and no more reads.
 * - `busy` (another watch in flight) changes nothing; any other failure keeps what is held.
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
    // orq 0.44.0 and before: no `watch`, its bare usage line (no orq-error document). A usage
    // document from an orq that has `watch` is a failed read like any other.
    if (out.kind === 'usage' && !out.refusal) {
      w.phase = 'unsupported';
      w.err = out;
      return;
    }
    if (out.kind === 'busy') return;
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
    const events = /** @type {WatchEvent[]} */ (arr(doc.events).map(obj));
    const restart = events.length > 0 && events[0].seq <= after;
    if (restart) {
      w.held = [];
      w.restarts++;
      w.seenSeq = null;
    }
    if (typeof doc.dropped_before === 'number') w.held.push({ gap: doc.dropped_before, after: restart ? 0 : after });
    for (const e of events) w.held.push(e);
    w.cursor = String(doc.next);
    if (!doc.more || n >= WATCH_MAX_PAGES) break;
  }
  if (!failed) w.err = null;
  w.doc = doc;
  w.live = doc.live === true;
  w.polls++;
  w.pages += n;
  w.phase = 'ok';
  // Counted only on a read that reached the end of what is kept: while catching up (more pages
  // left, or a page failed) an open session's end may still be ahead.
  if (!doc.more && !failed) {
    const open = sessions(w.held, w.live).filter((s) => !s.end && !s.superseded && !s.lost);
    w.deadReads = !w.live && open.length ? w.deadReads + 1 : 0;
  }
}

/** A session that starts at `e`. @param {WatchEvent} e @param {string} role @returns {Session} */
const newSession = (e, role) => ({
  id: String(e.seq),
  role,
  agent: String(e.agent ?? ''),
  model: typeof e.model === 'string' ? e.model : null,
  start: e.kind === 'session_start' ? e : null,
  end: null,
  events: [],
  superseded: false,
  by: '',
  lost: false,
  afterGap: false,
});

/**
 * The rows as drawn: with MERGE_GAPS (or `merge`), gap rows that follow one another become one,
 * from the first one's cursor to the last one's first kept seq.
 * @param {Held[]} held @returns {Held[]}
 */
export function gapRows(held, merge = MERGE_GAPS) {
  if (!merge) return held;
  /** @type {Held[]} */
  const out = [];
  for (const h of held) {
    const last = out[out.length - 1];
    if (isGap(h) && last && isGap(last)) out[out.length - 1] = { gap: h.gap, after: last.after };
    else out.push(h);
  }
  return out;
}

/**
 * The events grouped into sessions (see the head of this file), in order of their first event.
 * @param {Held[]} held @param {boolean} live @returns {Session[]}
 */
export function sessions(held, live) {
  /** @type {Session[]} */
  const out = [];
  /** @type {Record<string, Session>} */
  const cur = Object.create(null);
  /** By `session`, for events that carry it. @type {Record<string, Session>} */
  const bySid = Object.create(null);
  const isOpen = (/** @type {Session} */ s) => !s.end && !s.superseded && !s.lost;
  const close = (/** @type {Session} */ s, /** @type {string} */ by) => {
    if (s.afterGap) s.lost = true;
    else {
      s.superseded = true;
      s.by = by;
    }
    s.afterGap = false;
  };
  for (const h of held) {
    if (isGap(h)) {
      for (const s of out) if (isOpen(s)) s.afterGap = true;
      continue;
    }
    const e = h;
    const role = String(e.role ?? '');
    const sid = e.session != null && e.session !== '' ? String(e.session) : null;
    if (sid !== null) {
      let s = bySid[sid];
      if (e.kind === 'session_start' && !s) {
        const ends = (/** @type {Session} */ o) =>
          o.role === role || (MAIN.includes(role) && MAIN.includes(o.role)) || (o.role === 'draft' && (role === 'green' || role === 'fix'));
        for (const o of out) if (isOpen(o) && ends(o)) close(o, role);
      }
      if (!s) {
        s = newSession(e, role);
        out.push(s);
        bySid[sid] = s;
      } else if (!s.end) {
        // It wrote again: alive after all, and past any gap.
        s.superseded = false;
        s.lost = false;
        s.afterGap = false;
      }
      if (e.kind === 'session_start' && !s.start) s.start = e;
      s.events.push(e);
      if (e.kind === 'session_end') s.end = e;
      continue;
    }
    if (e.kind === 'session_start') {
      const ends = (/** @type {Session} */ o) =>
        o.role === role || (MAIN.includes(role) && MAIN.includes(o.role)) || (o.role === 'draft' && (role === 'green' || role === 'fix'));
      for (const o of out) if (isOpen(o) && ends(o)) close(o, role);
    }
    let s = cur[role];
    if (e.kind === 'session_start' || !s || !isOpen(s)) {
      s = newSession(e, role);
      out.push(s);
      cur[role] = s;
    } else if (s.afterGap) s.afterGap = false; // the session went on after the gap
    s.events.push(e);
    if (e.kind === 'session_end') s.end = e;
  }
  if (!live)
    for (const s of out)
      if (s.afterGap && !s.end) {
        s.lost = true;
        s.afterGap = false;
      }
  return out;
}

/**
 * A session's state: `ended` (its session_end is there), `lost` (its end may be in a gap),
 * `dead` (a later start closed it, or live false twice in a row), `running`, or `confirming`
 * (live false once).
 * @param {WatchState} w @param {Session} s @returns {'ended' | 'lost' | 'dead' | 'running' | 'confirming'}
 */
export function sessState(w, s) {
  if (s.end) return 'ended';
  if (s.lost) return 'lost';
  if (s.superseded) return 'dead';
  if (w.live) return 'running';
  return w.deadReads >= DEAD_READS ? 'dead' : 'confirming';
}

/**
 * Counts what arrived while the person was not at the end of the list: the events of the view
 * they look at ("all", or one session) with a seq above the last one seen while following.
 * Following, everything counts as seen.
 * @param {WatchState} w
 */
export function markSeen(w) {
  const sel = w.sess === 'all' ? null : sessions(w.held, w.live).find((s) => s.id === w.sess) || null;
  if (w.sess !== 'all' && !sel) w.sess = 'all';
  const rows = /** @type {Held[]} */ (sel ? sel.events : w.held);
  const seqs = rows.filter((h) => !isGap(h)).map((h) => /** @type {WatchEvent} */ (h).seq);
  const top = seqs.length ? Math.max(...seqs) : 0;
  if (w.follow || w.seenSeq == null) w.seenSeq = top;
  const seen = w.seenSeq;
  w.unseen = w.follow ? 0 : seqs.filter((q) => q > seen).length;
}

/** A tool row's outcome: orq writes the tool's end as its start plus ": ok" or ": failed". */
export function toolEnd(/** @type {unknown} */ summary) {
  const m = typeof summary === 'string' ? /: (ok|failed)$/.exec(summary) : null;
  return m ? { head: /** @type {string} */ (summary).slice(0, -m[0].length), end: /** @type {'ok' | 'failed'} */ (m[1]) } : null;
}
