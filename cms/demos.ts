/** Authored product scenes only. No arbitrary URLs, scripts, or live records. */
export const DEMO_SCENES = {
  rhythm: { title: "Plan your daily rhythm", section: "Seneca", description: "Give a habit a place in your day, adjust its time, and mark it complete.", steps: ["Drag a habit onto the timeline", "Pull its edge to make room", "Mark the habit complete"] },
  publishing: { title: "From draft to published", section: "Writing & Projects", description: "Bring in Markdown, preview your page, and publish when it is ready.", steps: ["Import a Markdown document", "Preview the formatted page", "Publish the finished draft"] },
  study: { title: "Keep your study route moving", section: "Growth", description: "Choose a route, log a study day, and see your progress move forward.", steps: ["Choose what you are studying", "Log today's study session", "See your route advance"] },
  appearance: { title: "Make the site your own", section: "Website", description: "See how a change to your profile appears on your public website.", steps: ["Edit your role", "Review the preview", "Save your website settings"] },
} as const;
export type DemoScene = keyof typeof DEMO_SCENES;
export type DemoTheme = "auto" | "light" | "dark";
export type DemoConfig = { scene: DemoScene; caption: string; theme: DemoTheme };
export const DEMO_IDS = Object.keys(DEMO_SCENES) as DemoScene[];
export const isDemoScene = (value: unknown): value is DemoScene => typeof value === "string" && Object.hasOwn(DEMO_SCENES, value);
export function cleanDemo(value: unknown): DemoConfig | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!isDemoScene(v.scene)) return null;
  if (v.theme !== undefined && (typeof v.theme !== "string" || !["auto", "light", "dark"].includes(v.theme))) return null;
  if (v.caption !== undefined && (typeof v.caption !== "string" || v.caption.length > 240 || /[\u0000-\u001f\u007f]/.test(v.caption))) return null;
  return { scene: v.scene, theme: (v.theme ?? "auto") as DemoTheme, caption: String(v.caption ?? "").trim() };
}
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescape = (s: string) => s.replace(/&(amp|quot|lt|gt);/g, (_, key: string) => ({ amp: "&", quot: '"', lt: "<", gt: ">" })[key]!);
export function demoMarkdown(value: DemoConfig): string {
  const config = cleanDemo(value);
  if (!config) throw new Error("Invalid product demo.");
  return `<div data-product-demo="${config.scene}" data-demo-theme="${config.theme}" data-caption="${escape(config.caption)}"></div>`;
}
export function parseDemoMarkdown(source: string) {
  const match = /^<div data-product-demo="([a-z]+)" data-demo-theme="(auto|light|dark)" data-caption="([^"\n]{0,1500})"><\/div>(?:\n|$)/.exec(source);
  if (!match) return null;
  const config = cleanDemo({ scene: match[1], theme: match[2], caption: unescape(match[3]) });
  return config ? { raw: match[0], config } : null;
}
