import { BookOpen, Check as CheckIcon, FileText, GripVertical, ArrowUpRight } from "lucide-react";
import type { DemoScene } from "../../../cms/demos";
import type { ReactNode } from "react";
import { Stage } from "./vendor/kit/stage";
import { Phone } from "./vendor/kit/phone";
import { useLook } from "./vendor/kit/looks";
import type { Act } from "./vendor/kit/act";
import { Window, Bar, Text } from "./vendor/kit/window";
import { Row } from "./vendor/kit/parts/Row";
import { Check } from "./vendor/kit/parts/Check";
import { Button } from "./vendor/kit/controls/Button";
import { Roll } from "./vendor/kit/motion/Roll";

type State = { beat: number; dx: number; dy: number; width: number; dragging: boolean; role: string };
const initial: State = { beat: 0, dx: 0, dy: 0, width: 116, dragging: false, role: "Developer" };
const poster: State = { ...initial, beat: 3, width: 208, role: "Design engineer" };
function Frame({ title, toolbar, children }: { title: string; toolbar: ReactNode; children: ReactNode }) {
  const { layout, theme } = useLook();
  return layout === "compact" ? <Phone width={334} frame="bare" dark={theme === "dark"} wallpaper="var(--ss-surface)" className="sd-phone"><div className="sd-mobile-bar"><Text>{title}</Text>{toolbar}</div>{children}</Phone> : <Window title={title} className="sd-window" toolbar={toolbar}>{children}</Window>;
}
async function finish(a: Act<State>) {
  await a.wait(1800);
  window.dispatchEvent(new Event("demo:finished"));
  window.parent.postMessage({ type: "demo:complete" }, location.origin);
}
const scripts: Record<DemoScene, (a: Act<State>) => Promise<void>> = {
  async rhythm(a) {
    await a.wait(650); await a.move("habit"); await a.wait(250);
    const from = a.center("habit"), to = a.center("slot");
    await a.drag(to, at => a.put({ dragging: true, dx: at.x - from.x, dy: at.y - from.y }), { duration: 1100 });
    await a.set({ beat: 1, dragging: false, dx: 0, dy: 0 });
    await a.wait(1000); await a.move("edge");
    const edge = a.center("edge");
    await a.drag({ x: edge.x + 92, y: edge.y }, at => a.put({ width: 116 + at.x - edge.x }), { duration: 1100 });
    await a.set({ beat: 2, width: 208 });
    await a.wait(1300); await a.move("done"); await a.click("done");
    await a.set({ beat: 3 }); await finish(a);
  },
  async publishing(a) {
    await a.wait(750); await a.move("import"); await a.click("import");
    await a.set({ beat: 1 }); await a.wait(1800);
    await a.move("preview"); await a.click("preview"); await a.set({ beat: 2 });
    await a.wait(1800); await a.move("publish"); await a.click("publish");
    await a.set({ beat: 3 }); await finish(a);
  },
  async study(a) {
    await a.wait(800); await a.move("route"); await a.click("route");
    await a.set({ beat: 1 }); await a.wait(1400);
    await a.move("choose"); await a.click("choose"); await a.set({ beat: 2 });
    await a.wait(1600); await a.move("studied"); await a.click("studied");
    await a.set({ beat: 3 }); await finish(a);
  },
  async appearance(a) {
    await a.wait(800); await a.move("role"); await a.click("role");
    await a.set({ role: "", beat: 1 }); await a.type("role", "Design engineer", { interval: 70 });
    await a.wait(1200); await a.move("review"); await a.click("review"); await a.set({ beat: 2 });
    await a.wait(1600); await a.move("save"); await a.click("save");
    await a.set({ beat: 3 }); await finish(a);
  },
};

