"use client";

import { useEffect, useState } from "react";
import type { DemoScene } from "../../../cms/demos";
import { clock, installVirtualClock } from "./vendor/kit/clock";
import { createFrameDriver, createPlayback } from "./vendor/playback";
import DemoSceneView from "./scenes";
import "./scenes.css";

// This module is only loaded by /demos/[scene], never in the admin window.
let runtime: ReturnType<typeof makeRuntime> | undefined;
function makeRuntime() {
  const request = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const now = performance.now.bind(performance);
  const externalClock = Boolean(clock.recording);
  const virtual = installVirtualClock({ onLayout: () => { void playback.place(); } });
  const playback = createPlayback(virtual, {
    now, hidden: () => document.hidden, onFrame: () => {},
    onError: () => window.parent.postMessage({ type: "demo:error" }, location.origin),
  });
  playback.set({ playing: false, visible: true });
  return { request, cancel, playback, externalClock };
}

export default function DemoFrame({ scene }: { scene: DemoScene }) {
  const [mounted, setMounted] = useState(false);
  const [started, setStarted] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const host = runtime ??= makeRuntime();
    const driver = createFrameDriver({ running: host.playback.isPlaying, tick: host.playback.tick, request: host.request, cancel: host.cancel });
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { void host.playback.place(); if (!host.externalClock) driver.sync(); };
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== "demo:controls") return;
      const value = event.data;
      if (typeof value.playing !== "boolean" || typeof value.visible !== "boolean" || !["light", "dark"].includes(value.theme)) return;
      setTheme(value.theme);
      if (value.playing && !media.matches) setStarted(true);
      host.playback.set({ playing: value.playing && !media.matches, visible: value.visible });
      sync();
    };
    const reduce = () => { if (media.matches) host.playback.set({ playing: false }); sync(); };
    const finish = () => { host.playback.set({ playing: false }); sync(); };
    window.addEventListener("message", receive);
    window.addEventListener("demo:finished", finish);
    document.addEventListener("visibilitychange", sync);
    media.addEventListener("change", reduce);
    // The scene must mount after the iframe's virtual clock is installed.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    // Direct visits are a rehearsal surface; embedded scenes wait for Play.
    if (window.parent === window && !media.matches) {
      setStarted(true); host.playback.set({ playing: true, visible: true });
    }
    window.parent.postMessage({ type: "demo:ready" }, location.origin);
    sync();
    return () => {
      driver.dispose(); host.playback.set({ playing: false });
      window.removeEventListener("message", receive);
      window.removeEventListener("demo:finished", finish);
      document.removeEventListener("visibilitychange", sync);
      media.removeEventListener("change", reduce);
    };
  }, []);
  return <main aria-label="Sample product walkthrough" className="demo-frame">{mounted && <DemoSceneView key={started ? "playing" : "poster"} scene={scene} started={started} theme={theme} />}</main>;
}
