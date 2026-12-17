// @ts-check
// One scheduler for every orq read, so no two calls overlap (the backend refuses a second one
// anyway). Each queue change bumps a generation: a read that comes back for an older queue is
// dropped and the new queue is read at once. `status` and `pending` go first; reports run one
// project at a time, each published when it arrives, and a due queue read cuts in between them.
// Reports are cached per project path with the time of their last success.
import { arr, obj, docProblem, isSelf } from './contract.js';

/**
 * The backend's answer (types/shapes.d.ts, tied to orq.rs by fixtures/outcomes.json). The
 * scheduler reads only `kind`, `doc` and a refusal's code, so tests may pass partial ones.
 * @typedef {import('../../types/shapes.js').Outcome | { kind: string, doc?: any, [k: string]: any }} Outcome
 * @typedef {{ doc: import('./docs.js').ReportDoc | null, at: number, err: Outcome | null, tried: number, name: string, noRuns?: boolean }} ReportSlot
 * @typedef {{
 *   queue: string, gen: number, busy: boolean,
 *   status: any, pending: any, at: { status: number, pending: number },
 *   err: { status: Outcome | null, pending: Outcome | null },
 *   reports: Map<string, ReportSlot>,
 * }} State
 */

/**
 * The project has no run yet: orq-error's journal_missing (orq item 082), or, from an orq
 * before 082, orq's own refusal whose first line starts with this (shipmaster-cli tests/report.rs,
 * missing_journal_refuses_without_creating_it).
 */
const NO_JOURNAL_BEFORE_082 = 'no attempt journal at ';
const noRunsYet = (/** @type {Outcome} */ out) =>
  out.kind === 'refused' &&
  !!out.refusal &&
  (out.refusal.code === 'journal_missing' ||
    (isSelf(out.refusal.by) && typeof out.refusal.what === 'string' && out.refusal.what.startsWith(NO_JOURNAL_BEFORE_082)));

/** An orq-report v1 with no items: what a project with no runs reads as. */
const emptyReport = () => /** @type {import('./docs.js').ReportDoc} */ ({ schema: 'orq-report', version: 1, items: [], not_measured: [] });

/**
 * @param {{
 *   read: (sub: string, path: string) => Promise<Outcome>,
 *   now?: () => number,
 *   onChange?: (s: State) => void,
 *   onBadDoc?: (sub: string, path: string, problem: string) => void,
 *   pollMs?: number,
 *   reportMs?: number,
 *   alsoReport?: () => string[],
 * }} deps
 * `alsoReport`: the projects whose report the open screen needs for one answer, when it is not
 * a screen of reports (each read holds the one call slot, so no more than those).
 */
