// @ts-check
// "Tentar de novo com recado" (orq item 145): the rules of a note, without the DOM. A note is
// text a person sends with a `retry`. The note, its drafts and the notes already sent live in
// memory only, until orq item 149 says what became of one: never in storage, never in the log.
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
/** @typedef {{ open: OpenNote | null, drafts: Map<string, string>, sent: SentNote[] }} NoteState */

/** @returns {NoteState} */
export const emptyNotes = () => ({ open: null, drafts: new Map(), sent: [] });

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
 * Nothing here says the session got it: no document does before orq item 149.
 * @param {SentNote} m @param {unknown} pending
 * @returns {{ is: 'sent' | 'kept' | 'stopped', entry: Pe | null }}
 */
export function noteNow(m, pending) {
  const entry = pending === m.before ? null : entriesOf(pending).find((e) => sameItem(m, e)) || null;
  return { is: !entry ? 'sent' : entry.id === m.id ? 'kept' : 'stopped', entry };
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
    const st = arr(/** @type {any} */ (obj(/** @type {object} */ (status))).entries)
      .map((e) => /** @type {Record<string, unknown>} */ (obj(e)))
      .find((e) => e.project === m.project && e.item === m.item);
    return !(st && st.state === 'done');
  });
}
