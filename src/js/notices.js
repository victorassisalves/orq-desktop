// @ts-check
// Notices of new pending entries, as orq's own `orq queue --notify` decides them (orq item 070):
// every entry `orq pending` lists that is not held (an `orq answer … hold`) and whose action is
// not `merge` (a live merge wait has its own notice), once per id per queue while the app runs,
// never again even if it leaves the list and comes back (item 070 choice 5). The first good
// read of a queue (the app just opened, or the queue changed) only learns its ids: it notifies
// nothing.
import { arr, obj, actionCode } from './contract.js';

/**
 * @returns {{ see: (queue: string, doc: unknown) => Record<string, any>[] }}
 */
export function createNotices() {
  /** The ids already notified (or learned) per queue. */
  /** @type {Map<string, Set<string>>} */
  const seen = new Map();
  let current = /** @type {string | null} */ (null);
  return {
    /** The entries of this good pending read that get a notice. */
    see(queue, doc) {
      let ids = seen.get(queue);
      if (!ids) seen.set(queue, (ids = new Set()));
      const first = current !== queue;
      current = queue;
      /** @type {Record<string, any>[]} */
      const fresh = [];
      for (const e of arr(/** @type {any} */ (obj(/** @type {any} */ (doc))).entries).map(obj)) {
        const id = typeof e.id === 'string' ? e.id : '';
        if (!id || ids.has(id) || e.held === true || actionCode(e.action) === 'merge') continue;
        ids.add(id);
        if (!first) fresh.push(e);
      }
      return fresh;
    },
  };
}
