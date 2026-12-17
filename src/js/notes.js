// @ts-check
// "Tentar de novo com recado" (orq item 145): the rules of a note, without the DOM. A note is
// text a person sends with a `retry`. The note, its drafts and the notes already sent live in
// memory only: never in storage, never in the log. What became of a message is for orq status to
// say (`message`, orq item 149); without that key, the app knows only that it was sent.
import { arr, obj } from './contract.js';

/** Most bytes of UTF-8 a note has (orq item 145's frozen interface). */
export const NOTE_BYTES = 8192;
/** From here on the box shows the count. */
const NEAR = NOTE_BYTES * 0.8;

/**
 * The box open now. `text` is what the person typed.
 * @typedef {{ queue: string, id: string, project: string, item: string | null, text: string }} OpenNote
 */
/**
 * A note orq took. `before`/`beforeStatus`: the documents shown when it was sent, which say
 * nothing about it. `stopped`: the id of the entry the item came back with, once it did.
 * @typedef {{ queue: string, id: string, project: string, item: string | null, text: string, at: string, before: unknown, beforeStatus: unknown, stopped?: string }} SentNote
 */
/**
 * `texts`: the last whole note this app sent of each item (by draftKey), since orq status masks it.
 * @typedef {{ open: OpenNote | null, drafts: Map<string, string>, sent: SentNote[], texts: Map<string, { at: string, text: string }> }} NoteState
 */

/** @returns {NoteState} */
export const emptyNotes = () => ({ open: null, drafts: new Map(), sent: [], texts: new Map() });

/**
 * Whether an entry takes a note for the agent with a retry: only its `accepts` says so, never
 * its action or reason. An element with a word this app does not know is skipped. A merged
 * entry takes none, as it takes no answer (contract.js offeredAnswers).
 * @param {{ accepts?: unknown, merged?: unknown } | null | undefined} pe
 */
export const takesNote = (pe) =>
  !!pe &&
  !pe.merged &&
  arr(/** @type {unknown[] | null} */ (pe.accepts))
    .map((a) => /** @type {Record<string, unknown>} */ (obj(/** @type {object | null} */ (a))))
    .some((a) => a.choice === 'retry' && a.to === 'agent' && (a.note === 'optional' || a.note === 'required'));

/** The text as it is sent: trimmed, and a broken surrogate pair replaced as UTF-8 does. @param {string} text */
export const noteText = (text) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(new TextEncoder().encode(text)).trim();
/** Its size in bytes, as orq counts it. @param {string} text */
export const noteBytes = (text) => new TextEncoder().encode(noteText(text)).length;
/** Whether orq would take the text: something left without its control characters, within the limit. @param {string} text */
export const noteReady = (text) => !/^[\p{Cc}\s]*$/u.test(text) && noteBytes(text) <= NOTE_BYTES;

/** The size line under the box: empty until the text nears the limit. @param {import('./i18n.js').I18n} i @param {string} text */
export function noteSize(i, text) {
  const n = noteBytes(text);
  if (n > NOTE_BYTES) return i.t('note.over', { n: n - NOTE_BYTES });
  return n > NEAR ? i.t('note.size', { used: i.num(n), max: i.num(NOTE_BYTES) }) : '';
}

/** A draft belongs to its item, not to the entry's id: the item can stop again under a new id. @param {string} queue @param {{ project?: unknown, item?: unknown }} pe */
export const draftKey = (queue, pe) => JSON.stringify([queue, pe.project, pe.item]);

/** Closes the box and keeps what was typed. @param {NoteState} s */
export function parkNote(s) {
  const o = s.open;
  s.open = null;
  if (o && o.text.trim()) s.drafts.set(draftKey(o.queue, o), o.text);
}

/** @typedef {Partial<import('./docs.js').PendingEntry>} Pe */
/** @param {unknown} pending @returns {Pe[]} */
const entriesOf = (pending) => arr(/** @type {any} */ (obj(/** @type {object} */ (pending))).entries).map((e) => obj(/** @type {Pe} */ (e)));
const sameItem = (/** @type {SentNote} */ m, /** @type {Pe} */ e) => e.project === m.project && e.item === m.item;

/**
 * What the pending read shows of a sent note:
 * - `sent`: the item is not listed (or no pending was read since);
 * - `kept`: the same id is back, so no session started and orq still keeps the note;
 * - `stopped`: the item is back under another id: it stopped again after the note.
 * Nothing here says the session got it: only orq status does (messageOf).
 * @param {SentNote} m @param {unknown} pending
 * @returns {{ is: 'sent' | 'kept' | 'stopped', entry: Pe | null }}
 */