export function createScheduler(deps) {
  const now = deps.now || (() => Date.now());
  const pollMs = deps.pollMs ?? 15000;
  const reportMs = deps.reportMs ?? 120000;
  /** @type {State} */
  const s = {
    queue: '',
    gen: 0,
    busy: false,
    status: null,
    pending: null,
    at: { status: 0, pending: 0 },
    err: { status: null, pending: null },
    reports: new Map(),
  };
  let queueDue = false,
    wantReports = false,
    running = false;
  /** The project path whose report is being read now, or ''. */
  let reading = '';
  /** Projects to read again now, whatever their age (the reload button). */
  let forced = new Set();
  const changed = () => deps.onChange && deps.onChange(s);
  /** A document orq gave that the contract refuses: the app logs it (orq said ok). */
  const onBadDoc = deps.onBadDoc || (() => {});

  /** A read whose document is checked here too; a wrong document is a bad_json outcome. */
  async function read(/** @type {'status' | 'pending' | 'report'} */ sub, /** @type {string} */ path) {
    let out;
    try {
      out = await deps.read(sub, path);
    } catch (e) {
      out = { kind: 'spawn_failed', detail: String(e) };
    }
    if (out && out.kind === 'ok') {
      const p = docProblem(sub, out.doc);
      if (p) {
        onBadDoc(sub, path, p);
        return { kind: 'bad_json', detail: p };
      }
    }
    return out || { kind: 'spawn_failed', detail: 'no answer' };
  }

  function projects() {
    return arr(obj(s.status).projects)
      .map(obj)
      .filter((p) => typeof p.path === 'string' && p.path && !p.problem);
  }

  function dueReport() {
    if (!s.status) return null;
    const t = now();
    const also = wantReports || !deps.alsoReport ? [] : deps.alsoReport();
    return (
      projects().find((p) => {
        const r = s.reports.get(p.path);
        if (wantReports) return forced.has(p.path) || !r || t - r.tried >= reportMs;
        if (!also.includes(String(p.name))) return false;
        // What is missing came with a newer status: a report older than it is read once more.
        return !r || t - r.tried >= reportMs || (!r.err && r.at < s.at.status && t - r.tried >= pollMs);
      }) || null
    );
  }

  /** The loop in flight: a second caller waits for it (it picks up what that caller asked for). */
  /** @type {Promise<void> | null} */
  let current = null;
  /** Something asked for a read while the loop ran: run once more before resolving. */
  let again = false;
  function loop() {
    if (current) {
      // The loop may be past its last check already: it runs once more for this caller.
      again = true;
      return current;
    }
    current = (async () => {
      do {
        again = false;
        await run();
      } while (again);
    })().finally(() => (current = null));
    return current;
  }

  async function run() {
    if (running) return;
    running = true;
    s.busy = true;
    changed();
    try {
      for (;;) {
        if (queueDue && !s.queue) queueDue = false; // no queue yet: nothing to read
        if (queueDue) {
          queueDue = false;
          const gen = s.gen,
            queue = s.queue;
          for (const sub of /** @type {const} */ (['status', 'pending'])) {
            const out = await read(sub, queue);
            if (gen !== s.gen) break; // the queue changed: drop, the new one is due already
            if (out.kind === 'ok') {
              s[sub] = out.doc;
              s.err[sub] = null;
              s.at[sub] = now();
              if (sub === 'status') {
                const keep = new Set(projects().map((p) => p.path));
                for (const k of [...s.reports.keys()]) if (!keep.has(k)) s.reports.delete(k);
              }
            } else if (out.kind === 'busy') {
              // Another call holds the backend's slot: try again on the next refresh.
              queueDue = true;
              return;
            } else {
              s.err[sub] = out;
            }
            changed();
          }
          continue;
        }
        const p = dueReport();
        if (!p) break;
        const gen = s.gen;
        const prev = s.reports.get(p.path);
        reading = p.path;
        changed();
        const out = await read('report', p.path).finally(() => (reading = ''));
        forced.delete(p.path);
        if (gen !== s.gen) continue;
        /** @type {ReportSlot} */
        const slot = {
          doc: prev ? prev.doc : null,
          at: prev ? prev.at : 0,
          err: null,
          tried: now(),
          name: String(p.name),
          // Kept with the document it describes: a later failed read keeps both.
          noRuns: prev ? prev.noRuns : false,
        };
        if (out.kind === 'ok') {
          slot.doc = out.doc;
          slot.at = now();
          slot.noRuns = false;
        } else if (out.kind === 'busy') slot.tried = prev ? prev.tried : 0;
        else if (noRunsYet(out)) {
          // orq 082: a project no `orq run` has written a journal for yet is a normal empty
          // state, not a failure: an empty report, marked so the screens can say so.
          slot.doc = emptyReport();
          slot.at = now();
          slot.noRuns = true;
        } else slot.err = out;
        s.reports.set(p.path, slot);
        changed();
        if (out.kind === 'busy') break;
      }
    } finally {
      running = false;
      s.busy = false;
      changed();
    }
  }

  return {
    state: s,
    /** Reads the queue now (a timer, the window coming back, the reload button). */
    refresh() {
      queueDue = true;
      return loop();
    },
    /** A screen that shows reports is open: read the due ones. `force` reads all again. */
    wantReports(/** @type {boolean} */ on, force = false) {
      wantReports = on;
      if (force) forced = new Set(projects().map((p) => p.path));
      return loop();
    },
    /** A new queue: everything of the old one goes, and reads already running are dropped. */
    setQueue(/** @type {string} */ q) {
      s.queue = q;
      s.gen++;
      s.status = s.pending = null;
      s.at = { status: 0, pending: 0 };
      s.err = { status: null, pending: null };
      s.reports.clear();
      forced = new Set();
      queueDue = true;
      return loop();
    },
    /**
     * The reports of the projects in `scope` ('all' or a project name), as screens read them.
     * Each project of the last good status is in one state: `reading` (now), `queued` (not read
     * yet), `ok` (has a document, maybe an older one) or `failed` (no document, an error).
     * `list` is null while no project in scope has a document and some are still to come, so a
     * screen shows "reading" and never a zero; `waiting` names the projects still to come when
     * some already arrived, so a partial view says it is partial. A queue with no project to
     * report on is ready and empty.
     * @param {string} scope
     */
    reportView(scope) {
      const mine = projects().filter((p) => scope === 'all' || p.name === scope);
      /** @type {{ project: string, path: string, doc: any }[]} */
      const list = [];
      /** @type {string[]} */
      const waiting = [];
      /** @type {Record<string, 'reading' | 'queued' | 'ok' | 'failed'>} */
      const state = {};
      /** Projects with no run yet (orq's journal_missing): their report is empty on purpose. */
      /** @type {string[]} */
      const noRuns = [];
      for (const p of mine) {
        const r = s.reports.get(p.path);
        const name = String(p.name);
        if (r && r.doc) {
          list.push({ project: name, path: p.path, doc: r.doc });
          state[name] = 'ok';
          if (r.noRuns) noRuns.push(name);
        } else if (r && r.err) state[name] = 'failed';
        else {
          state[name] = reading === p.path ? 'reading' : 'queued';
          waiting.push(name);
        }
      }
      const failed = Object.values(state).filter((x) => x === 'failed').length;
      return { list: list.length || failed || !waiting.length ? list : null, waiting, state, noRuns };
    },
    /** The failed reports in `scope`, with the time of the last good one. */
    reportErrors(scope = 'all') {
      return [...s.reports.values()].filter((r) => r.err && (scope === 'all' || r.name === scope)).map((r) => ({ project: r.name, err: r.err, at: r.at }));
    },
    pollMs,
  };
}
