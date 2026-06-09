import type { BlockHandler, BlockContext } from "../core/engine.js";

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * `{ojs}` — Observable JS. OJS is reactive *in the browser*, so the baseline
 * handler emits a client-side cell mount carrying the source; the Observable
 * runtime executes it on the page. It is not run at build time.
 */
export const ojsHandler: BlockHandler = {
  name: "ojs",
  toHtml(ctx: BlockContext) {
    return `<div class="ojs-cell" data-ojs><pre class="ojs-source" hidden>${esc(ctx.content)}</pre></div>`;
  },
};
