# Examples

Install the engine from the repo root first (`npm install`), then either `npm link`
or invoke the CLI directly with `node ../dist/cli.js`.

- **`basics.xmd`** — markdown, fenced divs/columns/callouts, raw HTML.
- **`computation.xmd`** — python cells (echo/eval/output) + inline code. Use `--run`.
- **`custom-handler/`** — a custom `{badge}` block defined in an `xmd.config.ts`.
- **`sql/`** — a complete, self-contained **project**: its own `package.json`,
  config, and a custom `{sql}` handler + SQLite adapter. Run it from its own folder
  (`cd sql && npm install`). See `sql/README.md`.

```bash
xmd render basics.xmd
xmd render computation.xmd --run
cd custom-handler && xmd render doc.xmd
```
