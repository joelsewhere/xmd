import { XmdEngine } from "./core/engine.js";
import { pythonHandler, rHandler } from "./handlers/language-cell.js";
import { htmlHandler } from "./handlers/html.js";
import { ojsHandler } from "./handlers/ojs.js";

/**
 * An engine pre-registered with the baseline `.qmd` handlers (python, R, html,
 * ojs). This makes a fresh xmd install a working computational-document tool;
 * user-registered handlers layer on top (and can override).
 */
export function createBaselineEngine(): XmdEngine {
  return new XmdEngine()
    .registerBlock(pythonHandler)
    .registerBlock(rHandler)
    .registerBlock(htmlHandler)
    .registerBlock(ojsHandler);
}
