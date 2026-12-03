"use client";

import { useId } from "react";
import { DEMO_IDS, DEMO_SCENES, cleanDemo, type DemoConfig } from "../../../cms/demos";
import AdminSelect from "./AdminSelect";
import "./demo-studio.css";

export default function DemoFields({ value, onChange, disabled = false }: { value: DemoConfig; onChange: (value: DemoConfig) => void; disabled?: boolean }) {
  const id = useId();
  const update = (patch: Partial<DemoConfig>) => { const draft = { ...value, ...patch }; if (cleanDemo(draft)) onChange(draft); };
  return <div className="demo-fields">
    <AdminSelect label="Walkthrough" value={value.scene} disabled={disabled} options={DEMO_IDS.map(scene => ({ value: scene, label: DEMO_SCENES[scene].title }))} onValueChange={scene => update({ scene: scene as DemoConfig["scene"] })} />
    <AdminSelect label="Appearance" value={value.theme} disabled={disabled} options={[{ value: "auto", label: "Match the page" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} onValueChange={theme => update({ theme: theme as DemoConfig["theme"] })} />
    <label className="demo-caption-field" htmlFor={id}><span>Caption <span className="demo-optional">(optional)</span></span><input id={id} value={value.caption} maxLength={240} disabled={disabled} placeholder="What should the reader notice?" onChange={e => update({ caption: e.target.value.replace(/[\u0000-\u001f\u007f]/g, "") })} /></label>
  </div>;
}
