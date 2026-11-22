import { SiGithub, SiTerraform } from "@icons-pack/react-simple-icons";
import { Certificate } from "@phosphor-icons/react";

import type { CertificateFolder } from "../../lib/certificates";

/*
 * The issuer's real mark, for the folder's white sticker. GitHub and Terraform
 * from Simple Icons, AWS from the site's tool icons, Google's 2025 gradient G
 * as its own file. Simple Icons no longer carries Azure and a trademark isn't
 * redrawn by hand, so Azure shows its real certification badge.
 */
export default function FolderMark({ folder }: { folder: CertificateFolder }) {
  if (folder.id === "github") return <SiGithub size={24} color="#0d1117" aria-hidden="true" />;
  if (folder.id === "terraform") return <SiTerraform size={24} color="#7B42BC" aria-hidden="true" />;
  const src =
    folder.id === "aws"
      ? "/tools/aws.svg"
      : folder.id === "google"
        ? "/images/certifications/google-g.svg"
        : folder.id === "azure"
          ? folder.certificates.find((c) => c.image)?.image
          : null;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={30} height={30} className="cf-mark-img" />;
  }
  return <Certificate size={24} weight="light" color="#3f3f46" aria-hidden="true" />;
}
