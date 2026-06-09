#!/usr/bin/env node
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createBaselineEngine } from "./baseline.js";
import { localSubprocessAdapter } from "./runtime/local.js";
import { createJiti } from "jiti";
import type { BlockHandler, RuntimeAdapter } from "./core/engine.js";

const USAGE = `xmd — render .xmd documents

usage:
  xmd render <file.xmd> [--run] [--frontmatter] [--mode=NAME]

flags:
  --run            execute cells and bake their output (the build pass)
  --frontmatter    print parsed frontmatter as JSON instead of HTML
  --mode=NAME      opaque render mode passed to handlers

handlers:
  baseline python / R / html / ojs are registered automatically.
  an xmd.config.ts in the working directory can add or override handlers:
    export default { handlers: [ myHandler ] }`;

interface XmdConfig {
  handlers?: BlockHandler[];
  runtime?: RuntimeAdapter;       // single adapter (sugar)
  runtimes?: RuntimeAdapter[];    // per-language adapters, routed by supports()
}

async function loadConfig(): Promise<XmdConfig> {
  for (const name of ["xmd.config.ts", "xmd.config.mjs", "xmd.config.js"]) {
    const path = resolve(process.cwd(), name);
    if (!existsSync(path)) continue;
    const jiti = createJiti(import.meta.url);
    const mod: any = await jiti.import(path);
    return (mod?.default ?? mod ?? {}) as XmdConfig;
  }
  return {};
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd !== "render") {
    console.error(USAGE);
    return 1;
  }
  const flags = new Set(rest.filter((a) => a.startsWith("--") && !a.includes("=")));
  const mode = rest.find((a) => a.startsWith("--mode="))?.split("=")[1];
  const file = rest.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("error: no input file\n\n" + USAGE);
    return 1;
  }

  const config = await loadConfig();
  const engine = createBaselineEngine();
  for (const handler of config.handlers ?? []) engine.registerBlock(handler); // may warn on override
  const runtimes = config.runtimes ?? (config.runtime ? [config.runtime] : [localSubprocessAdapter]);
  for (const rt of runtimes) engine.registerRuntime(rt);

  const src = readFileSync(file, "utf8");
  const result = flags.has("--run")
    ? await engine.renderAsync(src, { mode }) // uses the engine-registered runtimes
    : engine.render(src, { mode });

  console.log(flags.has("--frontmatter") ? JSON.stringify(result.frontmatter, null, 2) : result.html);
  return 0;
}

main(process.argv.slice(2)).then((code) => process.exit(code));