function Rhythm({ s }: { s: State }) {
  return <Frame title="Your daily rhythm" toolbar={<Button variant="ghost">Today</Button>}>
    <div className="sd-body sd-rhythm">
      <div className="sd-heading">Make time for what matters.</div>
      <div className="sd-tray"><span className="sd-muted">From your protocol</span><div className="sd-habit-home">
        <div data-target="habit" data-cursor="grab" className="sd-habit" data-away={s.beat > 0 || undefined} data-lifted={s.dragging || undefined} style={{ transform: `translate(${s.dx}px, ${s.dy}px)` }}><GripVertical size={14} /><BookOpen size={16} />Learn AWS</div>
        <Bar w={78} h={8} r={4} tone={2} />
      </div></div>
      <div className="sd-time-labels"><span>9 AM</span><span>10 AM</span><span>11 AM</span><span>12 PM</span></div>
      <div className="sd-track"><div className="sd-existing">Morning walk</div><div data-target="slot" className="sd-slot" />
        <div className="sd-time-block" data-visible={s.beat > 0 || undefined} data-done={s.beat === 3 || undefined} style={{ width: s.width }}><BookOpen size={16} /><span>Learn AWS</span><span data-target="edge" data-cursor="ew-resize" className="sd-edge" /></div>
      </div>
      <Row className="sd-task" lead={<span data-target="done" data-cursor="pointer"><Check on={s.beat === 3} size={22} /></span>} title={<Text>Learn AWS</Text>} meta={<Roll>{s.beat >= 2 ? "10–11 AM" : "10–10:30 AM"}</Roll>} />
      <div className="sd-foot"><Roll variant="fade">{s.beat === 3 ? "A little progress, every day." : "A place for your next small step."}</Roll></div>
    </div>
  </Frame>;
}
function Publishing({ s }: { s: State }) {
  return <Frame title="Writing" toolbar={<Button data-target="publish" variant={s.beat === 3 ? "secondary" : "primary"} icon={s.beat === 3 ? <CheckIcon size={14} /> : undefined}>{s.beat === 3 ? "Published" : "Publish"}</Button>}>
    <div className="sd-body sd-publishing"><div className="sd-editor-tools"><Button data-target="import" icon={<FileText size={14} />}>Import Markdown</Button><Button data-target="preview" variant="ghost">Preview</Button></div>
      <div className="sd-paper" data-ready={s.beat >= 1 || undefined} data-preview={s.beat >= 2 || undefined}>
        <div className="sd-muted">Field notes</div><div className="sd-heading">Building with intention</div>
        <div className="sd-prose">Small decisions shape the things we make.</div>
        <Bar w="88%" h={7} r={3} /><Bar w="72%" h={7} r={3} /><div className="sd-rule" /><Bar w="82%" h={7} r={3} /><Bar w="65%" h={7} r={3} />
      </div>
      <div className="sd-foot"><Roll variant="fade">{s.beat === 3 ? "Your page is ready to share." : s.beat >= 2 ? "See it as your readers will." : "Your words, with their formatting intact."}</Roll></div>
    </div>
  </Frame>;
}
function Study({ s }: { s: State }) {
  return <Frame title="Study route" toolbar={<Button data-target="route" variant="ghost">Change route</Button>}>
    <div className="sd-body sd-study"><div className="sd-heading">AWS Cloud Practitioner</div>
      <div className="sd-study-progress"><Roll>{s.beat === 3 ? "8" : "7"}</Roll><span>of 28 study days</span></div>
      <div className="sd-route" aria-hidden>{Array.from({ length: 28 }, (_, i) => <i key={i} data-on={i < (s.beat === 3 ? 8 : 7) || undefined} />)}</div>
      <div className="sd-study-actions"><Button data-target="studied" variant={s.beat === 3 ? "primary" : "secondary"} icon={s.beat === 3 ? <CheckIcon size={16} /> : <BookOpen size={16} />}>{s.beat === 3 ? "Studied today" : "I studied today"}</Button></div>
      <div className="sd-foot">One session closer.</div>
      <div className="sd-route-menu" data-open={s.beat === 1 || undefined}><Row data-target="choose" data-cursor="pointer" lead={<BookOpen size={16} />} title={<Text>AWS Cloud Practitioner</Text>} /><Row lead={<Bar w={16} h={16} r={4} />} title={<Bar w={140} h={8} r={4} />} /></div>
    </div>
  </Frame>;
}
function Appearance({ s }: { s: State }) {
  return <Frame title="Website" toolbar={<Button data-target="save" variant="primary" icon={s.beat === 3 ? <CheckIcon size={14} /> : undefined}>{s.beat === 3 ? "Saved" : "Save changes"}</Button>}>
    <div className="sd-body sd-appearance"><div className="sd-profile-field"><div className="sd-muted">Your role</div><div data-target="role" data-cursor="text" className="sd-input">{s.role}</div><Button data-target="review" variant="ghost" trailingIcon={<ArrowUpRight size={14} />}>Review preview</Button></div>
      <div className="sd-profile-preview" data-preview={s.beat >= 2 || undefined}><div className="sd-muted">Hello, I’m Nazarene.</div><div className="sd-heading"><Roll variant="fade">{s.beat >= 2 ? "Design engineer" : "Developer"}</Roll></div><Bar w="90%" h={7} r={3} /><Bar w="70%" h={7} r={3} /><div className="sd-rule" /><Row title={<Text>Selected work</Text>} meta={<ArrowUpRight size={14} />} /></div>
    </div>
  </Frame>;
}
export default function DemoSceneView({ scene, started, theme }: { scene: DemoScene; started: boolean; theme: "light" | "dark" }) {
  return <Stage width={720} height={400} compact={{ below: 520, width: 358, height: 440 }} initial={initial} poster={poster} script={started ? scripts[scene] : undefined} play="once" theme={theme} className="sd" fill accent="#d78137" cursor={{ at: { wide: { x: 660, y: 350 }, compact: { x: 315, y: 390 } }, ripple: true }} tokens={{ "--ss-font": "var(--font-inter), Inter, sans-serif" }}>
    {s => scene === "rhythm" ? <Rhythm s={s} /> : scene === "publishing" ? <Publishing s={s} /> : scene === "study" ? <Study s={s} /> : <Appearance s={s} />}
  </Stage>;
}
