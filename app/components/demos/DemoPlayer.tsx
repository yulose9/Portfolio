"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, Pause, Play } from "@phosphor-icons/react";
import { DEMO_SCENES, type DemoConfig } from "../../../cms/demos";
import { Button } from "../kit/button";
import "./player.css";

/** A fixed, same-origin scene. Playback never reaches the host's clock or data. */
export default function DemoPlayer({ scene, caption = "", theme = "auto" }: DemoConfig) {
  const frame = useRef<HTMLIFrameElement>(null);
  const host = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState(false);
  const [revision, setRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [visible, setVisible] = useState(false);
  const [appearance, setAppearance] = useState("light");
  const [error, setError] = useState(false);
  const [ended, setEnded] = useState(false);
  const metadata = DEMO_SCENES[scene];
  const controls = useRef({ playing, visible, theme: appearance });
  useEffect(() => {
    const sync = () => setAppearance(theme === "auto" ? (document.documentElement.dataset.theme === "dark" ? "dark" : "light") : theme);
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [theme]);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setReduced(media.matches); if (media.matches) setPlaying(false); };
    sync(); media.addEventListener("change", sync);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (host.current) observer.observe(host.current);
    return () => { observer.disconnect(); media.removeEventListener("change", sync); };
  }, []);
  useEffect(() => {
    controls.current = { playing: playing && !reduced, visible, theme: appearance };
    frame.current?.contentWindow?.postMessage({ type: "demo:controls", ...controls.current }, location.origin);
  }, [playing, visible, appearance, ready, reduced]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "demo:ready") {
        setReady(true); setError(false);
        frame.current?.contentWindow?.postMessage({ type: "demo:controls", ...controls.current }, location.origin);
      }
      if (event.data?.type === "demo:complete") { setPlaying(false); setEnded(true); }
      if (event.data?.type === "demo:error") { setError(true); setPlaying(false); }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  const replay = () => { setReady(false); setError(false); setEnded(false); setRevision(v => v + 1); setPlaying(!reduced); };
  return <figure ref={host} className="product-demo" aria-label={metadata.title}>
    <div className="demo-viewport">
      <iframe key={`${scene}-${revision}`} ref={frame} src={`/demos/${scene}/`} title={`${metadata.title} — sample demonstration`} loading="lazy" tabIndex={-1} onError={() => setError(true)} />
    </div>
    <div className="demo-transport">
      <div className="demo-transport-buttons">
        <Button size="sm" variant="secondary" disabled={!ready || reduced || error} onClick={() => ended ? replay() : setPlaying(v => !v)} aria-label={playing ? "Pause walkthrough" : ended ? "Replay completed walkthrough" : "Play walkthrough"} data-sound="select">
          {playing ? <Pause size={16} aria-hidden /> : <Play size={16} weight="fill" aria-hidden />}{playing ? "Pause" : ended ? "Replay" : "Play"}
        </Button>
        <Button size="icon-sm" variant="ghost" disabled={reduced} onClick={replay} aria-label="Replay walkthrough" data-sound="select"><ArrowCounterClockwise size={17} aria-hidden /></Button>
      </div>
      <span className="demo-status" role="status">{error ? "Unable to load. Try replay." : reduced ? "Still preview · reduced motion" : ready ? "Sample walkthrough" : "Loading preview…"}</span>
    </div>
    {caption && <figcaption>{caption}</figcaption>}
    <details className="demo-transcript"><summary>Walkthrough steps</summary><ol>{metadata.steps.map(step => <li key={step}>{step}</li>)}</ol></details>
  </figure>;
}
