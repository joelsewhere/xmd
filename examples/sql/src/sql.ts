import { readFileSync } from "node:fs";
import initSqlJs from "sql.js";
import type { BlockHandler, BlockContext, RuntimeAdapter, ExecResult } from "@xmd/engine";

const esc = (v: unknown) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Runtime adapter: executes a SQL query against a SQLite database file and
 * returns the result rows as data (JSON in stdout). Uses sql.js (SQLite compiled
 * to WebAssembly) so there's no native build step.
 */
export function createSqliteAdapter(opts: { file: string }): RuntimeAdapter {
  let dbp: Promise<any> | null = null;
  const db = () =>
    (dbp ??= (initSqlJs() as Promise<any>).then((SQL: any) => new SQL.Database(readFileSync(opts.file))));
  return {
    name: "sqlite",
    supports: (language) => language === "sql",
    async exec({ code }): Promise<ExecResult> {
      try {
        const result = (await db()).exec(code); // -> [{ columns, values }]
        const last = result[result.length - 1];
        const payload = last ? { columns: last.columns, rows: last.values } : { columns: [], rows: [] };
        return { ok: true, stdout: JSON.stringify(payload), stderr: "" };
      } catch (e) {
        return { ok: false, stdout: "", stderr: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}

/**
 * Block handler: a `{sql}` block whose content is just a query. Echoes the query
 * (unless `echo: false`) and renders the result rows as an HTML <table>.
 * Execution is delegated to whatever runtime supports "sql" (the adapter above).
 */
export const sqlHandler: BlockHandler = {
  name: "sql",
  async build(ctx: BlockContext, runtime?: RuntimeAdapter) {
    return runtime ? runtime.exec({ language: "sql", code: ctx.content }) : undefined;
  },
  toHtml(ctx: BlockContext) {
    const parts: string[] = [];
    if (ctx.options.echo !== false) {
      parts.push(`<pre class="sql-query"><code>${esc(ctx.content)}</code></pre>`);
    }
    const b = ctx.build as ExecResult | undefined;
    if (b && !b.ok) {
      parts.push(`<pre class="sql-error">${esc(b.stderr)}</pre>`);
    } else if (b) {
      const { columns, rows } = JSON.parse(b.stdout || '{"columns":[],"rows":[]}') as {
        columns: string[];
        rows: unknown[][];
      };
      const head = columns.map((c) => `<th>${esc(c)}</th>`).join("");
      const body = rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("");
      parts.push(`<table class="sql-result"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
    }
    return parts.join("");
  },
};
