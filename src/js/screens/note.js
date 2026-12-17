// @ts-check
// "Tentar de novo com recado" on Precisa de você (orq item 145; Victor approved the screen on
// 2026-12-16): the box to write a note, its result when it did not go through, the notes already
// sent, and what an entry that came back says of its note. A sent note is "sent", never
// "delivered": no document says whether a session got it before orq item 149.
import { html, raw } from '../html.js';
import { arr, obj, actionCode } from '../contract.js';
import { cmd, itemOf, titleOf, nameOf, quote, inScope } from '../ui.js';
import { pendingPasses } from '../filters.js';
import { NOTE_BYTES, draftKey, noteNow, noteReady, noteSize, takesNote } from '../notes.js';
import { outcomeCard } from './errors.js';

/** @typedef {import('../ui.js').Ctx} Ctx */
/** @typedef {import('../notes.js').Pe} Pe */
/** @typedef {import('../notes.js').SentNote} SentNote */

/** The command the app runs for a note; the text goes by standard input, not here. @param {string} file @param {string} id */
export const noteCommand = (file, id) => 'orq answer ' + quote(file) + ' ' + quote(id) + ' retry --note --json';

const queueOf = (/** @type {Ctx} */ c) => (c.answer ? c.answer.queue : '');
const fileOf = (/** @type {Ctx} */ c) => (typeof c.pending.file === 'string' ? c.pending.file : queueOf(c));
const sentOf = (/** @type {Ctx} */ c) => (c.notes ? c.notes.sent.filter((m) => m.queue === queueOf(c)) : []);

/** The box open on this entry, if any. @param {Ctx} c @param {Pe} pe */
export const openOn = (c, pe) => (c.notes && c.notes.open && c.notes.open.id === pe.id && c.notes.open.queue === queueOf(c) ? c.notes.open : null);

/** The button that opens the box, and the mark of a kept draft. @param {Ctx} c @param {Pe} pe */
export function noteButton(c, pe) {
  const { i } = c;
  if (!c.notes || !takesNote(pe) || openOn(c, pe)) return '';
  const st = c.answer;
  const off = !!(st && (st.session || st.locked || (st.ask && st.ask.phase === 'busy')));
  return html`<button
      class="btn sm primary"
      data-act="note-open"
      data-v="${pe.id}"
      data-key="note-open-${pe.id}"
      ${off ? 'disabled' : ''}
      title="${st && st.session ? i.t('answer_reason.in_session') : ''}"
    >
      ${i.t('note.open')}</button
    >${c.notes.drafts.has(draftKey(queueOf(c), pe)) ? html`<span class="badge" data-draft>${i.t('note.draft')}</span>` : ''}`;
}

/** The result of a note that did not go through, or may have. @param {Ctx} c @param {string} id */
export function noteResult(c, id) {
  const { i } = c;
  const last = c.answer && c.answer.last;
  if (!last || !last.note || last.id !== id) return '';
  const out = /** @type {{ kind?: unknown }} */ (obj(/** @type {Record<string, unknown>} */ (last.out)));
  const uncertain = out.kind === 'uncertain';
  return html`<div class="mt6" data-answer-result="${id}" data-note-result="${uncertain ? 'uncertain' : 'not_sent'}" data-key="note-result" tabindex="-1">
    <p class="small m0"><b>${i.t(uncertain ? 'note.uncertain' : 'note.not_sent')}</b> ${i.t(uncertain ? 'note.uncertain_do' : 'note.still_here')}</p>
    ${outcomeCard(i, cmd(c, noteCommand(fileOf(c), id)), last.out)}
    ${last.reread === 'ok' ? '' : html`<p class="small muted mt4" data-reread="${last.reread}">${i.t(last.reread === 'reading' ? 'answer.reread_reading' : 'answer.reread_failed')}</p>`}
  </div>`;
}

/**
 * The box. The textarea is drawn empty: app.js writes the typed text into it, so typing never
 * changes the markup and a redraw never takes the caret.
 * @param {Ctx} c @param {Pe} pe
 */
