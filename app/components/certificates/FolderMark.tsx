import {
  SiCisco,
  SiCloudbees,
  SiComptia,
  SiConsul,
  SiGithub,
  SiGitlab,
  SiGrafana,
  SiHashicorp,
  SiJavascript,
  SiJenkins,
  SiLinux,
  SiLinuxfoundation,
  SiOpenjdk,
  SiPrometheus,
  SiPython,
  SiRedhat,
  SiTerraform,
  SiUbuntu,
  SiVault,
} from "@icons-pack/react-simple-icons";
import { Bank, Certificate, ChartLine, Code } from "@phosphor-icons/react/dist/ssr";
// Phosphor has no router glyph.
import { Router } from "lucide-react";

import type { CertificateFolder } from "../../lib/certificates";

type Glyph = React.ComponentType<{ size?: number; color?: string; "aria-hidden"?: "true" }>;

/** Each folder's own mark, in its brand color. Mixed-vendor folders get a plain icon. */
const FOLDER_MARKS: Record<string, [Glyph, string]> = {
  github: [SiGithub, "#0d1117"],
  gitlab: [SiGitlab, "#e24329"],
  hashicorp: [SiHashicorp, "#000000"],
  linux: [SiLinux, "#1a1a1a"],
  jenkins: [SiJenkins, "#d33833"],
  network: [Router as Glyph, "#0b6e99"],
  monitoring: [ChartLine as Glyph, "#0f766e"],
  programming: [Code as Glyph, "#306998"],
  civil: [Bank as Glyph, "#1e3a5f"],
};

/** A certificate's vendor, where a folder holds more than one. */
const VENDOR_MARKS: [RegExp, Glyph, string][] = [
  [/terraform/i, SiTerraform, "#7b42bc"],
  [/vault/i, SiVault, "#000000"],
  [/consul/i, SiConsul, "#dc477d"],
  [/red hat/i, SiRedhat, "#ee0000"],
  [/ubuntu/i, SiUbuntu, "#e95420"],
  [/linux foundation/i, SiLinuxfoundation, "#003764"],
  [/comptia/i, SiComptia, "#c8202f"],
  [/cisco/i, SiCisco, "#1ba0d7"],
  [/prometheus/i, SiPrometheus, "#e6522c"],
  [/grafana/i, SiGrafana, "#f46800"],
  [/python|pcep/i, SiPython, "#3776ab"],
  [/javascript|jse/i, SiJavascript, "#000000"],
  [/java se/i, SiOpenjdk, "#000000"],
  [/cloudbees/i, SiCloudbees, "#000000"],
];

/*
 * The issuer's real mark, on a white sticker. Vendor logos come from Simple
 * Icons; AWS, Google's 2025 G and Azure's official logos from Wikimedia Commons.
 */
export default function FolderMark({
  folder,
  title,
  size = 24,
}: {
  folder: CertificateFolder;
  /** Set for one certificate, to use its vendor's mark inside a mixed folder. */
  title?: string;
  size?: number;
}) {
  const vendor = title ? VENDOR_MARKS.find(([match]) => match.test(title)) : undefined;
  if (vendor) {
    const [, Mark, color] = vendor;
    return <Mark size={size} color={color} aria-hidden="true" />;
  }
  const known = FOLDER_MARKS[folder.id];
  if (known) {
    const [Mark, color] = known;
    return <Mark size={size} color={color} aria-hidden="true" />;
  }
  const src =
    folder.id === "aws"
      ? "/images/certifications/aws.svg"
      : folder.id === "google"
        ? "/images/certifications/google-g.svg"
        : folder.id === "azure"
          ? "/images/certifications/azure.svg"
          : null;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={30} height={30} className="cf-mark-img" />;
  }
  return <Certificate size={size} weight="light" color="#3f3f46" aria-hidden="true" />;
}
