import { Node, type JSONContent, type MarkdownToken } from "@tiptap/core";
import { cleanDemo, demoMarkdown, parseDemoMarkdown } from "../../../../cms/demos";

export const ProductDemoBase = Node.create({
  name: "productDemo", group: "block", atom: true, draggable: true, selectable: true,
  addAttributes() {
    return {
      scene: { default: "rhythm", parseHTML: el => el.getAttribute("data-product-demo"), renderHTML: a => ({ "data-product-demo": a.scene }) },
      theme: { default: "auto", parseHTML: el => el.getAttribute("data-demo-theme") ?? "auto", renderHTML: a => ({ "data-demo-theme": a.theme }) },
      caption: { default: "", parseHTML: el => el.getAttribute("data-caption") ?? "", renderHTML: a => ({ "data-caption": a.caption }) },
    };
  },
  parseHTML: () => [{ tag: "div[data-product-demo]", getAttrs: el => cleanDemo({ scene: el.getAttribute("data-product-demo"), theme: el.getAttribute("data-demo-theme") ?? "auto", caption: el.getAttribute("data-caption") ?? "" }) ? null : false }],
  renderHTML: ({ HTMLAttributes }) => ["div", HTMLAttributes],
  markdownTokenizer: {
    name: "productDemo", level: "block", start: (src: string) => src.indexOf("<div data-product-demo="),
    tokenize: (src: string) => { const parsed = parseDemoMarkdown(src); return parsed ? { type: "productDemo", raw: parsed.raw, config: parsed.config } : undefined; },
  },
  parseMarkdown: (token: MarkdownToken) => ({ type: "productDemo", attrs: cleanDemo(token.config) ?? { scene: "rhythm", theme: "auto", caption: "" } }),
  renderMarkdown: (node: JSONContent) => { const value = cleanDemo(node.attrs); return value ? demoMarkdown(value) : ""; },
});
