// ESLint for the front and the tests. The custom rule below backs ADR-008: interface text
// comes from the catalog (src/js/catalog.js), never from code.
//
// In every front module it reads each html`...` template: no letters in the text between tags,
// nor in a title/aria-label/placeholder/alt value, even one partly interpolated
// (title="${x} words"). In screens, ui.js and app.js it also refuses string literals and
// untagged template literals that read like interface text: two words, one capitalized word,
// or any accented letter. Codes (merge, read_status), CSS classes and orq commands are
// lower-case ASCII words and pass. tests/i18n.test.js holds the cases it must refuse.
import js from '@eslint/js';
import globals from 'globals';

const SEP = '\uE000';
const ATTRS = /(?:title|aria-label|placeholder|alt)="([^"]*)"/g;
/** Prose: two words of letters, a capitalized word, or a non-ASCII letter. */
const PROSE = /\p{L}{2,}\s+\p{L}{2,}|\b\p{Lu}\p{Ll}+|(?!\p{ASCII})\p{L}/u;
/** Not interface text: markup and SVG written in code, orq commands, technical details in English. */
const CODE = /^(<|orq |no backend|no clipboard)/;

const noProse = {
  meta: { type: 'problem', schema: [{ type: 'object', properties: { literals: { type: 'boolean' } }, additionalProperties: false }] },
  create(context) {
    const literals = !!(context.options[0] || {}).literals;
    const report = (node) => context.report({ node, message: 'Interface text belongs in src/js/catalog.js (ADR-008).' });
    const prose = (s) => typeof s === 'string' && PROSE.test(s) && !CODE.test(s);
    return {
      TaggedTemplateExpression(node) {
        if (node.tag.type !== 'Identifier' || node.tag.name !== 'html') return;
        const t = node.quasi.quasis.map((q) => q.value.cooked).join(SEP);
        const text = t.replace(/<[^>]*>/g, ' ').replaceAll(SEP, ' ');
        if (/\p{L}/u.test(text)) report(node);
        for (const m of t.matchAll(ATTRS)) if (/\p{L}/u.test(m[1].replaceAll(SEP, ''))) report(node);
      },
      TemplateLiteral(node) {
        if (!literals || node.parent.type === 'TaggedTemplateExpression') return;
        if (node.quasis.some((q) => prose(q.value.cooked))) report(node);
      },
      Literal(node) {
        if (literals && prose(node.value)) report(node);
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
