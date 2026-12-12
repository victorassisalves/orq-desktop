// @ts-check
// The page's entry point: builds the app over the real window, backend and storage, and wires
// what only a real window has (theme, focus, visibility, global errors, the timer). Tests
// import app.js and build their own.
import { createApp } from './app.js';
import { tauriInvoke } from './tauri.js';

const invoke = tauriInvoke();
const app = createApp({
  invoke,
  storage: {
    get: (k) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        /* no storage: the choice lasts until the app closes */
      }
    },
  },
  languages: navigator.languages || [navigator.language || ''],
});

const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => {
  document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
};
dark.addEventListener('change', theme);
theme();

window.addEventListener('error', (ev) => app.fatal(ev.error instanceof Error ? ev.error : String(ev.message)));
window.addEventListener('unhandledrejection', (ev) => app.fatal(ev.reason));
// The window coming back reads again right away; the timer keeps reading while it is shown.
// Hidden, the WebView holds its timers anyway: the backend reads pending for the notices.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) app.cycle();
});
window.addEventListener('focus', () => app.cycle());
// A click on a notice: the backend brings the window up and runs this in the page.
Object.defineProperty(window, '__orqNoticeClicked', { value: () => app.noticeClicked() });
app.start();
setInterval(() => {
  if (!document.hidden) app.cycle();
}, app.sched.pollMs);
