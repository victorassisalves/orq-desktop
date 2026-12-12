// @ts-check
// The one way to the backend. `withGlobalTauri` is off, so there is no `window.__TAURI__`; this
// reads the IPC entry Tauri injects into every page, as @tauri-apps/api's `invoke` does (the
// app has no bundler to ship that package). Null in a plain browser: there is no backend there.

/** @typedef {(cmd: string, args?: Record<string, unknown>) => Promise<any>} Invoke */

/** @returns {Invoke | null} */
export function tauriInvoke() {
  const internals = /** @type {any} */ (globalThis).__TAURI_INTERNALS__;
  return internals && typeof internals.invoke === 'function' ? (cmd, args) => internals.invoke(cmd, args || {}) : null;
}
