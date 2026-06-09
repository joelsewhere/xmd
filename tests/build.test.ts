import { test } from "node:test";
import assert from "node:assert/strict";
import { createBaselineEngine, type RuntimeAdapter } from "../src/index.js";

// Deterministic fake adapter (no external interpreters needed).
const echo: RuntimeAdapter = {
  name: "echo",
  supports: (l) => l === "python",
  async exec({ code }) {
    return { ok: true, stdout: "out:" + code.trim(), stderr: "" };
  },
};

test("build cell executes via the runtime and bakes output", async () => {
  const { html } = await createBaselineEngine().registerRuntime(echo).renderAsync("```{python}\nhello\n```");
  assert.match(html, /out:hello/);
});

test("inline code executes and interpolates the result", async () => {
  const { html } = await createBaselineEngine().registerRuntime(echo).renderAsync("val `{python} 2+2`.");
  assert.match(html, /out:print\(2\+2\)/);
  assert.doesNotMatch(html, /\{python\}/);
});

test("eval:false does not execute (code shown, no output)", async () => {
  const { html } = await createBaselineEngine().registerRuntime(echo).renderAsync("```{python}\n#| eval: false\nNOPE\n```");
  assert.doesNotMatch(html, /out:/);
  assert.match(html, /NOPE/);
});

test("echo:false hides the source but shows output", async () => {
  const { html } = await createBaselineEngine().registerRuntime(echo).renderAsync("```{python}\n#| echo: false\nSECRET\n```");
  assert.doesNotMatch(html, /<code>SECRET/);
  assert.match(html, /out:SECRET/);
});

test("block and inline cells execute in document order", async () => {
  let n = 0;
  const counter: RuntimeAdapter = {
    name: "counter",
    supports: (l) => l === "python",
    async exec() { n += 1; return { ok: true, stdout: String(n), stderr: "" }; },
  };
  const src = "```{python}\na\n```\n\nmid `{python} b`\n\n```{python}\nc\n```";
  const { html } = await createBaselineEngine().registerRuntime(counter).renderAsync(src);
  // document order => block(1), inline(2), block(3); block-first would give inline 3.
  assert.match(html, /mid 2/);
  assert.ok(html.indexOf("mid 2") < html.lastIndexOf("3"));
});

test("rich displays render as inline images", async () => {
  const withImg: RuntimeAdapter = {
    name: "img",
    supports: (l) => l === "python",
    async exec() { return { ok: true, stdout: "", stderr: "", displays: [{ mime: "image/png", data: "AAAA" }] }; },
  };
  const { html } = await createBaselineEngine().registerRuntime(withImg).renderAsync("```{python}\nplot\n```");
  assert.match(html, /<img[^>]+src="data:image\/png;base64,AAAA"/);
});
