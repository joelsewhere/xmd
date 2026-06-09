// Core engine (block-type agnostic)
export { XmdEngine } from "./core/engine.js";
export type {
  BlockHandler,
  BlockContext,
  RenderResult,
  RenderOptions,
  RuntimeAdapter,
  ExecRequest,
  ExecResult,
} from "./core/engine.js";

// Runtime adapters
export { localSubprocessAdapter, createLocalSubprocessAdapter } from "./runtime/local.js";
export { createStatefulSubprocessAdapter } from "./runtime/stateful.js";
export type { LocalAdapterOptions } from "./runtime/local.js";

// Baseline (.qmd) handlers + factory
export { createBaselineEngine } from "./baseline.js";
export { makeLanguageCell, pythonHandler, rHandler } from "./handlers/language-cell.js";
export { htmlHandler } from "./handlers/html.js";
export { ojsHandler } from "./handlers/ojs.js";
