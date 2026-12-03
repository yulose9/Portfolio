"use client";
import { useState } from "react";
import { Play } from "@phosphor-icons/react";
import { DEMO_SCENES, type DemoScene } from "../../../cms/demos";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from "../kit/dialog";
import { Button } from "../kit/button";
import DemoPlayer from "./DemoPlayer";
export default function WalkthroughButton({ scene, compact = false }: { scene: DemoScene; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button variant="ghost" size={compact ? "icon-sm" : "sm"} aria-label="Watch walkthrough" data-sound="select" />}><Play size={16} aria-hidden />{!compact && "Watch walkthrough"}</DialogTrigger>
    <DialogContent className="demo-dialog"><DialogTitle>{DEMO_SCENES[scene].title}</DialogTitle><DialogDescription>{DEMO_SCENES[scene].description}</DialogDescription>{open && <DemoPlayer key={scene} scene={scene} caption="" theme="auto" />}</DialogContent>
  </Dialog>;
}
