// @ts-check
// "Tentar de novo com recado" on Precisa de você (orq item 145; Victor approved the screen on
// 2026-12-16): the box to write a note, its result when it did not go through, the notes already
// sent, and what an entry that came back says of its note. What became of a message comes from
// orq status (`message`, orq item 149; approved on 2026-12-17). Without it, a note is "sent",
// never "delivered".
import { html, raw } from '../html.js';
import { arr, obj, actionCode } from '../contract.js';
import { cmd, itemOf, titleOf, nameOf, quote, inScope } from '../ui.js';
import { pendingPasses } from '../filters.js';
import { MASKED, NOTE_BYTES, cutShort, draftKey, messageOf, noteNow, noteReady, noteSize, onItsWay, statusEntry, takesNote, told } from '../notes.js';
import { outcomeCard } from './errors.js';

/** @typedef {import('../ui.js').Ctx} Ctx */
/** @typedef {import('../notes.js').Pe} Pe */
/** @typedef {import('../notes.js').SentNote} SentNote */
/** @typedef {import('../notes.js').Message} Message */
/** @typedef {import('../notes.js').StatusEntry} StatusEntry */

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
    <p class="small mt4 mb0" id="notemask" ${o.text.includes(MASKED) ? '' : 'hidden'}><b>${i.t('note.attention')}</b> ${i.t('note.warn_masked')}</p>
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

/** The person's note, as sent. @param {Ctx} c @param {{ at: string, text: string }} m */
const said = (c, m) =>
  html`<div class="said mt6" data-said>
    <span class="small muted">${c.i.t('note.said', { at: c.i.time(m.at) })}</span>
    <div class="pre">${m.text}</div>
  </div>`;

/** The button that opens the box with the last note's text. @param {Ctx} c @param {Pe} pe */
const reuse = (c, pe) =>
  c.notes && takesNote(pe) && !openOn(c, pe) && !(c.answer && c.answer.session)
    ? html`<button class="btn sm mt4" data-act="note-reuse" data-v="${pe.id}" data-key="note-reuse-${pe.id}">${c.i.t('note.reuse')}</button>`
    : '';

/** What an entry that came back says of the message before: by orq status, else by what this app sent. @param {Ctx} c @param {Pe} pe */
export function noteAfter(c, pe) {
  const { i } = c;
  for (const m of sentOf(c)) {
    const now = noteNow(m, c.pending);
    if (!now.entry || now.entry.id !== pe.id || told(m, c.status)) continue;
    // The merge it waits for is not a stop: only the note is shown.
    const what = now.is === 'kept' ? i.t('note.kept') : actionCode(pe.action) === 'merge' ? '' : i.t('note.stopped');
    return html`<div data-note-after="${now.is}">${said(c, m)} ${what ? html`<p class="small mt4 mb0">${what}</p>` : ''} ${reuse(c, pe)}</div>`;
  }
  const m = messageOf(statusEntry(c.status, pe));
  if (!m || m.state === 'queued' || m.state === 'working') return '';
  return html`<div data-fate="${m.state}">
    ${saidBy(c, m)} ${fate(c, pe, m).map((x) => html`<p class="small mt4 mb0">${x}</p>`)} ${m.note == null ? '' : reuse(c, pe)}
  </div>`;
}

/** The phase and the attempt that carried a message. @param {Ctx} c @param {Message} m */
const tryOf = (c, m) => c.i.t('note.try', { phase: c.i.label('phase', m.phase), n: c.i.num(m.attempt) });

/** The message as orq status has it: masked, or a plain retry. @param {Ctx} c @param {Message} m */
const saidBy = (c, m) =>
  m.note == null
    ? html`<div class="said mt6" data-said><span class="small muted">${c.i.t('note.said_plain', { at: c.i.time(m.at) })}</span></div>`
    : html`${said(c, { at: m.at, text: m.note })}${m.note.includes(MASKED) ? html`<p class="small muted mt4 mb0" data-masked>${c.i.t('note.masked')}</p>` : ''}`;

/** The results that have a sentence, with a note and without. */
const FATE = ['ok', 'refused', 'failed', 'wrong_test', 'interrupted'];

/**
 * What became of the message, on the card of an entry that waits again. `ok` speaks of the
 * attempt, not of the item. @param {Ctx} c @param {Pe} pe @param {Message} m @returns {string[]}
 */
