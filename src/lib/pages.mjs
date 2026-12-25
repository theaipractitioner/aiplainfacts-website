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

// Every heading of a text, in order, with its words as a reader sees them. A line that is only bold counts too,
// because it reads as a heading. `index` is its place among the top-level blocks, or -1 when it is nested.
export function headings(md) {
  const top = marked.lexer(md);
  const plain = (tokens) => tokens.map((x) => (x.tokens ? plain(x.tokens) : x.text ?? '')).join('');
  const out = [];
  marked.walkTokens(top, (x) => {
    const bold = x.type === 'paragraph' && x.tokens.length === 1 && x.tokens[0].type === 'strong';
    if (x.type === 'heading' || bold) out.push({ text: plain(x.tokens).trim(), depth: bold ? 0 : x.depth, index: top.indexOf(x) });
  });
  return { list: out, top };
}

// The approved text. A last section headed exactly "What happens next" gets its own block (spec 3.5, book A16).
export function renderStory(md, nextHeading) {
  const { list, top } = headings(md);
  const at = list.find((h) => h.text === nextHeading && h.depth === 2 && h.index > -1)?.index;
  if (at === undefined) return renderMarkdown(md);
  return `${marked.parser(top.slice(0, at))}<div class="next">${marked.parser(top.slice(at))}</div>`;
}

export function loadPage(code, name) {
  const { fm, body } = splitFrontMatter(fs.readFileSync(path.join(dataRoot(), 'content/pages', code, `${name}.md`), 'utf8'));
  const t = strings(code);
  const filled = body
    .replace(/\{\{(\w+)\}\}/g, (m, k) => t[k] ?? m)
    .replace(/\]\(\/(?!\/)/g, `](${prefix(code)}/`);
  return { ...fm, text: filled.trim(), html: renderMarkdown(filled) };
}
