// @ts-check
// One scheduler for every orq read, so no two calls overlap (the backend refuses a second one
// anyway). Each queue change bumps a generation: a read that comes back for an older queue is
// dropped and the new queue is read at once. `status` and `pending` go first; reports run one
// project at a time, each published when it arrives, and a due queue read cuts in between them.
// Reports are cached per project path with the time of their last success.
import { arr, obj, docProblem } from './contract.js';

/**
 * @typedef {{ kind: string, doc?: any, [k: string]: any }} Outcome
 * @typedef {{ doc: any, at: number, err: Outcome | null, tried: number, name: string }} ReportSlot
 * @typedef {{
 *   queue: string, gen: number, busy: boolean,
 *   status: any, pending: any, at: { status: number, pending: number },
 *   err: { status: Outcome | null, pending: Outcome | null },
 *   reports: Map<string, ReportSlot>,
 * }} State
 */

/**
 * @param {{
 *   read: (sub: string, path: string) => Promise<Outcome>,
 *   now?: () => number,
 *   onChange?: (s: State) => void,
 *   pollMs?: number,
 *   reportMs?: number,
 * }} deps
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
  /** Projects to read again now, whatever their age (the reload button). */
  let forced = new Set();
  const changed = () => deps.onChange && deps.onChange(s);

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
      if (p) return { kind: 'bad_json', detail: p };
    }
    return out || { kind: 'spawn_failed', detail: 'no answer' };
  }

  function projects() {
    return arr(obj(s.status).projects)
      .map(obj)
      .filter((p) => typeof p.path === 'string' && p.path && !p.problem);
  }

  function dueReport() {
    if (!wantReports || !s.status) return null;
    const t = now();
    return (
      projects().find((p) => {
        const r = s.reports.get(p.path);
        return forced.has(p.path) || !r || t - r.tried >= reportMs;
      }) || null
    );
  }

  async function loop() {
    if (running) return;
    running = true;
    s.busy = true;
    changed();
    try {
      for (;;) {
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
        const out = await read('report', p.path);
        forced.delete(p.path);
        if (gen !== s.gen) continue;
        const slot = { doc: prev ? prev.doc : null, at: prev ? prev.at : 0, err: null, tried: now(), name: String(p.name) };
        if (out.kind === 'ok') {
          slot.doc = out.doc;
          slot.at = now();
        } else if (out.kind === 'busy') slot.tried = prev ? prev.tried : 0;
        else slot.err = out;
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
    /** Reports as screens read them: null until one arrived or failed. */
    reportList() {
      const list = [...s.reports.entries()].filter(([, r]) => r.doc || r.err);
      if (!list.length) return null;
      return list.filter(([, r]) => r.doc).map(([path, r]) => ({ project: r.name, path, doc: r.doc }));
    },
    reportErrors() {
      return [...s.reports.values()].filter((r) => r.err).map((r) => ({ project: r.name, err: r.err, at: r.at }));
    },
    pollMs,
  };
}
