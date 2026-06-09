import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkDirective from "remark-directive";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import { visit } from "unist-util-visit";
import { parse as parseYaml } from "yaml";

export interface ExecRequest {
  language: string;
  code: string;
}
export interface ExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** Rich outputs (e.g. matplotlib figures): { mime, data } where data is base64 for images. */
  displays?: Array<{ mime: string; data: string }>;
}

/** A stateful session for one language: variables persist across exec calls. */
export interface RuntimeSession {
  exec(req: ExecRequest): Promise<ExecResult>;
  close(): Promise<void> | void;
}

/** Executes code. Implementation (subprocess, docker-compose, microVM) is swappable. */
export interface RuntimeAdapter {
  name: string;
  supports(language: string): boolean;
  exec(req: ExecRequest): Promise<ExecResult>;
  /** Optional stateful session per language; when present, cells share state. */
  createSession?(language: string): RuntimeSession;
}

/** Context handed to a block handler for one `{name}` block. */
export interface BlockContext {
  name: string;
  options: Record<string, unknown>;
  content: string;
  raw: string;
  frontmatter: Record<string, unknown>;
  /**
   * Opaque, consumer-defined render mode that handlers may branch on.
   * The engine never interprets this; mode-aware handlers branch on it.
   */
  mode?: string;
  /** Result of the handler's async `build()` step, if any (populated by `renderAsync`). */
  build?: unknown;
}

/** A handler owns one `{name}` block type. The core engine never knows what it means. */
export interface BlockHandler {
  name: string;
  parseOptions?(raw: string): { options: Record<string, unknown>; content: string };
  build?(ctx: BlockContext, runtime?: RuntimeAdapter): Promise<unknown>;
  /** Optional inline execution: given an inline `{lang} expr`, return text to interpolate. */
  inline?(expr: string, runtime?: RuntimeAdapter): Promise<string | undefined>;
  toHtml(ctx: BlockContext): string;
}

export interface RenderResult {
  frontmatter: Record<string, unknown>;
  html: string;
}

export interface RenderOptions {
  /** Opaque render mode passed to handlers. The engine defines no modes itself. */
  mode?: string;
}

const HANDLER_RE = /^\{([a-zA-Z0-9_-]+)\}$/;
const INLINE_RE = /^\{([a-zA-Z0-9_-]+)\}\s+([\s\S]+)$/;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function directiveToHast() {
  return (tree: unknown) => {
    visit(tree as never, (node: any) => {
      if (
        node.type === "containerDirective" ||
        node.type === "leafDirective" ||
        node.type === "textDirective"
      ) {
        const data = node.data || (node.data = {});
        const attrs = (node.attributes || {}) as Record<string, string>;
        const classes: string[] = [];
        if (typeof node.name === "string" && node.name) {
          if (node.name.startsWith("callout")) classes.push("callout", node.name);
          else classes.push(node.name);
        }
        if (attrs.class) classes.push(...attrs.class.split(/\s+/).filter(Boolean));
        const hProperties: Record<string, unknown> = {};
        const unique = [...new Set(classes)];
        if (unique.length) hProperties.className = unique;
        if (attrs.id) hProperties.id = attrs.id;
        for (const [k, v] of Object.entries(attrs)) {
          if (k !== "class" && k !== "id") hProperties[k] = v;
        }
        data.hName = node.type === "textDirective" ? "span" : "div";
        data.hProperties = hProperties;
      }
    });
  };
}

/**
 * The generic `.xmd` engine: parse, dispatch `{name}` blocks to registered
 * handlers, render. Knows nothing about specific block types, languages, or modes.
 */
export class XmdEngine {
  private handlers = new Map<string, BlockHandler>();
  private runtimes: RuntimeAdapter[] = [];

  /** Register a handler. Warns when it replaces an existing one (override). */
  registerBlock(handler: BlockHandler): this {
    if (this.handlers.has(handler.name)) {
      console.warn(`[xmd] handler "${handler.name}" overridden by a later registration`);
    }
    this.handlers.set(handler.name, handler);
    return this;
  }

  /**
   * Register a runtime adapter. Like handlers, the engine routes each language
   * to the first registered adapter whose `supports()` matches.
   */
  registerRuntime(adapter: RuntimeAdapter): this {
    this.runtimes.push(adapter);
    return this;
  }

  hasBlock(name: string): boolean {
    return this.handlers.has(name);
  }

  splitFrontmatter(src: string): { frontmatter: Record<string, unknown>; body: string } {
    const m = src.match(/^\s*---\n([\s\S]*?)\n---\n?/);
    if (!m) return { frontmatter: {}, body: src };
    let frontmatter: Record<string, unknown> = {};
    try {
      frontmatter = (parseYaml(m[1]) as Record<string, unknown>) ?? {};
    } catch {
      frontmatter = {};
    }
    return { frontmatter, body: src.slice(m[0].length) };
  }

