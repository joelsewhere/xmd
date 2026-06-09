# xmd

**xmd** is an extensible engine for **executable Markdown documents**. It parses
an `.xmd` file — Markdown plus fenced divs/columns/callouts and YAML frontmatter
— and dispatches fenced `` ```{lang} `` blocks to handlers that render and (optionally)
execute them. Out of the box it works as a computational-document tool: run
`python` / `R` / `html` / `ojs` cells, bake their output, and render to HTML.

Everything beyond the core is **pluggable**. Block handlers and runtime adapters
are *registered*, not hardcoded — so you can add your own block types, languages,
and execution backends without touching the engine.

## Install

```bash
npm install @xmd/engine          # library + the `xmd` CLI
# or build a standalone binary (no Node needed to run it):
npm install && npm run build:binary
```

## CLI

```bash
xmd render doc.xmd                # parse + dispatch -> HTML
xmd render doc.xmd --run          # also execute cells and bake their output
xmd render doc.xmd --frontmatter  # print parsed frontmatter as JSON
xmd render doc.xmd --mode=NAME    # pass an opaque render mode to handlers
```

Baseline `python` / `R` / `html` / `ojs` handlers are registered automatically. An
`xmd.config.ts` in the working directory can add or override handlers and runtimes.

## The document

- **Markdown + GFM**, plus fenced divs / columns / callouts: `:::name{.class #id}`.
- **Frontmatter**: a leading `--- … ---` YAML block.
- **Block cells**: `` ```{python} `` … with `#|` YAML options (`echo`, `eval`, `output`).
- **Inline cells**: `` `{python} expr` `` runs the expression and interpolates its value.
- **Raw passthrough**: `` ```{html} `` … emits its content verbatim.

```markdown
---
title: Example
---

# Example

A computed value: `{python} 6 * 7`.

```{python}
print("hello from a cell")
```

:::callout-note
Fenced divs become classed elements.
:::
```

## Execution

- `render(src, opts?)` — parse + dispatch, **no execution**.
- `renderAsync(src, { runtime })` — runs `eval`-able cells through a runtime
  adapter and **bakes their output** (the build pass). Block and inline cells run
  in **document order**.
- **Stateless** (`createLocalSubprocessAdapter`) — each cell is a fresh process.
- **Stateful** (`createStatefulSubprocessAdapter`) — variables persist across
  cells (python/node), and matplotlib figures are captured as inline images.
- **Configurable interpreters** — point at a specific `python`, a venv, `conda run`,
  set `cwd`/`env`.
- **Per-language adapters** — register several; the engine routes each language to
  the first adapter whose `supports()` matches.

## Extending

Handlers and runtimes mirror each other — both are registered, both dispatched:

```ts
import { createBaselineEngine, type BlockHandler } from "@xmd/engine";

const badge: BlockHandler = {
  name: "badge",                                  // claims ```{badge}```
  toHtml: (ctx) => `<span class="badge">${ctx.content}</span>`,
};

const engine = createBaselineEngine().registerBlock(badge);
const { html } = engine.render(src);
```

Or declaratively via a typed `xmd.config.ts` that the CLI loads:

```ts
import type { BlockHandler } from "@xmd/engine";
export default {
  handlers: [badge],         // added after baseline; can override (logs a warning)
  runtimes: [myAdapter],     // routed by language
};
```

- **`registerBlock(handler)`** — claim a `{name}` block. Warns when it overrides one.
- **`registerRuntime(adapter)`** — add an execution backend, routed by language.
- A **handler**: `{ name, toHtml(ctx), build?(ctx, runtime), inline?(expr, runtime) }`.
- An **adapter**: `{ name, supports(lang), exec(req), createSession?(lang) }` —
  implement `createSession` for stateful execution.

The engine itself knows nothing about specific block types, languages, render
modes, or runtimes — those all arrive through registration.

## API

`XmdEngine`, `createBaselineEngine`; methods `render`, `renderAsync`,
`registerBlock`, `registerRuntime`. Handlers: `pythonHandler`, `rHandler`,
`htmlHandler`, `ojsHandler`, `makeLanguageCell`. Adapters: `localSubprocessAdapter`,
`createLocalSubprocessAdapter`, `createStatefulSubprocessAdapter`. Types:
`BlockHandler`, `BlockContext`, `RuntimeAdapter`, `RuntimeSession`, `ExecRequest`,
`ExecResult`, `RenderResult`, `RenderOptions`.

## Develop

```bash
npm run build         # tsc -> dist/ (+ .d.ts types)
npm test              # node:test
npm run build:binary  # standalone `xmd` executable (via bun)
```

See `examples/` for runnable documents and a custom-handler example.

## Notes

`R` cells require `Rscript` on the host; `ojs` is reactive in the browser
(client-side), so it emits a client mount rather than executing at build time.

## License

MIT
