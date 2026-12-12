// ESLint for the front and the tests. The custom rule below backs ADR-008: a screen never
// carries interface text; it comes from the catalog. Template static parts are checked by
// tests/i18n.test.js (they are not plain literals), this rule catches string literals that
// look like prose in screen code.
import js from '@eslint/js';
import globals from 'globals';

/** Flags a string literal that reads like prose (two words of letters) outside the catalog. */
const noProse = {
  meta: { type: 'problem', schema: [{ type: 'object', properties: { literals: { type: 'boolean' } }, additionalProperties: false }] },
  create(context) {
    const prose = /\p{L}{2,}\s+\p{L}{2,}/u;
    // Not interface text: markup and SVG written in code, orq commands, and technical details
    // in English (ADR-008 keeps those in English).
    const code = /^(<|orq |no backend|no clipboard)/;
    const report = (node) => context.report({ node, message: 'Interface text belongs in src/js/catalog.js (ADR-008).' });
    return {
      // html`...` templates: no letters in text between tags, nor in a static title/aria-label.
      TaggedTemplateExpression(node) {
        if (node.tag.type !== 'Identifier' || node.tag.name !== 'html') return;
        const t = node.quasi.quasis.map((q) => q.value.cooked).join('\uE000');
        const text = t.replace(/<[^>]*>/g, ' ').replace(/\uE000/g, ' ');
        if (/\p{L}/u.test(text)) report(node);
        for (const m of t.matchAll(/(?:title|aria-label|placeholder|alt)="([^"\uE000]*)"/g)) if (/\p{L}/u.test(m[1])) report(node);
      },
      Literal(node) {
        if (!(context.options[0] || {}).literals) return;
        if (typeof node.value !== 'string' || !prose.test(node.value) || code.test(node.value)) return;
        report(node);
      },
    };
  },
};

export default [
  { ignores: ['node_modules/', 'src-tauri/', 'fixtures/', 'tests/hash-fixture/'] },
  js.configs.recommended,
  {
    files: ['src/js/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
  },
  {
    files: ['src/js/**/*.js'],
    ignores: ['src/js/catalog.js'],
    plugins: { orq: { rules: { 'no-prose': noProse } } },
    rules: { 'orq/no-prose': 'error' },
  },
  {
    // Screens and the shell also may not hold prose in plain strings; contract.js and
    // scheduler.js hold technical details in English (ADR-008), which this would flag.
    files: ['src/js/screens/**/*.js', 'src/js/ui.js', 'src/js/app.js'],
    rules: { 'orq/no-prose': ['error', { literals: true }] },
  },
  {
    files: ['tests/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } },
  },
  {
    files: ['scripts/**/*.cjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
  },
];
