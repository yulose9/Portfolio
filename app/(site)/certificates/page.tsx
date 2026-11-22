import type { Metadata } from "next";
import Link from "next/link";

import AnalyticsPrivacy from "../../components/AnalyticsPrivacy";
import CertificateFolders from "../../components/certificates/CertificateFolders";
import { ThemeToggle } from "../../components/ui/theme";
import { fileCertificates, type CertificateEntry, type RoadmapEntry } from "../../lib/certificates";
import { SITE_SOCIAL_CARDS, pageSocialMetadata } from "../../lib/site-social";
import { TABS } from "../../site-content";
import roadmap from "../../../content/certificate-roadmap.json";
import "../../certificates.css";

/*
 * /certificates: every live credential, filed in a folder for whoever issued
 * it, with the rest of the certification path grayed out beside them. Earned
 * ones are the home page's Certificates tab (content/website.json), the path
 * is content/certificate-roadmap.json, and the rules are in lib/certificates.
 */

const card = SITE_SOCIAL_CARDS.certificates;

/** Filing happens at build; the client re-checks expiry on the visitor's clock. */
const BUILT_AT = Date.now();

export const metadata: Metadata = {
  title: "Certificates",
  description: card.description,
  alternates: { canonical: "/certificates" },
  ...pageSocialMetadata(card, "/certificates"),
};

export default function Certificates() {
  const items = (TABS.find((tab) => tab.id === "certificates")?.items ?? []) as CertificateEntry[];
  const folders = fileCertificates(items, BUILT_AT, roadmap as RoadmapEntry[]);
  const all = folders.flatMap((folder) => folder.certificates);
  const earned = all.filter((c) => c.status === "earned").length;

  return (
    <div className="flex w-full justify-center bg-[color:var(--paper)]">
      <main id="main" tabIndex={-1} data-cursor-frame className="page-shell cf-page w-full">
        <div className="cf-bar">
          <nav aria-label="Breadcrumb">
            <ol className="breadcrumbs">
              <li>
                <Link href="/">Home</Link>
              </li>
              <li aria-current="page">Certificates</li>
            </ol>
          </nav>
          <ThemeToggle />
        </div>

        <header className="cf-header panel-chunk" data-cursor="text">
          <h1 className="cf-title">Certificates</h1>
          <p className="cf-dek">
            {earned} earned, {all.length - earned} still ahead on my certification path.
          </p>
        </header>

        {folders.length ? (
          <CertificateFolders folders={folders} />
        ) : (
          <section className="writing-empty cf-empty" aria-labelledby="cf-empty">
            <div data-cursor="text">
              <h2 id="cf-empty">No certificates yet.</h2>
              <p>New ones will be filed here. In the meantime, take a look at what I’ve been building.</p>
            </div>
            <Link href="/projects" className="writing-button">
              View projects
            </Link>
          </section>
        )}

        <div className="cf-legal">
          <AnalyticsPrivacy compact />
        </div>
      </main>
    </div>
  );
}
