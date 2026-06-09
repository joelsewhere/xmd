import { test } from "node:test";
import assert from "node:assert/strict";
import { XmdEngine, createBaselineEngine } from "../src/index.js";

test("parses frontmatter, including nested", () => {
  const { frontmatter } = createBaselineEngine().render("---\ntitle: T\nmeta:\n  a: 1\n---\n# H");
  assert.equal(frontmatter.title, "T");
  assert.deepEqual((frontmatter as any).meta, { a: 1 });
});

test("renders markdown headings, fenced divs, columns and callouts", () => {
  const src = "# H\n\n:::callout-note\nhi\n:::\n\n::::columns\n:::column\nL\n:::\n:::column\nR\n:::\n::::";
  const { html } = createBaselineEngine().render(src);
  assert.match(html, /<h1>H<\/h1>/);
  assert.match(html, /<div class="callout callout-note"/);
  assert.match(html, /<div class="columns">/);
  assert.equal((html.match(/<div class="column">/g) || []).length, 2);
});

test("html handler passes raw HTML through; ordinary fenced code is untouched", () => {
  const { html } = createBaselineEngine().render("```{html}\n<b class=x>hi</b>\n```\n\n```js\nconst a = 1;\n```");
  assert.match(html, /<b[^>]*>hi<\/b>/);
  assert.match(html, /<code class="language-js">/);
});

test("ojs emits a client mount carrying the source", () => {
  const { html } = createBaselineEngine().render("```{ojs}\n1 + 1\n```");
  assert.match(html, /class="ojs-cell"/);
  assert.match(html, /ojs-source/);
});

test("inline code shows the expression in sync render (no execution)", () => {
  const { html } = createBaselineEngine().render("x is `{python} 1 + 1`.");
  assert.match(html, /<code>1 \+ 1<\/code>/);
  assert.doesNotMatch(html, /\{python\}/);
});

test("unknown block falls back to an unhandled placeholder", () => {
  const { html } = new XmdEngine().render("```{nope}\nz\n```");
  assert.match(html, /xmd-unhandled/);
});

test("registerBlock warns when it overrides an existing handler", () => {
  const warnings: string[] = [];
  const orig = console.warn;
  console.warn = (m?: unknown) => warnings.push(String(m));
  createBaselineEngine().registerBlock({ name: "html", toHtml: () => "<x/>" });
  console.warn = orig;
  assert.ok(warnings.some((w) => /overridden/.test(w)));
});

test("the opaque mode is passed through to handlers", () => {
  const e = new XmdEngine().registerBlock({ name: "probe", toHtml: (ctx) => `<i>${ctx.mode ?? "none"}</i>` });
  assert.match(e.render("```{probe}\n```", { mode: "xyz" }).html, /<i>xyz<\/i>/);
});