export function noteBox(c, pe) {
  const { i } = c;
  const o = openOn(c, pe);
  if (!o) return '';
  const st = c.answer;
  const busy = !!(st && st.ask && st.ask.phase === 'busy');
  const locked = !!(st && st.locked);
  // The entry may have stopped taking notes since the box opened: the text stays, the send is off.
  const takes = takesNote(pe);
  const pr = actionCode(pe.action) === 'pr_stage';
  const warn = [
    ...(pe.list && pe.list !== 'now' ? [i.t('note.warn_not_now')] : []),
    ...(pr ? [i.t('note.warn_pr')] : []),
    ...(takes ? [] : [i.t('note.warn_gone')]),
  ];
  return html`<div class="card confirm mt6" role="group" aria-label="${i.t('note.open')}" data-note="${pe.id}">
    <textarea
      id="notetext"
      data-key="note-text-${pe.id}"
      rows="4"
      aria-label="${i.t('note.label')}"
      aria-describedby="notesize"
      placeholder="${i.t('note.placeholder')}"
      ${busy ? 'readonly' : ''}
    ></textarea>
    <div class="small mt4" id="notesize" role="status">${noteSize(i, o.text)}</div>
    <p class="small muted mt4 mb0">${i.t(pr ? 'note.what_pr' : 'note.what')} ${i.t('note.final')}</p>
    ${warn.map((w) => html`<p class="small mt4 mb0" data-warn><b>${i.t('note.attention')}</b> ${w}</p>`)}
    <details class="small mt4" data-key="note-cmd">
      <summary>${i.t('note.command')}</summary>
      <code class="mono break" data-note-command>${cmd(c, noteCommand(fileOf(c), String(pe.id)))}</code>
      <div class="muted">${i.t('note.stdin')}</div>
    </details>
    ${noteResult(c, String(pe.id))}
    <div class="row mt6">
      <button class="btn sm" data-act="note-cancel" data-key="note-cancel" ${busy ? 'disabled' : ''}>${i.t('answer.cancel')}</button
      ><button
        class="btn sm primary"
        id="notesend"
        data-act="note-send"
        data-key="note-send"
        data-off="${busy || locked || !takes ? 'yes' : ''}"
        ${busy || locked || !takes || !noteReady(o.text) ? 'disabled' : ''}
        ${busy ? raw('aria-busy="true"') : ''}
      >
        ${i.t(busy ? 'note.sending' : 'note.send', { max: i.num(NOTE_BYTES) })}</button
      ><button class="btn sm" data-act="note-ask" data-v="${pe.id}" data-key="note-ask">${i.t('note.copy_instead')}</button>
    </div>
    ${locked && !(st && st.last) ? html`<p class="small muted mt4 mb0" data-locked>${i.t('answer.locked')}</p>` : ''}
  </div>`;
}

/** The box's entry left the list while the person wrote (or while the note was sent): the text stays. @param {Ctx} c */
export function lostNote(c) {
  const { i } = c;
  const o = c.notes && c.notes.open;
  if (!o || o.queue !== queueOf(c) || arr(c.pending.entries).some((e) => obj(e).id === o.id)) return '';
  return html`<div class="card mb8" data-note-lost="${o.id}">
    <b>${i.t('note.lost')}</b> <span class="mono small">${o.id}</span>
    ${noteResult(c, o.id)} ${o.text.trim() ? html`<pre class="pre mt6" data-note-text>${o.text}</pre>` : ''}
    <div class="row mt6">
      ${o.text.trim() ? html`<button class="btn sm" data-act="copy" data-v="${o.text}" data-key="note-copy">${i.t('note.copy_text')}</button>` : ''}
      <button class="btn sm" data-act="note-close" data-key="note-close">${i.t('answer.dismiss')}</button>
    </div>
  </div>`;
}

