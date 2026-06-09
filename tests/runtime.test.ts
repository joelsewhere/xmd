import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { createLocalSubprocessAdapter } from "../src/index.js";

test("supports known languages, not unknown ones", () => {
  const a = createLocalSubprocessAdapter();
  assert.ok(a.supports("python"));
  assert.ok(a.supports("bash"));
  assert.ok(!a.supports("cobol"));
});

test("a configured interpreter command is actually used", async () => {
  // a bogus interpreter must fail -> proves the override is honored, not ignored
  const a = createLocalSubprocessAdapter({ commands: { python: "/nonexistent/python" } });
  const r = await a.exec({ language: "python", code: "print(1)" });
  assert.ok(!r.ok);
});

let hasPython = true;
try { execSync("python3 --version", { stdio: "ignore" }); } catch { hasPython = false; }

test("executes a cell with the default interpreter", { skip: !hasPython }, async () => {
  const r = await createLocalSubprocessAdapter().exec({ language: "python", code: "print('hello')" });
  assert.ok(r.ok);
  assert.match(r.stdout, /hello/);
});
