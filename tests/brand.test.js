// @ts-check
// The Shipmaster brand (Flotilla) and its palette "Harbor", as the prototype took them (README
// "2026-12-13, marca Shipmaster (Flotilla)"): the tokens in both themes, the phase badges as
// coloured text on a tint (RED never the error red), their contrast where they are drawn, the
// sidebar mark, and the product name. The binary, the commands and the documents stay orq until
// orq items 123 to 125.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { STAGES } from '../src/js/ui.js';

const read = (/** @type {string} */ p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const css = read('src/css/app.css')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');
/** The declarations of the first rule whose selector is exactly `sel`. */
const rule = (/** @type {string} */ sel) => {
  const m = css.match(new RegExp('(?:^|[}\\s])' + sel.replace(/[.#()[\]="*:]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : '';
};
/** A custom property in a rule, as written. */
const prop = (/** @type {string} */ body, /** @type {string} */ name) => {
  const m = body.match(new RegExp('(?:^|;)\\s*' + name + ':\\s*([^;]+)'));
  return m ? m[1].trim() : null;
};
const LIGHT = rule(':root');
const DARK = rule(':root[data-theme="dark"]');

// The brand's tokens.css (Harbor), the values this app takes.
const HARBOR = {
  light: {
    '--accent': '#0a5fd0',
    '--accent-soft': 'rgba(10,95,208,.08)',
    '--on-accent': '#ffffff',
    '--text3': '#6e6e73',
    '--surface3': '#e8e8ed',
    '--good': '#1d7f37',
    '--warn': '#9a5800',
    '--crit': '#c5221f',
    '--fill-good': '#1e9a44',
    '--fill-warn': '#b08000',
    '--fill-crit': '#e0281f',
    '--phase-red': '#8f1457',
    '--phase-green': '#367010',
    '--phase-merge-wait': '#9a2fa8',
  },
  dark: {
    '--accent': '#5ea4ff',
    '--accent-soft': 'rgba(94,164,255,.12)',
    '--on-accent': '#06152e',
    '--text3': '#98989f',
    '--surface3': '#3a3a3c',
    '--crit': '#ff6961',
    '--fill-crit': '#ff453a',
    '--phase-red': '#ff94c6',
    '--phase-pr': '#8f9dff',
  },
};

test('palette: the Harbor tokens in light and dark, and the radii 6/10/16', () => {
  for (const [k, v] of Object.entries(HARBOR.light)) assert.equal(prop(LIGHT, k), v, 'light ' + k);
  for (const [k, v] of Object.entries(HARBOR.dark)) assert.equal(prop(DARK, k), v, 'dark ' + k);
  assert.equal(prop(LIGHT, '--r-sm'), '6px');
  assert.equal(prop(LIGHT, '--r'), '10px');
  assert.equal(prop(LIGHT, '--r-lg'), '16px');
  assert.match(prop(LIGHT, '--brand-grad') || '', /^linear-gradient\(160deg,var\(--brand-1\),var\(--brand-2\)\)$/);
  // Every token the light theme sets for a colour, the dark theme sets too.
  const names = (/** @type {string} */ b) => [...b.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]);
  const dark = new Set(names(DARK));
  const lightOnly = names(LIGHT).filter((n) => !dark.has(n) && !/^--(r|r-sm|r-lg|brand-1|brand-2|brand-grad)$/.test(n));
  assert.deepEqual(lightOnly, []);
});

test('phase badges: each stage is coloured text on its own tint, and RED is never the error red', () => {
  const stages = STAGES.filter((s) => s !== 'none');
  for (const s of stages) {
    const tok = '--phase-' + s.replace('_', '-');
    for (const [name, body] of [
      ['light', LIGHT],
      ['dark', DARK],
    ]) {
      assert.ok(prop(body, tok), name + ' ' + tok);
      assert.ok(prop(body, tok + '-soft'), name + ' ' + tok + '-soft');
    }
    const r = rule('.ph-' + s);
    assert.match(r, new RegExp('color:var\\(' + tok + '\\)'), '.ph-' + s);
    assert.match(r, new RegExp('background:var\\(' + tok + '-soft\\)'), '.ph-' + s);
  }
  assert.doesNotMatch(rule('.phase'), /color:#fff/, 'no white text on a solid fill');
  for (const body of [LIGHT, DARK]) {
    assert.notEqual(prop(body, '--phase-red'), prop(body, '--crit'));
    assert.notEqual(prop(body, '--phase-red'), prop(body, '--fill-crit'));
  }
  assert.doesNotMatch(css, /#d70015|#248a3d|#c93400|#0062cc|#8944ab/, 'no hard-coded phase colour left');
});

/** WCAG 2.x contrast of `fg` drawn on `alpha` of itself over `bg`. */
function badgeContrast(/** @type {string} */ fg, /** @type {number} */ alpha, /** @type {string} */ bg) {
  const rgb = (/** @type {string} */ h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const lum = (/** @type {number[]} */ c) => {
    const [r, g, b] = c.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const f = rgb(fg);
  const b = rgb(bg);
  const mix = f.map((v, k) => Math.round(v * alpha + b[k] * (1 - alpha)));
  const [hi, lo] = [lum(f), lum(mix)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('phase badges: at least 4.5:1 on the surface cards, rows and the panel use, in both themes', () => {
  for (const [name, body] of [
    ['light', LIGHT],
    ['dark', DARK],
  ]) {
    const surface = /** @type {string} */ (prop(body, '--surface'));
    for (const s of STAGES.filter((x) => x !== 'none')) {
      const tok = '--phase-' + s.replace('_', '-');
      const fg = /** @type {string} */ (prop(body, tok));
      const alpha = Number((prop(body, tok + '-soft') || '').match(/,\s*([\d.]+)\)$/)?.[1]);
      const c = badgeContrast(fg, alpha, surface);
      assert.ok(c >= 4.5, `${name} ${s}: ${c.toFixed(2)}:1 on ${surface}`);
    }
  }
  // Dark mode keeps cards, rows and the panel on --surface: on --surface2 the PR badge is 4.08:1.
  assert.doesNotMatch(css, /:root\[data-theme="dark"\] \.(kc|ri|drawer)\s*\{/);
  for (const sel of ['.kc', '.ri', '.drawer']) assert.match(rule(sel), /background:var\(--surface\)/, sel);
});

test('product name: Shipmaster in the window, the bundle and the sidebar; the identifier stays', () => {
  const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.equal(conf.productName, 'Shipmaster');
  assert.equal(conf.app.windows[0].title, 'Shipmaster');
  assert.equal(conf.identifier, 'dev.drakentide.orq-desktop', 'Victor decides the identifier');
  assert.match(read('src/index.html'), /<title>Shipmaster<\/title>/);
  assert.match(read('scripts/check-bundle.cjs'), /'Shipmaster\.app'/);
  // The not-found state names the binary the app looks for (prototype v9, tests/bin-names.test.js).
  assert.match(read('src/js/catalog.js'), /'setup\.no_orq': 'O app não achou o \{bin\}\.'/);
  // The icon source is the brand's icon-1024.svg, not the "orq" text seal.
  const icon = read('icon-source.svg');
  assert.match(icon, /aria-label="Shipmaster"/);
  assert.doesNotMatch(icon, />orq</);
});

// ---- The sidebar in the real app.js (happy-dom).
const PAGE =
  '<div id="app"><aside id="nav"></aside><div id="center"><header id="top"></header><div id="fbar" hidden></div><main id="view" tabindex="-1"></main></div></div><div id="toasts"></div><div id="announce"></div><div id="wlive"></div>';
function pageWin() {
  const win = new Window({ url: 'http://localhost/' });
  win.document.body.innerHTML = PAGE;
  const g = /** @type {any} */ (globalThis);
  g.window = win;
  g.document = win.document;
  g.CSS = win.CSS;
  Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
  return win;
}
pageWin();
const { createApp } = await import('../src/js/app.js');

test('sidebar: the Flotilla mark at 22 px, then "Shipmaster", in both languages; no inline style', async () => {
  for (const [lang, mode] of [
    ['pt-BR', 'lê e responde pendências'],
    ['en', 'reads and answers pending entries'],
  ]) {
    const win = pageWin();
    const app = createApp({
      invoke: (cmd) => Promise.resolve(cmd === 'app_info' ? { queue: '/q.toml' } : { kind: 'not_found', ms: 1, detail: 'x' }),
      storage: { get: () => null, set: () => {} },
      languages: [lang],
      watchPollMs: 0,
    });
    await app.start();
    for (let k = 0; k < 20; k++) await new Promise((r) => setImmediate(r));
    const brand = /** @type {HTMLElement} */ (/** @type {unknown} */ (win.document.querySelector('#nav .brand')));
    const logo = /** @type {HTMLElement} */ (/** @type {unknown} */ (brand.querySelector('.logo')));
    assert.equal(logo.getAttribute('aria-hidden'), 'true');
    assert.equal(logo.textContent?.trim(), '', 'the mark, not the "orq" text');
    const svg = /** @type {Element} */ (logo.querySelector('svg[data-mark="flotilla"]'));
    assert.ok(svg, lang);
    assert.equal(svg.getAttribute('viewBox'), '0 0 22 22');
    assert.equal(svg.getAttribute('width'), '22');
    assert.deepEqual(
      [...svg.querySelectorAll('path')].map((p) => p.getAttribute('class')),
      ['follow', 'follow', 'lead'],
    );
    assert.equal(brand.querySelector('[style]'), null, 'the CSP refuses inline styles');
    const name = /** @type {Element} */ (brand.querySelector('.logo + span'));
    assert.ok(name.textContent?.startsWith('Shipmaster' + mode), name.textContent || '');
  }
  assert.equal(rule('.brand .logo svg').replace(/\s/g, ''), 'width:22px;height:22px;display:block');
  assert.match(rule('.brand .logo'), /background:var\(--brand-grad\)/);
});
