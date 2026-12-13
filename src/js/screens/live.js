// @ts-check
// The "Ao vivo" section of a card's panel (orq watch, orq item 117): the live indicator, the
// session tabs, and the events with their gaps. The state and its rules are watch.js; app.js
// reads every WATCH_POLL_MS while the panel is open, follows the end of the list and says state
// changes in the polite live region (`liveSay`).
import { html } from '../html.js';
import { src } from '../ui.js';
import { sessions, sessState, isGap, toolEnd, gapRows, WATCH_SHOW, WATCH_TABS } from '../watch.js';

/** @typedef {import('../i18n.js').I18n} I18n */
/** @typedef {import('../watch.js').WatchState} WatchState */
/** @typedef {import('../watch.js').Session} Session */
/** @typedef {import('../watch.js').WatchEvent} WatchEvent */

const END_CLS = /** @type {Record<string, string>} */ ({ ok: 'good', failed: 'crit', refused: 'crit', interrupted: 'warn' });

const roleName = (/** @type {I18n} */ i, /** @type {unknown} */ r) => i.label('watch_role', r);
const endName = (/** @type {I18n} */ i, /** @type {unknown} */ r) => i.label('watch_end', r);
const modelText = (/** @type {I18n} */ i, /** @type {string | null} */ m) => (m == null ? html`<span class="muted">${i.t('live.no_model')}</span>` : m);
const endBadge = (/** @type {I18n} */ i, /** @type {unknown} */ r) =>
  html`<span class="badge ${END_CLS[String(r)] || ''}" data-end="${r}">${endName(i, r)}</span>`;

/** A session's state, in words (its tab's hidden text). */
function stateText(/** @type {I18n} */ i, /** @type {WatchState} */ w, /** @type {Session} */ s) {
  const st = sessState(w, s);
  return st === 'ended' ? i.t('live.st_ended', { result: endName(i, s.end && s.end.result) }) : i.t(ST_KEY[st]);
}
/** The words of each state but `ended`. */
const ST_KEY = { running: 'live.st_running', dead: 'live.st_dead', confirming: 'live.st_confirming', lost: 'live.st_lost' };

/** A session's end, as a badge. */
function stateBadge(/** @type {I18n} */ i, /** @type {WatchState} */ w, /** @type {Session} */ s) {
  const st = sessState(w, s);
  if (st === 'ended') return endBadge(i, s.end && s.end.result);
  if (st === 'running') return html`<span class="badge info" data-sess-state="running">${i.t('live.st_running')}</span>`;
  if (st === 'dead') return html`<span class="badge crit" data-sess-state="dead">${i.t('live.st_dead')}</span>`;
  if (st === 'lost') return html`<span class="badge" data-sess-state="lost" title="${i.t('live.st_lost_tip')}">${i.t('live.st_lost')}</span>`;
  return html`<span class="badge warn" data-sess-state="confirming" title="${i.t('live.st_confirming_tip')}">${i.t('live.st_confirming')}</span>`;
}

/** One row of the list: an event, or a gap. @param {I18n} i @param {import('../watch.js').Held} h @param {boolean} all */
function row(i, h, all) {
  if (isGap(h)) {
    const from = h.after + 1,
      to = h.gap - 1;
    return html`<li class="wgap" role="note" data-gap="${h.gap}" title="${i.t('live.gap_tip')}">
      ${to > from ? i.t('live.gap', { from, to }) : i.t('live.gap_one', { from })}
    </li>`;
  }
  const e = h;
  const meta = html`<span class="wseq mono">#${e.seq}</span><time class="mono" datetime="${e.at}">${i.timeSec(e.at)}</time>`;
  const cut = e.truncated ? html` <span class="badge warn" data-cut title="${i.t('live.cut_tip')}">${i.t('live.cut')}</span>` : '';
  const role = roleName(i, e.role);
  if (e.kind === 'session_start' && all)
    return html`<li class="wev wstart" data-seq="${e.seq}" data-kind="session_start">
      ${meta}<span class="wbody"><b>${i.t('live.began', { role })}</b> · ${e.agent} · ${modelText(i, typeof e.model === 'string' ? e.model : null)}${cut}</span>
    </li>`;
  if (e.kind === 'session_end')
    return html`<li class="wev wend" data-seq="${e.seq}" data-kind="session_end">
      ${meta}<span class="wbody"><b>${i.t('live.ended', { role })}</b> ${endBadge(i, e.result)}${cut}</span>
    </li>`;
  const known = i.has('watch_kind.' + e.kind);
  const tool = e.kind === 'tool' ? toolEnd(e.summary) : null;
  const sum = tool
    ? html`${tool.head} <span class="badge ${tool.end === 'ok' ? 'good' : 'crit'}" data-tool-end="${tool.end}">${endName(i, tool.end)}</span>`
    : e.summary;
  const text =
    typeof e.text === 'string' && (e.text !== e.summary || e.truncated)
      ? html`<details data-key="${'wtext-' + e.seq}">
          <summary class="small" data-key="${'wtext-s-' + e.seq}">${i.t('live.text')}</summary>
          <pre class="wtext">${e.text}</pre>
        </details>`
      : '';
  return html`<li class="wev k-${known ? e.kind : 'other'}${tool ? (tool.end === 'ok' ? ' tok' : ' tfail') : ''}" data-seq="${e.seq}" data-kind="${e.kind}">
    ${meta}<span class="wbody"
      ><span class="wkind">${i.label('watch_kind', e.kind)}</span>${all ? html`<span class="wrole">${role}</span>` : ''}<span class="wsum">${sum}</span
      >${cut}${text}</span
    >
  </li>`;
}

