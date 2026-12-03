"use client";

import { useRef, useState } from "react";
import { Copy, FilmStrip, Plus } from "@phosphor-icons/react";
import { DEMO_SCENES, demoMarkdown, type DemoConfig } from "../../../cms/demos";
import DemoPlayer from "../../components/demos/DemoPlayer";
import { Button } from "../../components/kit/button";
import { Tabs, TabsList, TabsTrigger } from "../../components/kit/tabs";
import { playSound } from "../../components/ui/sound";
import { call, type Draft } from "./api";
import DemoFields from "./DemoFields";
import PageHeader from "./PageHeader";
import "./demo-studio.css";

export default function DemoStudio() {
  const [config, setConfig] = useState<DemoConfig>({ scene: "rhythm", theme: "auto", caption: "" });
  const [size, setSize] = useState("desktop");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef(false);
  const request = useRef({ key: "", id: "" });
  const create = async (scope: "writing" | "projects") => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setNotice("");
    const body = demoMarkdown(config), title = DEMO_SCENES[config.scene].title;
    const key = JSON.stringify({ scope, body, title });
    if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() };
    try {
      const { post } = await call<{ post: Draft }>("/posts", { method: "POST", body: JSON.stringify({ title, body, requestId: request.current.id }), headers: { "Content-Type": "application/json" } }, scope);
      playSound("success");
      // Admin routing is query/history based, not an App Router route change.
      // Reload also resets the API workspace before the new editor mounts.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/admin?${new URLSearchParams({ section: scope, post: post.id })}`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not create the draft. Try again."); }
    finally { pending.current = false; setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(demoMarkdown(config)); setNotice("Copied. Paste into a Writing or Project editor to insert the demo."); playSound("success"); }
    catch { setNotice("Clipboard access was blocked. In your editor, type /demo to add a walkthrough."); }
  };
  return <div className="cc-page demo-studio">
    <PageHeader title="Demo Studio" icon={<FilmStrip size={24} />} subtitle="Show how it works, one small story at a time." />
    <div className="demo-studio-layout">
      <section className="demo-studio-settings" aria-label="Demo settings"><DemoFields value={config} onChange={setConfig} disabled={busy} />
        <p className="demo-studio-note">These walkthroughs use sample content. Your live records stay untouched.</p>
        <div className="demo-studio-actions"><Button disabled={busy} onClick={() => void create("writing")}><Plus size={16} />New Writing draft</Button><Button variant="secondary" disabled={busy} onClick={() => void create("projects")}><Plus size={16} />New Project draft</Button><Button variant="ghost" disabled={busy} onClick={() => void copy()}><Copy size={16} />Copy demo block</Button></div>
        <p className="demo-studio-note">For an existing page, paste the copied block or type <kbd>/demo</kbd> in the editor. Change the scene and caption there.</p>
        <p className="demo-studio-notice" role="status">{busy ? "Creating your draft…" : notice}</p>
      </section>
      <section className="demo-studio-preview" aria-label="Walkthrough preview"><Tabs value={size} onValueChange={setSize}><TabsList aria-label="Preview size"><TabsTrigger value="desktop">Desktop</TabsTrigger><TabsTrigger value="mobile">Phone</TabsTrigger></TabsList></Tabs><div className="demo-preview-size" data-size={size}><DemoPlayer key={config.scene} {...config} /></div></section>
    </div>
  </div>;
}
