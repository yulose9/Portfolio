import test from "node:test";
import assert from "node:assert/strict";
import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import { ProductDemoBase } from "../app/admin/ui/extensions/demo-schema.ts";
import { DEMO_IDS, cleanDemo, demoMarkdown, parseDemoMarkdown } from "../cms/demos.ts";
import { markdownToTree } from "../cms/render.ts";
import { cleanEditorDocument, copyEditorDocument } from "../cms/editor-document.ts";
import { createPlayback, createFrameDriver } from "../app/components/demos/vendor/playback.ts";

const manager = new MarkdownManager({ extensions: [StarterKit, ProductDemoBase] });
const all = tree => (tree.children ?? []).flatMap(node => [node, ...all(node)]);

test("every curated scene survives Markdown, saved editor data, and document copies", async () => {
  for (const scene of DEMO_IDS) {
    const config = { scene, theme: "dark", caption: 'A "small" step & <a big idea>' };
    const md = demoMarkdown(config);
    assert.deepEqual(parseDemoMarkdown(md)?.config, config);
    const doc = manager.parse(md);
    assert.equal(doc.content[0].type, "productDemo");
    assert.deepEqual(doc.content[0].attrs, config);
    const serialized = manager.serialize(doc);
    assert.deepEqual(manager.parse(serialized), doc);
    const stored = cleanEditorDocument({ version: 1, markdown: serialized, doc }, serialized);
    assert.deepEqual(copyEditorDocument(stored), stored);
    const tree = await markdownToTree(serialized);
    const demo = all(tree).find(node => node.tagName === "x-product-demo");
    assert.deepEqual(demo.properties, { dataScene: scene, dataTheme: "dark", dataCaption: config.caption });
    assert.equal(all(tree).filter(node => node.tagName === "script" || node.tagName === "iframe").length, 0);
  }
});

test("demo schema rejects script destinations, oversized captions and invalid configuration", async () => {
  for (const input of [null, [], { scene: "https://evil.example" }, { scene: "__proto__" }, { scene: "rhythm", caption: "x".repeat(241) }, { scene: "rhythm", caption: "x\u0000y" }, { scene: "rhythm", theme: { toString: () => "auto" } }]) assert.equal(cleanDemo(input), null);
  assert.throws(() => cleanEditorDocument({ version: 1, markdown: "", doc: { type: "doc", content: [{ type: "productDemo", attrs: { scene: "unknown" } }] } }, ""), /Invalid product demo/);
  const hostile = '<div data-product-demo="javascript:alert(1)" data-caption="x" onclick="alert(1)"><script>alert(1)</script></div>';
  const nodes = all(await markdownToTree(hostile));
  assert.equal(nodes.some(n => ["script", "iframe", "x-product-demo"].includes(n.tagName)), false);
  assert.equal(nodes.some(n => n.properties?.onClick), false);
});

test("playback pauses its own clock, bounds stalled frames, and ignores invalid speed", async () => {
  const frames = []; let now = 0; let hidden = false;
  const clock = { fps: 60, step: async () => frames.push("step"), advance: async n => frames.push(n), flushLayout: async () => frames.push("layout") };
  const playback = createPlayback(clock, { now: () => now, hidden: () => hidden, onFrame() {}, onError(e) { throw e; } });
  playback.set({ playing: true, visible: true }); now = 16; await playback.tick(now);
  assert.deepEqual(frames, [16]);
  playback.set({ playing: false }); now = 32; await playback.tick(now);
  assert.deepEqual(frames, [16]);
  await playback.place(); assert.deepEqual(frames, [16, "layout"]);
  playback.set({ playing: true, speed: 999 }); now = 5000; await playback.tick(now);
  assert.equal(frames.at(-1), 100);
  hidden = true; now += 16; await playback.tick(now); assert.equal(frames.length, 3);
  hidden = false; playback.set({ visible: false }); await playback.tick(now + 16); assert.equal(frames.length, 3);
});

test("frame driver cancels outstanding work on pause and disposal", () => {
  let running = true; let requests = 0; const cancelled = [];
  const driver = createFrameDriver({ running: () => running, tick: async () => {}, request: () => ++requests, cancel: id => cancelled.push(id) });
  driver.sync(); driver.sync(); assert.equal(requests, 1);
  running = false; driver.sync(); assert.deepEqual(cancelled, [1]);
  running = true; driver.sync(); assert.equal(requests, 2);
  driver.dispose(); driver.sync(); assert.deepEqual(cancelled, [1, 2]); assert.equal(requests, 2);
});
