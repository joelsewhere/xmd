import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuntimeAdapter, RuntimeSession, ExecRequest, ExecResult } from "../core/engine.js";
import { createLocalSubprocessAdapter, type LocalAdapterOptions } from "./local.js";

// Each driver speaks the same line protocol:
//   in:  one line = base64(cell source)
//   out: one line = JSON { ok, stdout, stderr, displays }
// State persists because the driver process is long-lived.

const PY_DRIVER = [
  "import sys, json, io, base64, contextlib, traceback",
  "ns = {'__name__': '__main__'}",
  "for line in sys.stdin:",
  "    s = line.strip()",
  "    if not s:",
  "        continue",
  "    try:",
  "        code = base64.b64decode(s).decode('utf-8')",
  "    except Exception:",
  "        continue",
  "    out = io.StringIO(); errbuf = io.StringIO(); ok = True",
  "    try:",
  "        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(errbuf):",
  "            exec(code, ns)",
  "    except Exception:",
  "        ok = False; errbuf.write(traceback.format_exc())",
  "    displays = []",
  "    plt = sys.modules.get('matplotlib.pyplot')",
  "    if plt is not None:",
  "        try:",
  "            for n in plt.get_fignums():",
  "                b = io.BytesIO(); plt.figure(n).savefig(b, format='png', bbox_inches='tight')",
  "                displays.append({'mime': 'image/png', 'data': base64.b64encode(b.getvalue()).decode('ascii')})",
  "            plt.close('all')",
  "        except Exception:",
  "            pass",
  "    print(json.dumps({'ok': ok, 'stdout': out.getvalue(), 'stderr': errbuf.getvalue(), 'displays': displays}), flush=True)",
].join("\n");

const JS_DRIVER = [
  "const vm = require('vm');",
  "const ctx = vm.createContext({ require, process, Buffer, setTimeout, setInterval, clearTimeout, clearInterval, console: {} });",
  "let outBuf = '', errBuf = '';",
  "ctx.console = { log: (...a) => { outBuf += a.map(String).join(' ') + '\\n'; }, error: (...a) => { errBuf += a.map(String).join(' ') + '\\n'; } };",
  "const rl = require('readline').createInterface({ input: process.stdin });",
  "rl.on('line', (line) => {",
  "  const s = line.trim(); if (!s) return;",
  "  let code; try { code = Buffer.from(s, 'base64').toString('utf8'); } catch { return; }",
  "  outBuf = ''; errBuf = ''; let ok = true;",
  "  try { vm.runInContext(code, ctx); } catch (e) { ok = false; errBuf += (e && e.stack ? e.stack : String(e)); }",
  "  process.stdout.write(JSON.stringify({ ok, stdout: outBuf, stderr: errBuf, displays: [] }) + '\\n');",
  "});",
].join("\n");

// Experimental, unverified here (no Rscript): needs `jsonlite` + `base64enc`.
const R_DRIVER = [
  "suppressMessages({library(jsonlite); library(base64enc)})",
  "con <- file('stdin', 'r')",
  "repeat {",
  "  line <- readLines(con, n = 1); if (length(line) == 0) break",
  "  line <- trimws(line); if (nchar(line) == 0) next",
  "  code <- rawToChar(base64decode(line)); ok <- TRUE; err <- ''",
  "  res <- tryCatch(capture.output(eval(parse(text = code), envir = globalenv())),",
  "                  error = function(e) { ok <<- FALSE; err <<- conditionMessage(e); character(0) })",
  "  cat(toJSON(list(ok = ok, stdout = paste(res, collapse = '\\n'), stderr = err, displays = list()), auto_unbox = TRUE), '\\n', sep = '')",
  "  flush(stdout())",
  "}",
].join("\n");

interface DriverDef {
  match: (lang: string) => boolean;
  cmdKey: string;
  defaultCmd: string;
  ext: string;
  source: string;
  env?: Record<string, string>;
}

