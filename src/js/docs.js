// @ts-check
// Types of orq's three v1 documents, as far as the screens read them (orq-status, orq-pending,
// orq-report). Types only: contract.js checks the same fields at run time (SHAPES), so a
// document a screen gets already fits these. Keys not listed here exist and are ignored.

/**
 * @typedef {{ used?: number | null, allowed?: number | null }} Limit
 * @typedef {{ choice?: string | null, at?: string | null }} Answer
 *
 * @typedef {{
 *   project: string, item: string, state: string, list?: string | null, reason?: string | null,
 *   text?: string | null, start?: string | null, held?: boolean | null, answer?: string | null,
 * }} StatusEntry
 * @typedef {{
 *   id: string, areas?: string | null, worktree?: string | null, item_file_error?: string | null,
 *   item_lock_error?: string | null, branches?: string[] | null,
 *   card?: { complete?: boolean | null, criteria?: number | null, gaps?: string[] | null, text?: string | null } | null,
 *   last_row?: { phase?: string | null, attempt?: number | null, kind?: string | null, result?: string | null, at?: string | null } | null,
 *   item_lock?: { held?: boolean | null, pid?: number | null } | null,
 * }} StatusItem
 * @typedef {{
 *   name: string, path?: string | null, problem?: string | null, wip?: Limit | null,
 *   in_progress?: string[] | null, stale_base?: string | null, stale_base_behind?: number | null,
 *   stale_base_detail?: string | null, card_gate?: boolean | null, items?: StatusItem[] | null,
 * }} StatusProject
 * @typedef {{ index?: number | null, state?: string | null, pid?: number | null, session_dir?: string | null, detail?: string | null }} Slot
 * @typedef {{
 *   schema: 'orq-status', version: 1, file?: string | null, item_locks_error?: string | null,
 *   limits: { wip?: Limit | null, sessions?: Limit | null, runners?: Limit | null },
 *   slots?: { runners?: Slot[] | null, sessions?: Slot[] | null } | null,
 *   entries: StatusEntry[], projects: StatusProject[],
 * }} StatusDoc
 *
 * @typedef {{
 *   id: string, project: string, item?: string | null, reason: string, action: string,
 *   why?: string | null, next?: string | null, held?: boolean | null, wrong_test?: string | null,
 *   branches?: string[] | null, refusal?: string[] | null,
 *   command?: { text?: string | null, argv?: string[] | null } | null,
 *   evidence?: Record<string, string | null> | null,
 *   pr?: { number?: number | null, url?: string | null } | null,
 *   decisions?: { label?: string | null, text?: string | null }[] | null, answer?: Answer | null,
 * }} PendingEntry
 * @typedef {{ schema: 'orq-pending', version: 1, count?: number | null, held?: number | null, file?: string | null, entries: PendingEntry[] }} PendingDoc
 *
 * @typedef {{
 *   phase?: string | null, agent?: string | null, model?: string | null, effort?: string | null,
 *   started?: string | null, result?: string | null, cost_usd?: number | null, wall_ms?: number | null,
 *   tokens?: Record<string, number> | null,
 * }} Attempt
 * @typedef {{
 *   item: string, attempts: Attempt[], ci_fix_rounds?: number | null, review_fix_rounds?: number | null,
 *   rounds?: { reason?: string | null, last?: string | null }[] | null,
 *   total?: { attempts?: number | null, cost_usd?: number | null, cost_known?: number | null, wall_ms?: number | null, results?: Record<string, number> | null } | null,
 * }} ReportItem
 * @typedef {{ pr?: number | null, rounds?: number | null, first_round_approved?: boolean | null, red_to_merge?: number | null }} ReportPr
 * @typedef {{
 *   item?: string | null, open?: number | null, waited_ms?: number | null,
 *   waits?: { kind?: string | null, ms?: number | null, phase?: string | null, result?: string | null }[] | null,
 *   outside_actions?: { merges?: number | null, reruns?: number | null, hand_repairs?: number | null } | null,
 * }} OutsideItem
 * @typedef {{
 *   schema: 'orq-report', version: 1, not_measured?: string[] | null, items: ReportItem[],
 *   shipcraft?: { reason?: string | null, items?: { item?: string | null, prs?: ReportPr[] | null }[] | null } | null,
 *   outside_waits?: { median_ms?: number | null, median_items?: number | null, effort_not_measured?: string | null, items?: OutsideItem[] | null } | null,
 * }} ReportDoc
 */

export {};
