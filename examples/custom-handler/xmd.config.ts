import type { BlockHandler } from "@xmd/engine";

// A custom block: ```{badge}``` renders a styled span from its content + options.
const badge: BlockHandler = {
  name: "badge",
  toHtml: (ctx) =>
    `<span class="badge" data-kind="${ctx.options.kind ?? "info"}">${ctx.content.trim()}</span>`,
};

export default { handlers: [badge] };
