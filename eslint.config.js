// ESLint for the front and the tests. The custom rule below backs ADR-008: interface text
// comes from the catalog (src/js/catalog.js), never from code.
//
// In every front module it reads each html`...` template: no letters in the text between tags,
// nor in a title/aria-label/placeholder/alt value, even one partly interpolated
// (title="${x} words"). In screens, ui.js and app.js it also refuses string literals and
// untagged template literals that read like interface text: two words, one capitalized word,
// or any accented letter. Codes (merge, read_status), CSS classes and orq commands are
// lower-case ASCII words and pass, except where a string goes straight to the screen: a value
// put in an html template (${'word'}), given to toast(), or set as textContent, title or
// placeholder must not hold a single letter. Arguments of log(...) are the app's log, in
// English (ADR-008), and pass. tests/i18n.test.js holds the cases it must refuse.
import js from '@eslint/js';
import globals from 'globals';

const SEP = '\uE000';
const ATTRS = /(?:title|aria-label|placeholder|alt)="([^"]*)"/g;
/** Prose: two words of letters, a capitalized word, or a non-ASCII letter. */
const PROSE = /\p{L}{2,}\s+\p{L}{2,}|\b\p{Lu}\p{Ll}+|(?!\p{ASCII})\p{L}/u;
/** Not interface text: markup and SVG written in code, and orq commands. */
const CODE = /^(<|orq )/;
/** Properties whose value the person reads. */
const SHOWN = new Set(['textContent', 'innerText', 'title', 'placeholder']);

const noProse = {
  meta: { type: 'problem', schema: [{ type: 'object', properties: { literals: { type: 'boolean' } }, additionalProperties: false }] },
  create(context) {
    const literals = !!(context.options[0] || {}).literals;
    const report = (node) => context.report({ node, message: 'Interface text belongs in src/js/catalog.js (ADR-008).' });
    const prose = (s) => typeof s === 'string' && PROSE.test(s) && !CODE.test(s);
    const letters = (s) => typeof s === 'string' && /\p{L}/u.test(s) && !CODE.test(s);
    const ancestors = (node) => context.sourceCode.getAncestors(node);
    /** Inside the arguments of log(...): the app's log, not the screen. */
    const inLog = (node) => ancestors(node).some((a) => a.type === 'CallExpression' && a.callee.type === 'Identifier' && a.callee.name === 'log');
    /** A string that goes to the screen as it is, so even one word is interface text. */
    const shown = (node) => {
      const p = node.parent;
      if (p.type === 'TemplateLiteral' && p.parent.type === 'TaggedTemplateExpression' && p.parent.tag.name === 'html') return true;
      if (p.type === 'CallExpression' && p.callee.type === 'Identifier' && p.callee.name === 'toast') return true;
      if (p.type === 'AssignmentExpression' && p.right === node && p.left.type === 'MemberExpression' && SHOWN.has(p.left.property.name)) return true;
      return false;
    };
    return {
      TaggedTemplateExpression(node) {
        if (node.tag.type !== 'Identifier' || node.tag.name !== 'html') return;
        const t = node.quasi.quasis.map((q) => q.value.cooked).join(SEP);
        const text = t.replace(/<[^>]*>/g, ' ').replaceAll(SEP, ' ');
        if (/\p{L}/u.test(text)) report(node);
        for (const m of t.matchAll(ATTRS)) if (/\p{L}/u.test(m[1].replaceAll(SEP, ''))) report(node);
      },
      TemplateLiteral(node) {
        if (!literals || node.parent.type === 'TaggedTemplateExpression' || inLog(node)) return;
        if (node.quasis.some((q) => prose(q.value.cooked))) report(node);
      },
      Literal(node) {
        if (!literals || inLog(node)) return;
        if (prose(node.value) || (shown(node) && letters(node.value))) report(node);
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
