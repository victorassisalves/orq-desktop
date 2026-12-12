// @ts-check
// Types of orq's three v1 documents as the screens read them. They are not written here: they
// come from SHAPES in contract.js through types/shapes.d.ts, the same table docProblem checks
// every document against at run time. Keys SHAPES does not name exist and are ignored.

/**
 * @typedef {import('../../types/shapes.js').Doc<'status'>} StatusDoc
 * @typedef {import('../../types/shapes.js').Doc<'pending'>} PendingDoc
 * @typedef {import('../../types/shapes.js').Doc<'report'>} ReportDoc
 * @typedef {StatusDoc['projects'][number]} StatusProject
 * @typedef {StatusDoc['entries'][number]} StatusEntry
 * @typedef {PendingDoc['entries'][number]} PendingEntry
 * @typedef {ReportDoc['items'][number]} ReportItem
 * @typedef {StatusDoc['limits']['wip']} Limit
 * @typedef {NonNullable<StatusProject['items']>[number]} StatusItem
 * @typedef {NonNullable<StatusItem['card']>} Card
 * @typedef {NonNullable<StatusItem['item_lock']>} Lock
 * @typedef {ReportItem['attempts'][number]} Attempt
 * @typedef {ReportItem['total']} Total
 * @typedef {NonNullable<NonNullable<StatusDoc['slots']>['runners']>[number]} Slot
 * @typedef {NonNullable<StatusProject['items']>[number]['last_row']} LastRow
 * @typedef {{ merges?: number | null, reruns?: number | null, hand_repairs?: number | null } | null | undefined} OutsideActions
 */

export {};
