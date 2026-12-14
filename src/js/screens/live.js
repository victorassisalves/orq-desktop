// @ts-check
// The "Ao vivo" section of a card's panel (orq watch, orq item 117 as amended at orq 79953f1):
// the live indicator, the session tabs, and the events with their gaps. The state and its rules
// are watch.js; app.js reads every WATCH_POLL_MS while the panel is open, follows the end of the
// list and says state changes in the polite live region (`liveSay`). A session's state comes
// from orq's `sessions[]` only, and no state says the session died or failed without a result.
import { html } from '../html.js';
import { src } from '../ui.js';
import { sessionsOf, sessState, isGap, toolEnd, WATCH_TABS, WATCH_SHOW } from '../watch.js';

/** @typedef {import('../i18n.js').I18n} I18n */
/** @typedef {import('../watch.js').WatchState} WatchState */
/** @typedef {import('../watch.js').Known} Known */
/** @typedef {import('../watch.js').WatchEvent} WatchEvent */

const END_CLS = /** @type {Record<string, string>} */ ({ ok: 'good', failed: 'crit', refused: 'crit', interrupted: 'warn' });
/** Each shown state's words, tooltip and badge class: amber only while confirming, never red. */
const ST = /** @type {const} */ ({
  running: { key: 'live.st_running', tip: 'live.tip_running', cls: 'info' },
  unknown: { key: 'live.st_unknown', tip: 'live.tip_unknown', cls: '' },
  confirming: { key: 'live.st_confirming', tip: 'live.tip_confirming', cls: 'warn' },
  noresult: { key: 'live.st_noresult', tip: 'live.tip_noresult', cls: '' },
});

const roleName = (/** @type {I18n} */ i, /** @type {unknown} */ r) => i.label('watch_role', r);
const endName = (/** @type {I18n} */ i, /** @type {unknown} */ r) => i.label('watch_end', r);
const sessName = (/** @type {I18n} */ i, /** @type {Known} */ s) => i.t('live.session_name', { role: roleName(i, s.role), n: s.session });
const modelText = (/** @type {I18n} */ i, /** @type {string | null} */ m) => (m == null ? html`<span class="muted">${i.t('live.no_model')}</span>` : m);
const endBadge = (/** @type {I18n} */ i, /** @type {unknown} */ r) =>
  html`<span class="badge ${END_CLS[String(r)] || ''}" data-end="${r}">${endName(i, r)}</span>`;

/** A session's state, in words. */
function stateText(/** @type {I18n} */ i, /** @type {WatchState} */ w, /** @type {Known} */ s) {
  const st = sessState(w, s);
  if (st === 'ended') return s.result ? i.t('live.st_ended_with', { result: endName(i, s.result) }) : i.t('live.st_ended');
  return i.t(ST[st].key);
}

/** A session's state, as a badge. */
function stateBadge(/** @type {I18n} */ i, /** @type {WatchState} */ w, /** @type {Known} */ s) {
  const st = sessState(w, s);
  if (st === 'ended')
    return html`<span class="badge ${s.result ? END_CLS[s.result] || '' : ''}" data-sess-state="ended" title="${i.t('live.tip_ended')}"
      >${s.result ? endName(i, s.result) : i.t('live.st_ended')}</span
    >`;
  return html`<span class="badge ${ST[st].cls}" data-sess-state="${st}" title="${i.t(ST[st].tip)}">${i.t(ST[st].key)}</span>`;
}