const DRIVERS: DriverDef[] = [
  { match: (l) => l === "python" || l === "python3", cmdKey: "python", defaultCmd: "python3", ext: "py", source: PY_DRIVER, env: { MPLBACKEND: "Agg" } },
  { match: (l) => l === "node" || l === "js" || l === "javascript", cmdKey: "node", defaultCmd: "node", ext: "js", source: JS_DRIVER },
  { match: (l) => l === "r" || l === "R", cmdKey: "r", defaultCmd: "Rscript", ext: "R", source: R_DRIVER }, // experimental
];

function resolveCmd(def: DriverDef, opts: LocalAdapterOptions): { cmd: string; pre: string[] } {
  const o = opts.commands?.[def.cmdKey];
  if (Array.isArray(o)) return { cmd: o[0], pre: o.slice(1) };
  if (typeof o === "string") return { cmd: o, pre: [] };
  return { cmd: def.defaultCmd, pre: [] };
}

function createDriverSession(def: DriverDef, opts: LocalAdapterOptions): RuntimeSession {
  const { cmd, pre } = resolveCmd(def, opts);
  const dir = mkdtempSync(join(tmpdir(), "xmd-sess-"));
  const driver = join(dir, `driver.${def.ext}`);
  writeFileSync(driver, def.source);
  const proc = spawn(cmd, [...pre, driver], {
    cwd: opts.cwd,
    env: { ...process.env, ...(def.env ?? {}), ...(opts.env ?? {}) },
  });

  let buffer = "";
  let pending: ((r: ExecResult) => void) | null = null;
  let fatal = "";
  const fail = (msg: string) => {
    fatal = msg;
    if (pending) { const p = pending; pending = null; p({ ok: false, stdout: "", stderr: msg }); }
  };

  proc.stdout.on("data", (d) => {
    buffer += d.toString();
    let i: number;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (pending && line.trim()) {
        const resolve = pending;
        pending = null;
        try {
          const r = JSON.parse(line);
          resolve({
            ok: !!r.ok,
            stdout: String(r.stdout ?? ""),
            stderr: String(r.stderr ?? ""),
            displays: Array.isArray(r.displays) ? r.displays : [],
          });
        } catch {
          resolve({ ok: false, stdout: "", stderr: "session protocol error" });
        }
      }
    }
  });
  proc.on("error", (e) => fail(String(e)));

  return {
    exec(req: ExecRequest): Promise<ExecResult> {
      return new Promise((resolve) => {
        if (fatal) { resolve({ ok: false, stdout: "", stderr: fatal }); return; }
        pending = resolve;
        try {
          proc.stdin.write(Buffer.from(req.code, "utf8").toString("base64") + "\n");
        } catch (e) {
          pending = null;
          resolve({ ok: false, stdout: "", stderr: String(e) });
        }
      });
    },
    close() {
      try { proc.stdin.end(); proc.kill(); } catch { /* ignore */ }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Stateful adapter: cells of a supported language share a persistent process,
 * so variables (and inline `{lang} expr`) carry across cells — like
 * Quarto/Jupyter. Verified for python and node; R is experimental (needs
 * Rscript + jsonlite/base64enc). The Python driver also captures matplotlib
 * figures as image outputs. Unsupported languages fall back to stateless.
 */
export function createStatefulSubprocessAdapter(opts: LocalAdapterOptions = {}): RuntimeAdapter {
  const oneShot = createLocalSubprocessAdapter(opts);
  return {
    name: "stateful-subprocess",
    supports: (l: string) => oneShot.supports(l),
    exec: (req: ExecRequest) => oneShot.exec(req),
    createSession(language: string): RuntimeSession {
      const def = DRIVERS.find((d) => d.match(language));
      if (def) return createDriverSession(def, opts);
      return { exec: (req) => oneShot.exec(req), close() { /* stateless */ } };
    },
  };
}
