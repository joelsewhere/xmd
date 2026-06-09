import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuntimeAdapter, ExecRequest, ExecResult } from "../core/engine.js";

const DEFAULT_LANGS: Record<string, { cmd: string; ext: string }> = {
  python: { cmd: "python3", ext: "py" },
  python3: { cmd: "python3", ext: "py" },
  r: { cmd: "Rscript", ext: "R" },
  R: { cmd: "Rscript", ext: "R" },
  javascript: { cmd: "node", ext: "js" },
  js: { cmd: "node", ext: "js" },
  node: { cmd: "node", ext: "js" },
  bash: { cmd: "bash", ext: "sh" },
  sh: { cmd: "bash", ext: "sh" },
};

export interface LocalAdapterOptions {
  /**
   * Override the command per language. A string is an executable
   * (`"./.venv/bin/python"`); an array lets you wrap it
   * (`["conda", "run", "-n", "env", "python"]`). The cell file is appended.
   */
  commands?: Record<string, string | string[]>;
  /** Working directory for executed cells. */
  cwd?: string;
  /** Extra environment variables (merged over process.env). */
  env?: Record<string, string>;
  /** Per-cell timeout in ms (default 10000). */
  timeoutMs?: number;
}

/**
 * Runs each cell as a local subprocess. STATELESS — every cell is a fresh
 * process, so variables do not persist across cells. For stateful execution
 * (a persistent kernel), implement a different RuntimeAdapter.
 */
export function createLocalSubprocessAdapter(opts: LocalAdapterOptions = {}): RuntimeAdapter {
  const overrides = opts.commands ?? {};
  const timeout = opts.timeoutMs ?? 10_000;

  function resolve(language: string): { cmd: string; pre: string[]; ext: string } | undefined {
    const base = DEFAULT_LANGS[language];
    const override = overrides[language];
    const ext = base?.ext ?? "txt";
    if (override) {
      const parts = Array.isArray(override) ? override : [override];
      return { cmd: parts[0], pre: parts.slice(1), ext };
    }
    return base ? { cmd: base.cmd, pre: [], ext } : undefined;
  }

  return {
    name: "local-subprocess",
    supports: (language: string) => !!resolve(language),
    exec(req: ExecRequest): Promise<ExecResult> {
      return new Promise((resolve_) => {
        const spec = resolve(req.language);
        if (!spec) {
          resolve_({ ok: false, stdout: "", stderr: `unsupported language: ${req.language}` });
          return;
        }
        const dir = mkdtempSync(join(tmpdir(), "xmd-"));
        const file = join(dir, `cell.${spec.ext}`);
        writeFileSync(file, req.code);
        const cleanup = () => rmSync(dir, { recursive: true, force: true });
        const proc = spawn(spec.cmd, [...spec.pre, file], {
          timeout,
          cwd: opts.cwd,
          env: { ...process.env, ...(opts.env ?? {}) },
        });
        let stdout = "";
        let stderr = "";
        proc.stdout.on("data", (d) => (stdout += d));
        proc.stderr.on("data", (d) => (stderr += d));
        proc.on("close", (code) => {
          cleanup();
          resolve_({ ok: code === 0, stdout, stderr });
        });
        proc.on("error", (e) => {
          cleanup();
          resolve_({ ok: false, stdout: "", stderr: String(e) });
        });
      });
    },
  };
}

/** Default adapter using interpreters found on PATH. */
export const localSubprocessAdapter = createLocalSubprocessAdapter();
