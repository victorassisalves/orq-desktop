// Shared test fixtures and builders. The fixtures are real orq 0.39.0 documents (see README).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeI18n } from '../src/js/i18n.js';
import * as board from '../src/js/screens/board.js';
import * as roadmap from '../src/js/screens/roadmap.js';
import * as runners from '../src/js/screens/runners.js';
import * as inbox from '../src/js/screens/inbox.js';
import * as gargalos from '../src/js/screens/gargalos.js';
import * as uso from '../src/js/screens/uso.js';
import * as projetos from '../src/js/screens/projetos.js';
import * as agentes from '../src/js/screens/agentes.js';

export const SCREENS = { board, roadmap, runners, inbox, gargalos, uso, projetos, agentes };

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const fx = (/** @type {string} */ name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', name), 'utf8'));
export const fxText = (/** @type {string} */ name) => fs.readFileSync(path.join(ROOT, 'fixtures', name), 'utf8');
export const clone = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));
export const count = (/** @type {string} */ h, /** @type {string} */ needle) => h.split(needle).length - 1;

export const STATUS = fx('status-real.json'); // the real queue of 2026-12-11: 3 done, 1 running
export const STATUS_LOJA = fx('loja-status.json'); // a throwaway queue: 2 wait for a person, 1 waits for an area
export const PENDING_EMPTY = fx('pending-real-empty.json');
export const PENDING = fx('loja-pending.json'); // refused (rerun) and ok_end (pr_stage), with PR and refusal
export const REPORT = fx('report-real.json'); // orq's real journal, 54 items

export const PT = makeI18n('pt-BR');
export const EN = makeI18n('en');

/** A screen context, as app.js builds it. */
export function ctx(/** @type {Partial<import('../src/js/ui.js').Ctx>} */ over = {}) {
  const status = over.status === undefined ? STATUS : over.status;
  const pending = over.pending === undefined ? PENDING : over.pending;
  return {
    i: PT,
    scope: 'all',
    status,
    pending,
    reports: [{ project: 'orq', path: '/Users/me/projects/shipcraft-orchestrator', doc: REPORT }],
    info: null,
    ...over,
  };
}

/** Puts a new key in every object of a document, at any depth. */
export function inject(/** @type {any} */ v, n = { i: 0 }) {
  if (Array.isArray(v)) return v.map((x) => inject(x, n));
  if (v && typeof v === 'object') {
    /** @type {Record<string, any>} */
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = inject(x, n);
    const i = n.i++;
    o['new_key_' + i] = [null, 'text <b>new</b>', 42, { nested: [1, { x: true }] }, [], false][i % 6];
    return o;
  }
  return v;
}