function fate(c, pe, m) {
  const { i } = c;
  const noted = m.note != null;
  const kind = noted ? '' : '_plain';
  const merge = actionCode(pe.action) === 'merge';
  const stopped = !merge && !pe.merged;
  if (m.state === 'not_delivered') {
    if (merge && noted) return [i.t('note.fate_merge')];
    const see = stopped && arr(pe.refusal).length > 0;
    const out = [i.t('note.fate_none' + kind) + (see ? ' ' + i.t('note.fate_see' + kind) : '')];
    // The same id: no session started since, so orq still has the note, unless the item was held.
    if (noted && stopped && m.id === pe.id) {
      if (pe.held) out.push(i.t('note.kept_held'));
      else
        out.push(
          i.t(obj(pe.command).text ? 'note.kept_command' : 'note.kept_only') +
            ' ' +
            i.t('note.kept_drop') +
            (actionCode(pe.action) === 'pr_stage' ? ' ' + i.t('note.kept_pr') : ''),
        );
    }
    return out;
  }
  if (m.result == null) return [i.t('note.fate_no_session')];
  const known = FATE.includes(String(m.result));
  return [
    i.t('fate.' + (known ? m.result : 'ended') + kind, { try: tryOf(c, m) }) +
      (m.result === 'ok' && stopped ? ' ' + i.t('note.fate_then') : '') +
      (m.result === 'failed' && noted ? ' ' + i.t('note.fate_unread') : ''),
  ];
}

/** Entries of a pending no read replaced since their note went: they are in "Respondidas", not in a group. @param {Ctx} c @param {Pe} pe */
export const justSent = (c, pe) => sentOf(c).some((m) => m.before === c.pending && m.id === pe.id);

/** Whether the project chosen and the search show this item. @param {Ctx} c @param {{ id?: unknown, project?: any, item?: any }} x */
const shown = (c, x) => inScope(c.scope, x.project) && (!c.filter || pendingPasses(c.filter, c.status, /** @type {Pe} */ (x)));

/** The notes this app sent whose item is not back on the list, while orq status does not speak of them. @param {Ctx} c */
const inFlight = (c) =>
  sentOf(c).filter((m) => noteNow(m, c.pending).is === 'sent' && !told(m, c.status) && shown(c, { id: m.id, project: m.project, item: m.item }));

/**
 * The status entries `test` picks that no card of pending shows: a pending entry is never hidden
 * by a message, so the two documents, read apart, never give one item two cards.
 * @param {Ctx} c @param {(e: StatusEntry) => boolean} test
 */
const byStatus = (c, test) =>
  arr(obj(c.status).entries)
    .map((e) => /** @type {StatusEntry} */ (obj(e)))
    .filter(
      (e) =>
        test(e) &&
        shown(c, { id: obj(messageOf(e)).id, project: e.project, item: e.item }) &&
        !arr(c.pending.entries)
          .map(obj)
          .some((p) => p.project === e.project && p.item === e.item && !justSent(c, p)) &&
        // A note newer than this status: its own card says it was sent.
        !inFlight(c).some((m) => m.project === e.project && m.item === e.item),
    );

/** How many cards "Respondidas" has. @param {Ctx} c */
export const sentCount = (c) => inFlight(c).length + byStatus(c, onItsWay).length;
/** The items "Interrompidas depois da sua resposta" has. @param {Ctx} c */
export const cutShown = (c) => byStatus(c, cutShort);

/** Where the item is, by its status entry alone. @param {Ctx} c @param {StatusEntry | null} e */
function itemNow(c, e) {
  const { i } = c;
  if (!e) return '';
  if (e.state === 'running') {
    const step = itemOf(c.status, e.project, e.item).step;
    return typeof step === 'string' ? i.t('note.now_running_step', { step: i.label('step', step) }) : i.t('note.now_running');
  }
  if (e.state === 'can_start') return i.t('note.now_can_start');
  if (e.reason === 'not_in_now') return i.t('note.now_not_in_now');
  const state = i.label('state', e.state);
  return e.reason ? i.t('note.now_state_reason', { state, reason: i.label('reason', e.reason) }) : i.t('note.now_state', { state });
}

/** The state of a message on its way. `queued` promises no start: the item's own state goes beside it. @param {Ctx} c @param {StatusEntry} e @param {Message} m */
function wayText(c, e, m) {
  const { i } = c;
  const kind = m.note == null ? '_plain' : '';
  if (m.state === 'queued') return i.t('note.queued' + kind) + ' ' + itemNow(c, e);
  const l = /** @type {{ used?: unknown, allowed?: unknown }} */ (obj(obj(obj(c.status).limits).sessions));
  const full = typeof l.used === 'number' && typeof l.allowed === 'number' && l.used >= l.allowed;
  return i.t('note.working' + kind, { try: tryOf(c, m) }) + (full ? ' ' + i.t('note.slots_full') : '');
}