/** The person's note, as sent. @param {Ctx} c @param {SentNote} m */
const said = (c, m) =>
  html`<div class="said mt6" data-said>
    <span class="small muted">${c.i.t('note.said', { at: c.i.time(m.at) })}</span>
    <div class="pre">${m.text}</div>
  </div>`;

/** What an entry that came back says of the note sent before. @param {Ctx} c @param {Pe} pe */
export function noteAfter(c, pe) {
  const { i } = c;
  for (const m of sentOf(c)) {
    const now = noteNow(m, c.pending);
    if (!now.entry || now.entry.id !== pe.id) continue;
    // The merge it waits for is not a stop: only the note is shown.
    const what = now.is === 'kept' ? i.t('note.kept') : actionCode(pe.action) === 'merge' ? '' : i.t('note.stopped');
    return html`<div data-note-after="${now.is}">
      ${said(c, m)} ${what ? html`<p class="small mt4 mb0">${what}</p>` : ''}
      ${
        takesNote(pe) && !openOn(c, pe)
          ? html`<button class="btn sm mt4" data-act="note-reuse" data-v="${pe.id}" data-key="note-reuse-${pe.id}">${i.t('note.reuse')}</button>`
          : ''
      }
    </div>`;
  }
  return '';
}

/** Entries of a pending no read replaced since their note went: they are in "Respondidas", not in a group. @param {Ctx} c @param {Pe} pe */
export const justSent = (c, pe) => sentOf(c).some((m) => m.before === c.pending && m.id === pe.id);

/** The notes whose item is not back on the list. @param {Ctx} c */
export const inFlight = (c) =>
  sentOf(c).filter(
    (m) =>
      noteNow(m, c.pending).is === 'sent' &&
      inScope(c.scope, m.project) &&
      (!c.filter || pendingPasses(c.filter, c.status, /** @type {Pe} */ ({ id: m.id, project: m.project, item: m.item }))),
  );

/** Where the item is, by orq status alone. @param {Ctx} c @param {SentNote} m */
function itemNow(c, m) {
  const { i } = c;
  const e =
    c.status && c.status !== m.beforeStatus
      ? arr(c.status.entries)
          .map(obj)
          .find((x) => x.project === m.project && x.item === m.item)
      : null;
  if (!e) return '';
  if (e.state === 'running') {
    const step = itemOf(c.status, m.project, m.item).step;
    return typeof step === 'string' ? i.t('note.now_running_step', { step: i.label('step', step) }) : i.t('note.now_running');
  }
  if (e.state === 'can_start') return i.t('note.now_can_start');
  if (e.reason === 'not_in_now') return i.t('note.now_not_in_now');
  const state = i.label('state', e.state);
  return e.reason ? i.t('note.now_state_reason', { state, reason: i.label('reason', e.reason) }) : i.t('note.now_state', { state });
}

/** "Respondidas": the notes sent, until their item comes back or is done. @param {Ctx} c */
export function sentSection(c) {
  const { i } = c;
  const list = inFlight(c);
  if (!list.length) return '';
  return html`<section data-group="sent">
    <h2>${i.t('note.sent_title', { n: list.length })}</h2>
    <p class="small muted">${i.t('note.sent_tip')}</p>
    ${list.map((m) => {
      const it = itemOf(c.status, m.project, m.item);
      const title = titleOf(it);
      return html`<div class="card pend mb8" data-sent="${m.id}" data-key="sent-${m.id}" tabindex="-1">
        <div><b class="mono">${nameOf(c, m)}</b>${title ? html` - <b>${title}</b>` : ''}</div>
        <p class="mt4 mb0" data-state>${i.t('note.sent')} ${itemNow(c, m)}</p>
        ${said(c, m)}
        ${
          obj(it).id
            ? html`<div class="row mt6">
                <button class="btn sm" data-act="detail" data-v="${m.project + '/' + m.item}" data-key="open-${m.id}">${i.t('inbox.open_item')}</button>
              </div>`
            : ''
        }
      </div>`;
    })}
  </section>`;
}
