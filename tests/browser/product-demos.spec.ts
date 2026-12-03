import { test, expect, type Page } from "@playwright/test";

async function fixture(page: Page) {
  let draft: Record<string, unknown> = { id: "demotest1234", title: "Demo", slug: "demo", dek: "", icon: null, authors: [], fonts: null, page: true, ogImage: null, tags: [], cover: null, body: "", status: "draft", dirty: true, publishAt: null, publishedAt: null, liveSlug: null, redirectFrom: [], createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z" };
  const creates: string[] = [];
  await page.route("**/api/admin/**", async route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method();
    let json: unknown = {};
    if (path.endsWith("/me")) json = { email: "test@example.com", github: true, storage: true };
    else if (path.endsWith("/pulse")) json = { at: null, id: null, version: draft.updatedAt };
    else if (path.endsWith("/folders")) json = { value: { folders: [], assignments: {} }, base: null };
    else if (path.endsWith("/references")) json = { incoming: [], outgoing: [] };
    else if (path.endsWith("/research")) json = { items: [] };
    else if (path.endsWith("/posts")) {
      if (method === "POST") { creates.push(path); draft = { ...draft, ...route.request().postDataJSON() }; json = { post: draft }; }
      else json = { posts: draft.body ? [draft] : [] };
    } else if (path.endsWith("/posts/demotest1234")) {
      if (method === "PUT") draft = { ...draft, ...route.request().postDataJSON(), updatedAt: new Date().toISOString() };
      json = { post: draft, snapshotted: false };
    }
    await route.fulfill({ json });
  });
  return { draft: () => draft, creates };
}

test("studio playback pauses, resumes, replays and leaves the host clock alone", async ({ page }, info) => {
  test.setTimeout(90000);
  await fixture(page);
  await page.goto("/admin?section=demos");
  await expect(page.getByRole("heading", { name: "Demo Studio" })).toBeVisible();
  const player = page.locator(".product-demo");
  await player.scrollIntoViewIfNeeded();
  await expect(player.getByRole("button", { name: "Play walkthrough", exact: true })).toBeEnabled();
  const iframe = page.frames().find(f => f.url().includes("/demos/rhythm"))!;
  const clock = () => iframe.evaluate(() => (window as unknown as { __stageshow: { clock: { now(): number } } }).__stageshow.clock.now());
  await player.getByRole("button", { name: "Play walkthrough", exact: true }).click();
  await expect.poll(clock).toBeGreaterThan(1400);
  await player.getByRole("button", { name: "Pause walkthrough" }).click();
  await page.waitForTimeout(100);
  const paused = await clock();
  const hostBefore = await page.evaluate(() => performance.now());
  await page.waitForTimeout(300);
  expect(await clock()).toBe(paused);
  expect(await page.evaluate(() => performance.now()) - hostBefore).toBeGreaterThan(200);
  expect(await page.evaluate(() => "__stageshow" in window)).toBe(false);
  await player.getByRole("button", { name: "Play walkthrough", exact: true }).click();
  await expect(player.getByRole("button", { name: "Replay completed walkthrough" })).toBeVisible({ timeout: 25000 });
  await page.screenshot({ path: info.outputPath("demo-studio.png"), fullPage: true });
  await player.getByRole("button", { name: "Replay completed walkthrough" }).click();
  await expect(player.getByRole("button", { name: "Pause walkthrough" })).toBeEnabled();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(player.getByRole("button", { name: "Play walkthrough", exact: true })).toBeDisabled();
  await expect(player.getByRole("status")).toHaveText("Still preview · reduced motion");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

for (const scope of ["writing", "projects"] as const) test(`create ${scope} draft, edit its demo, save and reload`, async ({ page }, info) => {
  test.setTimeout(90000);
  const data = await fixture(page);
  await page.goto("/admin?section=demos");
  await page.getByRole("combobox", { name: "Walkthrough", exact: true }).click();
  await page.getByRole("option", { name: "Keep your study route moving" }).click();
  await page.getByLabel("Caption (optional)").fill("One session at a time.");
  await page.getByRole("button", { name: scope === "writing" ? "New Writing draft" : "New Project draft" }).click();
  await expect(page).toHaveURL(new RegExp(`section=${scope}&post=demotest1234`));
  await expect(page.locator(".editor-product-demo")).toBeVisible({ timeout: 45000 });
  expect(data.creates).toEqual([scope === "projects" ? "/api/admin/projects/posts" : "/api/admin/posts"]);
  const demo = page.locator(".editor-product-demo");
  await demo.getByLabel("Caption (optional)").fill("Every small step counts.");
  await demo.getByRole("combobox", { name: "Appearance" }).click();
  await page.getByRole("option", { name: "Dark", exact: true }).click();
  await expect.poll(() => String(data.draft().body)).toContain('data-demo-theme="dark"');
  await expect.poll(() => String(data.draft().body)).toContain("Every small step counts.");
  const doc = data.draft().editorDocument as { doc: { content: { type: string }[] } };
  expect(doc.doc.content.some(n => n.type === "productDemo")).toBe(true);
  await page.reload();
  await expect(demo.getByLabel("Caption (optional)")).toHaveValue("Every small step counts.");
  await expect(demo.getByRole("combobox", { name: "Appearance" })).toHaveText("Dark");
  await demo.screenshot({ path: info.outputPath(`${scope}-demo-editor.png`) });
});
