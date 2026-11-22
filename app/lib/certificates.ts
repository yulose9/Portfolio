/*
 * The rules for certificates, in one place, used by every page that lists them.
 *
 * A credential is one entry for life. `year` is when it was first earned;
 * renewing it adds to `recertified` instead of adding a second entry; and once
 * `expires` has passed it is simply not shown anywhere.
 *
 *   {
 *     "title": "AWS Certified Solutions Architect",
 *     "company": "Amazon Web Services",
 *     "year": "2023",
 *     "recertified": ["2026-03"],
 *     "expires": "2029-03",
 *     "level": "Associate"
 *   }
 *
 * Dates are YYYY, YYYY-MM or YYYY-MM-DD. A credential with no `expires` never
 * lapses (Azure Fundamentals, for one).
 */

export type CertificateEntry = {
  title: string;
  company?: string;
  year: string;
  href?: string;
  image?: string;
  expires?: string;
  recertified?: string[];
  level?: string;
};

export type FolderCertificate = {
  title: string;
  issuer: string;
  /** When it was first earned. */
  year: string;
  /** The most recent year it was earned or renewed; what the list sorts by. */
  latest: string;
  /** The year of the latest renewal, when it has been renewed. */
  renewed: string | null;
  level: string | null;
  expires: string | null;
  href: string | null;
  image: string | null;
};

export type CertificateFolder = {
  /** aws, github, terraform, google, azure, or other-…: picks the theme and logo. */
  id: string;
  name: string;
  /** Newest first. */
  certificates: FolderCertificate[];
};

/** The last moment a YYYY, YYYY-MM or YYYY-MM-DD date still counts, in UTC. */
function endOf(date: string) {
  const match = date.trim().match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/);
  if (!match) return null;
  const [, y, m, d] = match;
  if (d) return Date.UTC(+y, +m - 1, +d + 1) - 1;
  if (m) return Date.UTC(+y, +m, 1) - 1;
  return Date.UTC(+y + 1, 0, 1) - 1;
}

/** Whether a credential has lapsed. An unreadable date is shown, not hidden. */
export function hasExpired(expires: string | null | undefined, now: number) {
  if (!expires) return false;
  const end = endOf(expires);
  return end !== null && end < now;
}

const yearOf = (date: string) => date.match(/\d{4}/)?.[0] ?? date;

/** Which folder a certificate belongs in, from what it is rather than who hosts it. */
const FOLDERS: { id: string; name: string; match: RegExp }[] = [
  { id: "aws", name: "AWS", match: /\baws\b|amazon/i },
  { id: "github", name: "GitHub", match: /github/i },
  { id: "terraform", name: "Terraform", match: /terraform|hashicorp/i },
  { id: "google", name: "Google", match: /google/i },
  { id: "azure", name: "Azure", match: /azure/i },
];

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Files live certificates by issuer, newest first in each folder. */
export function fileCertificates(items: CertificateEntry[], now: number): CertificateFolder[] {
  const folders = new Map<string, CertificateFolder>();
  for (const item of items) {
    if (hasExpired(item.expires, now)) continue;
    const known = FOLDERS.find((folder) => folder.match.test(`${item.title} ${item.company ?? ""}`));
    const name = known?.name ?? (item.company || "Other");
    const id = known?.id ?? `other-${slug(name)}`;
    const folder = folders.get(id) ?? { id, name, certificates: [] };
    const renewals = (item.recertified ?? []).map(yearOf).sort();
    const renewed = renewals[renewals.length - 1] ?? null;
    folder.certificates.push({
      title: item.title,
      issuer: item.company ?? "",
      year: yearOf(item.year),
      latest: renewed && renewed > yearOf(item.year) ? renewed : yearOf(item.year),
      renewed,
      level: item.level || null,
      expires: item.expires || null,
      href: item.href || null,
      image: item.image || null,
    });
    folders.set(id, folder);
  }
  for (const folder of folders.values()) {
    folder.certificates.sort((a, b) => b.latest.localeCompare(a.latest) || a.title.localeCompare(b.title));
  }
  return [...folders.values()];
}

/** The order AWS and most vendors rank their levels; others follow by name. */
const LEVELS = ["expert", "professional", "specialty", "associate", "foundational", "fundamentals"];
const levelRank = (level: string) => {
  const i = LEVELS.indexOf(level.toLowerCase());
  return i === -1 ? LEVELS.length : i;
};

/** Sections for a folder's full list: by level when it has levels, else by year. */
export function groupCertificates(certificates: FolderCertificate[]) {
  const byLevel = certificates.some((c) => c.level);
  const groups = new Map<string, FolderCertificate[]>();
  for (const certificate of certificates) {
    const key = byLevel ? certificate.level ?? "Other" : certificate.latest;
    groups.set(key, [...(groups.get(key) ?? []), certificate]);
  }
  return [...groups.entries()]
    .map(([label, list]) => ({ label, list }))
    .sort((a, b) =>
      byLevel
        ? levelRank(a.label) - levelRank(b.label) || a.label.localeCompare(b.label)
        : b.label.localeCompare(a.label)
    );
}