export function noteNow(m, pending) {
  const entry = pending === m.before ? null : entriesOf(pending).find((e) => sameItem(m, e)) || null;
  return { is: !entry ? 'sent' : entry.id === m.id ? 'kept' : 'stopped', entry };
}

/** @typedef {Record<string, any>} StatusEntry an entry of orq status */
/**
 * The last message of an item, by orq status.
 * @typedef {{ at: string, attempt: unknown, choice: string, id: unknown, note: string | null, phase: unknown, result: unknown, state: string, to: string }} Message
 */

const MESSAGE_STATES = ['queued', 'working', 'done', 'not_delivered'];

/**
 * The message of a status entry. A missing key, null, and a message with a `choice`, `to` or
 * `state` this app does not know all read as none.
 * @param {StatusEntry | null | undefined} e @returns {Message | null}
 */
export function messageOf(e) {
  const m = /** @type {Record<string, any>} */ (obj(e && e.message));
  if (m.choice !== 'retry' || m.to !== 'agent' || !MESSAGE_STATES.includes(m.state) || typeof m.at !== 'string') return null;
  return m.note == null || typeof m.note === 'string' ? /** @type {Message} */ ({ ...m, note: m.note ?? null }) : null;
}

/** The status entry of an item: the join is by project and item, since an entry of pending changes its id. @param {unknown} status @param {{ project?: unknown, item?: unknown }} of @returns {StatusEntry | null} */
export const statusEntry = (status, of) =>
  of.item == null
    ? null
    : arr(/** @type {any} */ (obj(/** @type {object} */ (status))).entries)
        .map(obj)
        .find((e) => e.project === of.project && e.item === of.item) || null;

/** Whether time `a` is `b` or after it. @param {string} a @param {string} b */
const since = (a, b) => Date.parse(a) >= Date.parse(b);

/** Whether orq status already speaks of this sent note, or of a later message: a status read before the send does not. @param {SentNote} m @param {unknown} status */
export function told(m, status) {
  const now = messageOf(statusEntry(status, m));
  return !!now && since(now.at, m.at);
}

/** Whether the item's message is still on its way. @param {StatusEntry} e */
export function onItsWay(e) {
  const m = messageOf(e);
  return !!m && e.state !== 'done' && (m.state === 'queued' || m.state === 'working');
}
/** Whether the session of the item's message was interrupted, with the item not done. @param {StatusEntry} e */
export function cutShort(e) {
  const m = messageOf(e);
  return !!m && e.state !== 'done' && m.state === 'done' && m.result === 'interrupted';
}

/** orq's mark in place of what looks like a secret. */
export const MASKED = '[masked]';

/**
 * The text to write again from an item's last note: whole when this app sent it and still runs,
 * else as orq status gives it, masked.
 * @param {NoteState} s @param {string} queue @param {unknown} status @param {Pe} pe
 */
export function noteAgain(s, queue, status, pe) {
  const own = s.texts.get(draftKey(queue, pe));
  const m = messageOf(statusEntry(status, pe));
  return own && (!m || since(own.at, m.at)) ? own.text : (m && m.note) || '';
}

/**
 * Drops the sent notes there is nothing more to say about: the item is done or merged, a later
 * answer replaced the note (a `hold`, or a retry sent elsewhere), or the item moved on from
 * the stop that came after it.
 * @param {NoteState} s @param {string} queue @param {unknown} pending @param {unknown} status
 */
export function pruneSent(s, queue, pending, status) {
  s.sent = s.sent.filter((m) => {
    if (m.queue !== queue) return true;
    const { is, entry } = noteNow(m, pending);
    if (entry && (entry.merged || (is === 'kept' && (entry.held || (entry.answer && entry.answer.at !== m.at))))) return false;
    if (m.stopped && (!entry || entry.id !== m.stopped)) return false;
    if (is === 'stopped' && entry) m.stopped = String(entry.id);
    if (status === m.beforeStatus) return true;
    const st = statusEntry(status, m);
    return !(st && st.state === 'done');
  });
  // A done item takes no other note: its text goes too.
  for (const e of arr(/** @type {any} */ (obj(/** @type {object} */ (status))).entries).map(obj))
    if (e.state === 'done') {
      const own = s.texts.get(draftKey(queue, e));
      const m = messageOf(e);
      if (own && m && since(m.at, own.at)) s.texts.delete(draftKey(queue, e));
    }
}
