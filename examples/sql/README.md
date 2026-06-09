# xmd SQL example (a tiny project)

A complete, self-contained xmd project. The `{sql}` block's content is just a SQL
query; a custom handler + runtime adapter (defined here in `src/sql.ts`) execute it
against a SQLite database using `sql.js` (no native build).

## Layout

```
package.json     depends on @xmd/engine and sql.js
xmd.config.ts    registers the handler + adapter (loaded automatically by the CLI)
src/sql.ts       the {sql} handler and the SQLite runtime adapter
seed.mjs         creates data.db with a sample table
doc.xmd          the document, with {sql} cells
```

## Run

```bash
npm install          # installs @xmd/engine (vendored tarball) and sql.js
node seed.mjs        # creates data.db
npx xmd render doc.xmd --run
```

> This example vendors the prebuilt engine as `xmd-engine-0.1.0.tgz` and depends on
> it via `file:` — so it installs with no build step, even on a fresh checkout.
> In a real project (once the engine is published) this line is just
> `"@xmd/engine": "^0.1.0"` and the tarball is unnecessary.

## How it works

- **`src/sql.ts` → `createSqliteAdapter({ file })`** — a `RuntimeAdapter` that
  `supports("sql")`, runs the query against the SQLite file, and returns the rows
  as data. (Execution.)
- **`src/sql.ts` → `sqlHandler`** — a `BlockHandler` for `{sql}` that echoes the
  query and renders the rows as an HTML `<table>`. (Presentation.)
- **`xmd.config.ts`** registers both. The CLI loads it automatically from this
  directory; no flag needed.
