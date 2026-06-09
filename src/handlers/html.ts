import type { BlockHandler, BlockContext } from "../core/engine.js";

/** `{html}` — raw HTML passthrough (the `.qmd` raw-block equivalent). */
export const htmlHandler: BlockHandler = {
  name: "html",
  toHtml(ctx: BlockContext) {
    return ctx.content;
  },
};
