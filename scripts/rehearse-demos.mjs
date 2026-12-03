// Run the installed StageShow rehearsal against a bundled Next.js scene.
// Upstream detects vendor CSS by /kit/ in its URL. Next bundles it into a
// hashed chunk, so its own Row rules are falsely reported as overrides.
// Preserve that exemption through the vendor's @layer stageshow instead.
// Our scene CSS is unlayered and remains subject to every original check.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = resolve(root, ".agents/skills/stageshow/scripts");
const target = resolve(root, ".audit/stageshow-checks");
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
const file = resolve(target, "film-checks.mjs");
const original = (await readFile(file, "utf8")).replace(/\r\n/g, "\n");
const before = "const walk = (list) => { for (const r of list) {\n      if (r.selectorText && r.style) {";
if (!original.includes(before)) throw new Error("StageShow checker changed; review the adapter before filming.");
await writeFile(file, original.replace(before, "const walk = (list) => { for (const r of list) {\n      if (r.constructor.name === 'CSSLayerBlockRule' && r.name === 'stageshow') continue;\n      if (r.selectorText && r.style) {"));
const child = spawn(process.execPath, [resolve(target, "film.mjs"), ...process.argv.slice(2)], { stdio: "inherit", cwd: root });
child.on("exit", code => { process.exitCode = code ?? 1; });
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
