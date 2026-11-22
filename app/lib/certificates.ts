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

/** One step of the certification path (content/certificate-roadmap.json). */
export type RoadmapEntry = {
  folder: string;
  title: string;
  role: string;
  level: string;
};

/** How a certificate on the path that isn't held yet is labelled, everywhere. */
export const NOT_EARNED = "Not yet earned";

/** What a folder is working toward; progress is its earned count over its total. */
export const FOLDER_GOALS: Record<string, { title: string; note: string }> = {
  aws: { title: "AWS Golden Jacket", note: "Every active AWS certification, held at once" },
};

export type FolderCertificate = {
  /** Earned comes only from the real credentials list, never from the path. */
  status: "earned" | "planned";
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
  /** A key of FOLDERS, or other-…: picks the theme and logo. */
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
const FOLDERS: { id: string; name: string; match?: RegExp }[] = [
  { id: "aws", name: "AWS", match: /\baws\b|amazon/i },
  { id: "github", name: "GitHub", match: /github/i },
  { id: "hashicorp", name: "HashiCorp", match: /terraform|hashicorp/i },
  { id: "google", name: "Google", match: /google/i },
  { id: "azure", name: "Azure", match: /azure/i },
  { id: "gitlab", name: "GitLab", match: /gitlab/i },
  { id: "linux", name: "Linux" },
  { id: "network", name: "Network" },
  { id: "jenkins", name: "Jenkins" },
  { id: "monitoring", name: "Monitoring" },
  { id: "programming", name: "Programming" },
  { id: "civil", name: "Civil Service" },
];

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Files live certificates by issuer, then lays the rest of the path in beside
 * them as "planned". Earned first in each folder, newest first among those.
 */
export function fileCertificates(
  items: CertificateEntry[],
  now: number,
  roadmap: RoadmapEntry[] = []
): CertificateFolder[] {
  const folders = new Map<string, CertificateFolder>();
  for (const item of items) {
    if (hasExpired(item.expires, now)) continue;
    const known = FOLDERS.find((folder) => folder.match?.test(`${item.title} ${item.company ?? ""}`));
    const name = known?.name ?? (item.company || "Other");
    const id = known?.id ?? `other-${slug(name)}`;
    const folder = folders.get(id) ?? { id, name, certificates: [] };
    const renewals = (item.recertified ?? []).map(yearOf).sort();
    const renewed = renewals[renewals.length - 1] ?? null;
    folder.certificates.push({
      status: "earned",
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
  for (const step of roadmap) {
    const home = FOLDERS.find((folder) => folder.id === step.folder);
    if (!home) continue;
    // "Azure Fundamentals" is the path's "Microsoft Certified: Azure Fundamentals (AZ-900)".
    const held = items.find((item) => plain(step.title).includes(plain(item.title)));
    if (held) {
      // A lapsed one stays hidden: listing it as "not yet earned" would be untrue.
      const entry = folders.get(step.folder)?.certificates.find((c) => c.title === held.title);
      if (entry && !entry.level) entry.level = step.level;
      continue;
    }
    const folder = folders.get(home.id) ?? { id: home.id, name: home.name, certificates: [] };
    folder.certificates.push({
      status: "planned",
      title: step.title,
      issuer: "",
      year: "",
      latest: "",
      renewed: null,
      level: step.level,
      expires: null,
      href: null,
      image: null,
    });
    folders.set(home.id, folder);
  }
  for (const folder of folders.values()) {
    folder.certificates.sort(
      (a, b) =>
        Number(b.status === "earned") - Number(a.status === "earned") ||
        b.latest.localeCompare(a.latest) ||
        levelRank(a.level ?? "") - levelRank(b.level ?? "") ||
        a.title.localeCompare(b.title)
    );
  }
  const place = (id: string) => {
    const i = FOLDERS.findIndex((folder) => folder.id === id);
    return i === -1 ? FOLDERS.length : i;
  };
  return [...folders.values()].sort((a, b) => place(a.id) - place(b.id));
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
