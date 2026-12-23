// Fixed page copy (content/pages/<code>/) and Markdown rendering.
import fs from 'node:fs';
import path from 'node:path';
import { Marked } from 'marked';
import { dataRoot, strings, prefix } from './i18n.mjs';
import { splitFrontMatter } from './stories.mjs';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Raw HTML is escaped, never passed through. Headings always sit below the page's one h1.
const marked = new Marked({
  renderer: {
    html: ({ text }) => esc(text),
    heading({ tokens, depth }) {
      const level = Math.min(Math.max(depth, 2), 4);
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
  },
});
export const renderMarkdown = (md) => marked.parse(md);

export function loadPage(code, name) {
  const { fm, body } = splitFrontMatter(fs.readFileSync(path.join(dataRoot(), 'content/pages', code, `${name}.md`), 'utf8'));
  const t = strings(code);
  const filled = body
    .replace(/\{\{(\w+)\}\}/g, (m, k) => t[k] ?? m)
    .replace(/\]\(\/(?!\/)/g, `](${prefix(code)}/`);
  return { ...fm, text: filled.trim(), html: renderMarkdown(filled) };
}