/** "RED s1": the role and the session, as "Todas" shows them. */
const who = (/** @type {I18n} */ i, /** @type {WatchEvent} */ e) =>
  html`<b>${roleName(i, e.role)}</b> <span class="muted small" title="${i.t('live.session_n', { n: e.session })}">${i.t('live.s', { n: e.session })}</span>`;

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
  if (e.kind === 'session_start' && all)
    return html`<li class="wev wstart" data-seq="${e.seq}" data-session="${e.session}" data-kind="session_start">
      ${meta}<span class="wbody">${who(i, e)} ${i.t('live.began')} · ${e.agent} · ${modelText(i, typeof e.model === 'string' ? e.model : null)}${cut}</span>
    </li>`;
  if (e.kind === 'session_end')
    return html`<li class="wev wend" data-seq="${e.seq}" data-session="${e.session}" data-kind="session_end">
      ${meta}<span class="wbody">${who(i, e)} ${i.t('live.ended')} ${endBadge(i, e.result)}${cut}</span>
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
  return html`<li
    class="wev k-${known ? e.kind : 'other'}${tool ? (tool.end === 'ok' ? ' tok' : ' tfail') : ''}"
    data-seq="${e.seq}"
    data-session="${e.session}"
    data-kind="${e.kind}"
  >
    ${meta}<span class="wbody"
      ><span class="wkind">${i.label('watch_kind', e.kind)}</span>${
        all ? html`<span class="wrole">${roleName(i, e.role)} <span class="muted">${i.t('live.s', { n: e.session })}</span></span>` : ''
      }<span class="wsum">${sum}</span>${cut}${text}</span
    >
  </li>`;
}

/**
 * What the polite live region says about this item now: only the state (who runs, which ended
 * without a result), never each event. app.js writes it only when it changes.
 * @param {I18n} i @param {WatchState} w @param {string} id
 */
export function liveSay(i, w, id) {
  if (w.phase !== 'ok') return '';
  const sess = sessionsOf(w);
  const running = sess.filter((s) => sessState(w, s) === 'running').map((s) => roleName(i, s.role));
  const nores = sess.filter((s) => sessState(w, s) === 'noresult').map((s) => roleName(i, s.role));
  const head =
    w.live && running.length ? i.t('live.say_on', { id, list: i.list(running) }) : w.live ? i.t('live.say_idle', { id }) : i.t('live.say_off', { id });
  return nores.length ? head + ' ' + i.t('live.say_noresult', { list: i.list(nores) }) : head;
}

/**
 * The section. `w` is the panel's state for this item, or null before app.js made one.
 * @param {I18n} i @param {WatchState | null} w @param {string} bin the found binary (ui.js binOf)
 */
export function liveSection(i, w, bin = 'shipmaster') {
  const head = html`<div class="row">
    <h2 id="watch-h" class="grow m0">${i.t('live.title')}</h2>
    ${src(i, bin + ' watch --json')}
  </div>`;
  const again = html`<div class="row mt8">
    <button class="btn sm" data-act="watch-read" data-key="watch-read" title="${i.t('live.read_again_tip')}">${i.t('live.read_again')}</button>
  </div>`;
  const wrap = (/** @type {unknown} */ body, withAgain = true) =>
    html`<section class="watch" id="watch-sec" tabindex="-1" data-key="watch-sec" aria-labelledby="watch-h" data-watch="${w ? w.phase : 'loading'}">
      ${head}${body}${withAgain ? again : ''}
    </section>`;
  if (!w || w.phase === 'loading') return wrap(html`<p class="small muted" data-loading>${i.t('live.reading')}</p>`, false);
  if (w.phase === 'unsupported')
    return wrap(
      html`<div class="wempty" data-empty="unsupported">
        <b>${i.t('live.unsupported')}</b>
        <p class="small muted m0">${i.t('live.unsupported_hint')}</p>
      </div>`,
      false,
    );
  const errText = w.err ? String(w.err.text || w.err.detail || (w.err.refusal && w.err.refusal.what) || w.err.kind || '') : '';
  if (w.phase === 'error')
    return wrap(
      html`<div class="wempty" data-empty="failed">
        <b>${i.t('live.failed')}</b>
        ${errText ? html`<p class="small muted mono m0" lang="en">${errText}</p>` : ''}
      </div>`,
    );
  const sess = sessionsOf(w);
  const running = sess.filter((s) => sessState(w, s) === 'running');
  const ind =
    w.live && running.length
      ? html`<span class="live on" data-live="on"><i aria-hidden="true"></i>${i.t('live.on')}</span
          ><span class="small muted">${i.t('live.on_hint', { list: i.list(running.map((s) => roleName(i, s.role) + ' (' + s.agent + ')')) })}</span>`
      : w.live
        ? html`<span class="live idle" data-live="idle"><i aria-hidden="true"></i>${i.t('live.idle')}</span
            ><span class="small muted">${i.t('live.idle_hint')}</span>`
        : html`<span class="live off" data-live="off"><i aria-hidden="true"></i>${i.t('live.off')}</span
            ><span class="small muted">${sess.some((s) => sessState(w, s) === 'confirming') ? i.t('live.off_confirming') : i.t('live.off_hint')}</span>`;
  const stale = w.err ? html`<p class="small warn-text m0" data-stale-watch>${i.t('live.stale')}</p>` : '';
  if (!w.held.length && !sess.length)
    return wrap(
      html`<div class="row mt8 wstatus">${ind}</div>
        ${stale}
        <div class="wempty" data-empty="${w.live ? 'started' : 'none'}">
          <b>${w.live ? i.t('live.started') : i.t('live.none')}</b>
          <p class="small muted m0">${w.live ? i.t('live.started_hint') : i.t('live.none_hint')}</p>
        </div>`,
    );
  const shown = sess.slice(-WATCH_TABS);
  const sel = w.sess === 'all' ? null : sess.find((s) => String(s.session) === w.sess) || null;
  const listed = sess.filter((s) => !s.gone).length;
  const tabs = html`<div class="row mt8">
    <span class="seg wsess" role="group" aria-label="${i.t('live.sessions')}"
      ><button class="${sel ? '' : 'on'}" data-act="watch-sess" data-v="all" data-key="wsess-all" aria-pressed="${sel ? 'false' : 'true'}">
        ${i.t('live.all')}</button
      >${shown.map(
        (s) =>
          html`<button
            class="${sel === s ? 'on' : ''}"
            data-act="watch-sess"
            data-v="${s.session}"
            data-key="${'wsess-' + s.session}"
            aria-pressed="${sel === s ? 'true' : 'false'}"
            title="${sessName(i, s) + ' · ' + s.agent + ' · ' + (s.model == null ? i.t('live.no_model') : s.model) + ' · ' + stateText(i, w, s) + (s.gone ? ' · ' + i.t('live.gone') : '')}"
          >
            ${roleName(i, s.role)} <span class="muted">${s.session}</span>
            <span class="sdot ${sessState(w, s)}${s.gone ? ' gone' : ''}" aria-hidden="true"></span
            ><span class="sr-only">, ${i.t('live.session_n', { n: s.session })}, ${stateText(i, w, s)}</span>
          </button>`,
      )}</span
    >
    <span class="small muted"
      >${sess.length > shown.length ? i.t('live.last_tabs', { k: shown.length, n: sess.length }) : ''}${i.t('live.listed', { n: listed })}</span
    >
  </div>`;
  let header = html``;
  if (sel) {
    const st = sessState(w, sel);
    const mine = /** @type {WatchEvent[]} */ (w.held.filter((h) => !isGap(h) && h.session === sel.session));
    const start = mine.find((e) => e.kind === 'session_start');
    const end = mine.find((e) => e.kind === 'session_end');
    const d = (/** @type {string} */ k, /** @type {unknown} */ v) =>
      html`<div class="drow">
        <dt>${i.t(k)}</dt>
        <dd>${v}</dd>
      </div>`;
    header = html`<dl class="dlist wsh" data-session="${sel.session}">
      ${d('live.session', html`${sel.session} <span class="small muted mono">${sel.session + '-' + sel.role + '.jsonl'}</span>`)}
      ${d('live.phase', roleName(i, sel.role))}${d('live.agent', sel.agent)}${d('live.model', modelText(i, sel.model))}
      ${d('live.start', start ? '#' + start.seq + ' · ' + i.timeSec(start.at) : html`<span class="muted">${i.t('live.start_dropped')}</span>`)}
      ${d(
        'live.state',
        html`${stateBadge(i, w, sel)}${end ? html` <span class="small muted">#${end.seq} · ${i.timeSec(end.at)}</span>` : ''}${
          sel.gone ? html` <span class="small muted" data-gone>${i.t('live.gone_hint')}</span>` : ''
        }`,
      )}
    </dl>`;
    if (sel.agent === 'codex' && mine.every((e) => e.kind === 'session_start' || e.kind === 'session_end'))
      header = html`${header}
        <p class="small muted">${i.t('live.codex')}</p>`;
    if (st === 'ended' && sel.result === 'ok')
      header = html`${header}
        <p class="small muted" data-ok-note>${i.t('live.ok_note')}</p>`;
    if (st === 'noresult')
      header = html`${header}
        <div class="wempty wnoresult" data-noresult><b>${i.t('live.noresult')}</b> <span class="small">${i.t('live.tip_noresult')}</span></div>`;
  }
  // A chosen session: its events and every gap marker, each where it came.
  /** @type {import('../watch.js').Held[]} */
  let rows = sel ? w.held.filter((h) => isGap(h) || h.session === sel.session) : w.held;
  const hidden = sel ? 0 : Math.min(w.trimStart ?? Math.max(0, rows.length - WATCH_SHOW), rows.length);
  if (hidden) rows = rows.slice(hidden);
  const notes = (sel ? [sel] : sess).filter((s) => ['confirming', 'noresult'].includes(sessState(w, s)));
  const tail = notes.map((s) =>
    sessState(w, s) === 'noresult'
      ? html`<li class="wnote" role="note" data-tail="noresult">
          <b>${i.t('live.noresult_row', { name: sessName(i, s) })}</b> ${i.t('live.noresult_row_hint')}
        </li>`
      : html`<li class="wnote" role="note" data-tail="confirming">${i.t('live.confirm_row', { name: sessName(i, s) })}</li>`,
  );
  const list = html`<div class="wlogwrap">
    <ol class="wlog" id="wlog" tabindex="0" data-key="watch-log" aria-label="${i.t('live.events')}">
      ${hidden ? html`<li class="wgap" data-hidden="${hidden}">${i.t('live.hidden', { n: hidden })}</li>` : ''} ${rows.map((h) => row(i, h, !sel))}${tail}
    </ol>
    <button class="btn sm wendbtn" id="wend" data-act="watch-end" data-key="watch-end" ${w.follow ? 'hidden' : ''}>
      ${w.unseen ? i.t('live.to_end_n', { n: w.unseen }) : i.t('live.to_end')}
    </button>
  </div>`;
  return wrap(
    html`<div class="row mt8 wstatus">${ind}</div>
      ${stale}${tabs}${header}${list}`,
  );
}
