/**
 * @fileoverview Parse the same Markdown with Bun from both Vitest runtimes.
 * @module tests/tools/read-markdown
 */

const source = await Bun.stdin.text();
const options = { autolinks: false, tables: false, strikethrough: false };
const line = (text) => `${text}\n`;
const text = Bun.markdown.render(
  source,
  {
    paragraph: line,
    heading: line,
    listItem: line,
    link: (label, { href }) => `${label} (${href})`,
  },
  options,
);
process.stdout.write(JSON.stringify({ text, html: Bun.markdown.html(source, options) }));