/**
 * What the polite live region says about this item now: only the state (who runs, which
 * stopped), never each event. app.js writes it only when it changes.
 * @param {I18n} i @param {WatchState} w @param {string} id
 */
export function liveSay(i, w, id) {
  if (w.phase !== 'ok') return '';
  const sess = sessions(w.held, w.live);
  const running = sess.filter((s) => sessState(w, s) === 'running').map((s) => roleName(i, s.role));
  const stopped = sess.filter((s) => sessState(w, s) === 'dead').map((s) => roleName(i, s.role));
  const head =
    w.live && running.length ? i.t('live.say_on', { id, list: i.list(running) }) : w.live ? i.t('live.say_idle', { id }) : i.t('live.say_off', { id });
  return stopped.length ? head + ' ' + i.t('live.say_dead', { list: i.list(stopped) }) : head;
}

/**
 * The section. `w` is the panel's state for this item, or null before app.js made one.
 * @param {I18n} i @param {WatchState | null} w
 */
export function liveSection(i, w) {
  const head = html`<div class="row">
    <h2 id="watch-h" class="grow m0">${i.t('live.title')}</h2>
    ${src(i, 'orq watch --json')}
  </div>`;
  const wrap = (/** @type {unknown} */ body) =>
    html`<section class="watch" id="watch-sec" tabindex="-1" data-key="watch-sec" aria-labelledby="watch-h" data-watch="${w ? w.phase : 'loading'}">
      ${head}${body}
    </section>`;
  if (!w || w.phase === 'loading') return wrap(html`<p class="small muted" data-loading>${i.t('live.reading')}</p>`);
  if (w.phase === 'unsupported')
    return wrap(
      html`<div class="wempty" data-empty="unsupported">
        <b>${i.t('live.unsupported')}</b>
        <p class="small muted m0">${i.t('live.unsupported_hint')}</p>
      </div>`,
    );
  const errText = w.err ? String(w.err.text || w.err.detail || (w.err.refusal && w.err.refusal.what) || w.err.kind || '') : '';
  if (w.phase === 'error')
    return wrap(
      html`<div class="wempty" data-empty="failed">
        <b>${i.t('live.failed')}</b>
        ${errText ? html`<p class="small muted mono m0" lang="en">${errText}</p>` : ''}
      </div>`,
    );
  const sess = sessions(w.held, w.live);
  const running = sess.filter((s) => sessState(w, s) === 'running');
  const ind =
    w.live && running.length
      ? html`<span class="live on" data-live="on"><i aria-hidden="true"></i>${i.t('live.on')}</span
          ><span class="small muted">${i.t('live.on_hint', { list: i.list(running.map((s) => roleName(i, s.role) + ' (' + s.agent + ')')) })}</span>`
      : w.live
        ? html`<span class="live idle" data-live="idle"><i aria-hidden="true"></i>${i.t('live.idle')}</span
            ><span class="small muted">${i.t('live.idle_hint')}</span>`
        : html`<span class="live off" data-live="off"><i aria-hidden="true"></i>${i.t('live.off')}</span
            ><span class="small muted">${i.t('live.off_hint')}</span>`;
  const stale = w.err ? html`<p class="small warn-text m0" data-stale-watch>${i.t('live.stale')}</p>` : '';
  if (!w.held.length)
    return wrap(
      html`<div class="row mt8 wstatus">${ind}</div>
        ${stale}
        <div class="wempty" data-empty="${w.live ? 'started' : 'none'}">
          <b>${w.live ? i.t('live.started') : i.t('live.none')}</b>
          <p class="small muted m0">${w.live ? i.t('live.started_hint') : i.t('live.none_hint')}</p>
        </div>`,
    );
  const shown = sess.slice(-WATCH_TABS);
  const sel = w.sess === 'all' ? null : sess.find((s) => s.id === w.sess) || null;
  const tabs = html`<div class="row mt8">
    <span class="seg wsess" role="group" aria-label="${i.t('live.sessions')}"
      ><button class="${sel ? '' : 'on'}" data-act="watch-sess" data-v="all" data-key="wsess-all" aria-pressed="${sel ? 'false' : 'true'}">
        ${i.t('live.all')}</button
      >${shown.map(
        (s) =>
          html`<button
            class="${sel === s ? 'on' : ''}"
            data-act="watch-sess"
            data-v="${s.id}"
            data-key="${'wsess-' + s.id}"
            aria-pressed="${sel === s ? 'true' : 'false'}"
            title="${roleName(i, s.role) + ' · ' + s.agent + ' · ' + (s.model == null ? i.t('live.no_model') : s.model)}"
          >
            ${roleName(i, s.role)} <span class="sdot ${sessState(w, s)}" aria-hidden="true"></span><span class="sr-only">, ${stateText(i, w, s)}</span>
          </button>`,
      )}</span
    >
    <span class="small muted">${sess.length > WATCH_TABS ? i.t('live.last_tabs', { k: WATCH_TABS, n: sess.length }) : i.t('live.kept_tabs')}</span>
  </div>`;
  let header = html``;
  let note = html``;
  if (sel) {
    const st = sessState(w, sel);
    const d = (/** @type {string} */ k, /** @type {unknown} */ v) =>
      html`<div class="drow">
        <dt>${i.t(k)}</dt>
        <dd>${v}</dd>
      </div>`;
    header = html`<dl class="dlist wsh" data-session="${sel.id}">
      ${d('live.phase', roleName(i, sel.role))}${d('live.agent', sel.agent)}${d('live.model', modelText(i, sel.model))}
      ${d('live.start', sel.start ? '#' + sel.start.seq + ' · ' + i.timeSec(sel.start.at) : html`<span class="muted">${i.t('live.start_dropped')}</span>`)}
      ${d('live.end', html`${stateBadge(i, w, sel)}${sel.end ? html` <span class="small muted">#${sel.end.seq} · ${i.timeSec(sel.end.at)}</span>` : ''}`)}
    </dl>`;
    if (sel.agent === 'codex' && sel.events.every((x) => x.kind === 'session_start' || x.kind === 'session_end'))
      note = html`<p class="small muted">${i.t('live.codex')}</p>`;
    if (st === 'dead')
      note = html`${note}
        <div class="attention wdeadmsg" data-dead>
          <b>${i.t('live.dead')}</b> <span class="small">${sel.superseded ? i.t('live.dead_by', { role: roleName(i, sel.by) }) : i.t('live.dead_reads')}</span>
        </div>`;
  }
  /** @type {import('../watch.js').Held[]} */
  let rows = sel ? sel.events : gapRows(w.held);
  const hidden = sel ? 0 : Math.max(0, rows.length - WATCH_SHOW);
  if (hidden) rows = rows.slice(hidden);
  const open = !sel ? sess.filter((s) => ['dead', 'confirming'].includes(sessState(w, s))) : [];
  const tail = open.map(
    (s) =>
      html`<li class="wdead" role="note" data-tail="${sessState(w, s)}">
        ${sessState(w, s) === 'dead' ? html`<b>${i.t('live.dead_row', { role: roleName(i, s.role) })}</b>` : i.t('live.confirm_row', { role: roleName(i, s.role) })}
      </li>`,
  );
  const conf = sel && sessState(w, sel) === 'confirming' ? html`<li class="wdead" role="note" data-tail="confirming">${i.t('live.confirm_one')}</li>` : '';
  const list = html`<div class="wlogwrap">
    <ol class="wlog" id="wlog" tabindex="0" data-key="watch-log" aria-label="${i.t('live.events')}">
      ${hidden ? html`<li class="wgap" data-hidden="${hidden}">${i.t('live.hidden', { n: hidden })}</li>` : ''}
      ${sel && !sel.start ? html`<li class="wgap">${i.t('live.start_gone')}</li>` : ''} ${rows.map((h) => row(i, h, !sel))}${tail}${conf}
    </ol>
    <button class="btn sm wendbtn" id="wend" data-act="watch-end" data-key="watch-end" ${w.follow ? 'hidden' : ''}>
      ${w.unseen ? i.t('live.to_end_n', { n: w.unseen }) : i.t('live.to_end')}
    </button>
  </div>`;
  return wrap(
    html`<div class="row mt8 wstatus">${ind}</div>
      ${stale}${tabs}${header}${note}${list}`,
  );
}
