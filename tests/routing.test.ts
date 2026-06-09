import { test } from "node:test";
import assert from "node:assert/strict";
import { createBaselineEngine, makeLanguageCell, type RuntimeAdapter } from "../src/index.js";

const py: RuntimeAdapter = { name: "py", supports: (l) => l === "python", async exec({ code }) { return { ok: true, stdout: "PY:" + code.trim(), stderr: "" }; } };
const bash: RuntimeAdapter = { name: "bash", supports: (l) => l === "bash", async exec({ code }) { return { ok: true, stdout: "BASH:" + code.trim(), stderr: "" }; } };

test("routes each language to the first adapter that supports it", async () => {
  const e = createBaselineEngine().registerBlock(makeLanguageCell("bash", "bash")).registerRuntime(py).registerRuntime(bash);
  const { html } = await e.renderAsync("```{python}\nA\n```\n\n```{bash}\nB\n```");
  assert.match(html, /PY:A/);
  assert.match(html, /BASH:B/);
});

test("a language with no matching adapter errors clearly", async () => {
  const { html } = await createBaselineEngine().registerRuntime(bash).renderAsync("```{python}\nA\n```");
  assert.match(html, /no runtime adapter for language: python/);
});

test("opts.runtime overrides the registered adapters", async () => {
  const { html } = await createBaselineEngine().registerRuntime(bash).renderAsync("```{python}\nA\n```", { runtime: py });
  assert.match(html, /PY:A/);
});
