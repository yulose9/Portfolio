import { notFound } from "next/navigation";
import { DEMO_IDS, DEMO_SCENES, isDemoScene } from "../../../cms/demos";
import DemoFrame from "../../components/demos/DemoFrame";

export const dynamicParams = false;
export const generateStaticParams = () => DEMO_IDS.map(scene => ({ scene }));
export async function generateMetadata({ params }: { params: Promise<{ scene: string }> }) {
  const { scene } = await params;
  return { title: isDemoScene(scene) ? DEMO_SCENES[scene].title : "Walkthrough", robots: { index: false, follow: false } };
}
export default async function DemoPage({ params }: { params: Promise<{ scene: string }> }) {
  const { scene } = await params;
  if (!isDemoScene(scene)) notFound();
  return <DemoFrame scene={scene} />;
}