  defaultParseOptions(raw: string): { options: Record<string, unknown>; content: string } {
    const lines = raw.split("\n");
    const optLines: string[] = [];
    const body: string[] = [];
    let inHeader = true;
    for (const line of lines) {
      const m = line.match(/^\s*#\|\s?(.*)$/);
      if (inHeader && m) optLines.push(m[1]);
      else {
        inHeader = false;
        body.push(line);
      }
    }
    let options: Record<string, unknown> = {};
    if (optLines.length) {
      try {
        options = (parseYaml(optLines.join("\n")) as Record<string, unknown>) ?? {};
      } catch {
        options = {};
      }
    }
    return { options, content: body.join("\n").replace(/^\n+/, "") };
  }

  private makeContext(
    node: any,
    name: string,
    frontmatter: Record<string, unknown>,
    mode: string | undefined,
  ): { ctx: BlockContext; handler?: BlockHandler } {
    const handler = this.handlers.get(name);
    const parsed = handler?.parseOptions
      ? handler.parseOptions(node.value)
      : this.defaultParseOptions(node.value);
    const ctx: BlockContext = {
      name,
      options: parsed.options,
      content: parsed.content,
      raw: node.value,
      frontmatter,
      mode,
    };
    return { ctx, handler };
  }

  private emit(node: any, html: string): void {
    node.type = "html";
    node.value = html;
    delete node.lang;
    delete node.meta;
  }

  private unhandled(name: string, value: string): string {
    return `<pre class="xmd-unhandled" data-block="${name}"><code>${escapeHtml(value)}</code></pre>`;
  }

  private blockPlugin(frontmatter: Record<string, unknown>, mode: string | undefined) {
    const engine = this;
    return () => (tree: unknown) => {
      visit(tree as never, "code", (node: any) => {
        const lm = String(node.lang ?? "").match(HANDLER_RE);
        if (!lm) return;
        const { ctx, handler } = engine.makeContext(node, lm[1], frontmatter, mode);
        engine.emit(node, handler ? handler.toHtml(ctx) : engine.unhandled(lm[1], node.value));
      });
      visit(tree as never, "inlineCode", (node: any) => {
        const m = String(node.value ?? "").match(INLINE_RE);
        if (m) node.value = m[2]; // sync render: no execution -> show the expression as code
      });
    };
  }

  private asyncBlockPlugin(
    frontmatter: Record<string, unknown>,
    runtime: RuntimeAdapter | undefined,
    mode: string | undefined,
  ) {
    const engine = this;
    type Job =
      | { kind: "block"; node: any; name: string }
      | { kind: "inline"; node: any; lang: string; expr: string };
    return () => async (tree: unknown) => {
      // Collect block + inline executable nodes in a single document-order pass.
      const jobs: Job[] = [];
      visit(tree as never, (node: any) => {
        if (node.type === "code") {
          const lm = String(node.lang ?? "").match(HANDLER_RE);
          if (lm) jobs.push({ kind: "block", node, name: lm[1] });
        } else if (node.type === "inlineCode") {
          const m = String(node.value ?? "").match(INLINE_RE);
          if (m) jobs.push({ kind: "inline", node, lang: m[1], expr: m[2] });
        }
      });
      // Execute in document order so state flows correctly across blocks and inlines.
      for (const job of jobs) {
        if (job.kind === "block") {
          const { ctx, handler } = engine.makeContext(job.node, job.name, frontmatter, mode);
          if (handler?.build) ctx.build = await handler.build(ctx, runtime);
          engine.emit(job.node, handler ? handler.toHtml(ctx) : engine.unhandled(job.name, job.node.value));
        } else {
          const handler = engine.handlers.get(job.lang);
          const result = handler?.inline ? await handler.inline(job.expr, runtime) : undefined;
          if (result !== undefined) {
            job.node.type = "text";
            job.node.value = result;
          } else {
            job.node.value = job.expr;
          }
        }
      }
    };
  }

  render(src: string, opts: RenderOptions = {}): RenderResult {
    const { frontmatter, body } = this.splitFrontmatter(src);
    const html = String(
      unified()
        .use(remarkParse)
        .use(remarkDirective)
        .use(directiveToHast)
        .use(this.blockPlugin(frontmatter, opts.mode))
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeRaw)
        .use(rehypeStringify)
        .processSync(body),
    );
    return { frontmatter, html };
  }

  async renderAsync(
    src: string,
    opts: RenderOptions & { runtime?: RuntimeAdapter; runtimes?: RuntimeAdapter[] } = {},
  ): Promise<RenderResult> {
    const { frontmatter, body } = this.splitFrontmatter(src);

    // Resolve the adapter list: explicit opts win, else engine-registered ones.
    const adapters =
      opts.runtimes ?? (opts.runtime ? [opts.runtime] : undefined) ?? this.runtimes;
    const pick = (language: string) => adapters.find((a) => a.supports(language));

    // Route each language to its adapter; keep one persistent session per
    // language for session-capable adapters (state across cells).
    const sessions = new Map<string, RuntimeSession>();
    const router: RuntimeAdapter = {
      name: "router",
      supports: (l: string) => !!pick(l),
      exec: (req: ExecRequest) => {
        const adapter = pick(req.language);
        if (!adapter) {
          return Promise.resolve({
            ok: false,
            stdout: "",
            stderr: `no runtime adapter for language: ${req.language}`,
          });
        }
        if (adapter.createSession) {
          let session = sessions.get(req.language);
          if (!session) {
            session = adapter.createSession(req.language);
            sessions.set(req.language, session);
          }
          return session.exec(req);
        }
        return adapter.exec(req);
      },
    };

    try {
      const file = await unified()
        .use(remarkParse)
        .use(remarkDirective)
        .use(directiveToHast)
        .use(this.asyncBlockPlugin(frontmatter, router, opts.mode))
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeRaw)
        .use(rehypeStringify)
        .process(body);
      return { frontmatter, html: String(file) };
    } finally {
      for (const s of sessions.values()) await s.close();
    }
  }
}
