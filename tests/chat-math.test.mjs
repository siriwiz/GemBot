import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import remarkBackslashMath, { normalizeDisplayMath } from "../lib/remark-backslash-math.mjs";

function render(markdown) {
  return renderToStaticMarkup(createElement(ReactMarkdown, {
    remarkPlugins: [remarkGfm, remarkMath, remarkBackslashMath],
    rehypePlugins: [[rehypeKatex, { maxExpand: 200, maxSize: 20 }]],
  }, normalizeDisplayMath(markdown)));
}

test("inline and display LaTeX render through the chat Markdown stack", () => {
  const content = [
    String.raw`Inline $x^2$ and \(\frac{1}{2}\).`,
    "Before",
    "$$ E = mc^2 $$",
    "After",
    String.raw`\[`,
    String.raw`\begin{aligned}`,
    String.raw`a &= b \\`,
    "",
    String.raw`c &= d`,
    String.raw`\end{aligned}`,
    String.raw`\]`,
  ].join("\n");
  const html = render(content);
  assert.equal((html.match(/class="katex"/g) || []).length, 4);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 2);
  assert.doesNotMatch(html, /katex-error/);
});

test("currency and code remain literal beside mathematical expressions", () => {
  const code = String.fromCharCode(96).repeat(3);
  const content = ["From $20 to $30. Equation $2x$ and $2 + 2$.", code + "text", "$$ keep $$", code].join("\n");
  const html = render(content);
  assert.match(html, /From \$20 to \$30/);
  assert.equal((html.match(/class="katex"/g) || []).length, 2);
  assert.match(html, /<pre><code class="language-text">\$\$ keep \$\$/);
  assert.doesNotMatch(html, /katex-error/);
});