/** A card of "Respondidas" or of the interrupted ones. @param {Ctx} c @param {{ id: unknown, project: any, item: any }} of @param {'sent' | 'cut'} kind @param {unknown} state @param {unknown} body */
function itemCard(c, of, kind, state, body) {
  const it = itemOf(c.status, of.project, of.item);
  const title = titleOf(it);
  return html`<div class="card pend mb8" ${raw(kind === 'sent' ? 'data-sent' : 'data-cut')}="${of.id}" data-key="${kind}-${of.id}" tabindex="-1">
    <div><b class="mono">${nameOf(c, of)}</b>${title ? html` - <b>${title}</b>` : ''}</div>
    <p class="mt4 mb0" data-state>${state}</p>
    ${body}
    ${
      obj(it).id
        ? html`<div class="row mt6">
            <button class="btn sm" data-act="detail" data-v="${of.project + '/' + of.item}" data-key="open-${of.id}">${c.i.t('inbox.open_item')}</button>
          </div>`
        : ''
    }
  </div>`;
}

/** "Respondidas": the messages on their way, by orq status, and the notes it does not know yet. @param {Ctx} c */
export function sentSection(c) {
  const { i } = c;
  const mine = inFlight(c);
  const way = byStatus(c, onItsWay);
  if (!mine.length && !way.length) return '';
  // Only a note orq status never speaks of is gone when the app closes.
  const knows = arr(obj(c.status).entries).some((e) => 'message' in obj(e));
  return html`<section data-group="sent">
    <h2>${i.t('note.sent_title', { n: mine.length + way.length })}</h2>
    <p class="small muted">${i.t('note.sent_tip')}${knows ? '' : ' ' + i.t('note.sent_tip_memory')}</p>
    ${way.map((e) => {
      const m = /** @type {Message} */ (messageOf(e));
      return itemCard(c, { id: m.id, project: e.project, item: e.item }, 'sent', wayText(c, e, m), saidBy(c, m));
    })}
    ${mine.map((m) => itemCard(c, m, 'sent', i.t('note.sent') + ' ' + (c.status !== m.beforeStatus ? itemNow(c, statusEntry(c.status, m)) : ''), said(c, m)))}
  </section>`;
}

/** The item's log, as shipmaster names it: `<file>.orq/logs/<project>-<item>.log`. @param {Ctx} c @param {StatusEntry} e */
function logOf(c, e) {
  const file = obj(c.status).file;
  if (typeof file !== 'string') return '';
  const sep = file.includes('\\') && !file.includes('/') ? '\\' : '/';
  return file + '.orq' + sep + 'logs' + sep + e.project + '-' + e.item + '.log';
}

/**
 * "Interrompidas depois da sua resposta": pending does not list them, and no one else would say
 * it. The message is kept, so nothing here offers to send it again. @param {Ctx} c
 */
export function cutSection(c) {
  const { i } = c;
  const list = cutShown(c);
  if (!list.length) return '';
  return html`<section data-group="cut">
    <h2>${i.t('note.cut_title', { n: list.length })}</h2>
    <p class="small muted">${i.t('note.cut_tip')}</p>
    ${list.map((e) => {
      const m = /** @type {Message} */ (messageOf(e));
      const kind = m.note == null ? '_plain' : '';
      const can = e.state === 'can_start';
      const log = logOf(c, e);
      const todo = can
        ? html`<p class="small mt4 mb0" data-todo><b>${i.t('inbox.todo')}</b> ${i.t('note.cut_do')} ${i.t('note.cut_kept' + kind)}</p>
            <details class="small mt4" data-key="cut-more-${m.id}">
              <summary>${i.t('note.cut_more')}</summary>
              <div class="mt4">${i.t('note.cut_why')}</div>
              ${log ? html`<div class="mono break mt4" data-log>${log}</div>` : ''}
            </details>`
        : '';
      return itemCard(
        c,
        { id: m.id, project: e.project, item: e.item },
        'cut',
        i.t('note.cut' + kind, { try: tryOf(c, m) }) + (can ? '' : ' ' + itemNow(c, e)),
        html`${todo}${saidBy(c, m)}`,
      );
    })}
  </section>`;
}
