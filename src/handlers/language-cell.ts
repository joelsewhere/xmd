import type { BlockHandler, BlockContext, RuntimeAdapter, ExecResult } from "../core/engine.js";

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A `.qmd`-style computational cell. Executes at build time (unless `eval:false`),
 * renders code (`echo`) and/or output (`output`). Also supports *inline* execution
 * (`{lang} expr`): `inlineWrap` turns an expression into a statement that prints
 * its value, so the result can be interpolated into prose.
 */
export function makeLanguageCell(
  name: string,
  language: string,
  inlineWrap?: (expr: string) => string,
): BlockHandler {
  return {
    name,
    async build(ctx: BlockContext, runtime?: RuntimeAdapter) {
      if (ctx.options.eval === false) return undefined;
      if (!runtime) return undefined;
      return runtime.exec({ language, code: ctx.content });
    },
    async inline(expr: string, runtime?: RuntimeAdapter) {
      if (!inlineWrap || !runtime) return undefined; // can't evaluate inline -> fall back to code
      const r = await runtime.exec({ language, code: inlineWrap(expr) });
      return r.ok ? r.stdout.replace(/\n$/, "") : `[error: ${(r.stderr.trim().split("\n").pop() ?? "failed")}]`;
    },
    toHtml(ctx: BlockContext) {
      const o = ctx.options as Record<string, unknown>;
      const echo = o.echo !== false;
      const showOutput = o.output !== false;
      const parts: string[] = [];
      if (echo) {
        parts.push(`<pre class="xmd-code" data-lang="${language}"><code>${esc(ctx.content)}</code></pre>`);
      }
      const b = ctx.build as ExecResult | undefined;
      if (showOutput && b) {
        if (b.ok && b.stdout.trim()) {
          parts.push(`<div class="xmd-output"><pre>${esc(b.stdout.replace(/\n$/, ""))}</pre></div>`);
        } else if (!b.ok) {
          parts.push(`<div class="xmd-output xmd-error"><pre>${esc(b.stderr || "execution error")}</pre></div>`);
        }
        for (const d of b.displays ?? []) {
          if (d.mime === "image/png") {
            parts.push(`<div class="xmd-output"><img alt="output" src="data:image/png;base64,${d.data}" /></div>`);
          } else if (d.mime === "image/svg+xml") {
            parts.push(`<div class="xmd-output">${d.data}</div>`);
          } else if (d.mime === "text/html") {
            parts.push(`<div class="xmd-output">${d.data}</div>`);
          }
        }
      }
      return parts.join("");
    },
  };
}

export const pythonHandler = makeLanguageCell("python", "python", (e) => `print(${e})`);
export const rHandler = makeLanguageCell("r", "r", (e) => `cat(${e})`);
