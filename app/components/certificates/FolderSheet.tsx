"use client";

import { ArrowsClockwise, ArrowUpRight, ListBullets, MagnifyingGlass, Medal, SquaresFour } from "@phosphor-icons/react";
import { useDeferredValue, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { haptic } from "../../lib/haptics";
import {
  FOLDER_GOALS,
  groupCertificates,
  NOT_EARNED,
  type CertificateFolder,
  type FolderCertificate,
} from "../../lib/certificates";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../kit/sheet";
import { Tabs, TabsList, TabsTrigger } from "../kit/tabs";
import FolderMark from "./FolderMark";

/** From this many certificates, a folder gets a search box. */
const SEARCH_FROM = 8;

type View = "grid" | "list";

const PHONE = "(max-width: 639px)";
const subscribePhone = (listener: () => void) => {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

const plural = (n: number) => `${n} ${n === 1 ? "certificate" : "certificates"}`;

function Art({ folder, certificate, size }: { folder: CertificateFolder; certificate: FolderCertificate; size: number }) {
  return certificate.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={certificate.image} alt="" width={size} height={size} loading="lazy" decoding="async" />
  ) : (
    <FolderMark folder={folder} title={certificate.title} size={size} />
  );
}

/** Earned year (and renewal), or the plain statement that it isn't earned yet. */
function Status({ certificate }: { certificate: FolderCertificate }) {
  if (certificate.status === "planned") return <span className="cf-status">{NOT_EARNED}</span>;
  if (!certificate.renewed) return <span className="cf-status" data-earned="">Earned {certificate.year}</span>;
  return (
    <span className="cf-status" data-earned="">
      <ArrowsClockwise size={12} aria-hidden="true" />
      Recertified {certificate.renewed}
    </span>
  );
}

/* The link when there's a credential to open; otherwise the same box, inert. */
function Entry({
  certificate,
  className,
  children,
}: {
  certificate: FolderCertificate;
  className: string;
  children: React.ReactNode;
}) {
  if (!certificate.href) {
    return (
      <div className={className} data-status={certificate.status} data-cursor="pointer">
        {children}
      </div>
    );
  }
  return (
    <a
      className={className}
      data-status={certificate.status}
      href={certificate.href}
      target="_blank"
      rel="noreferrer"
      onClick={haptic}
    >
      {children}
      <ArrowUpRight className="cf-out" size={14} aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function GridCard({ folder, certificate }: { folder: CertificateFolder; certificate: FolderCertificate }) {
  return (
    <Entry certificate={certificate} className="cf-tile">
      <span className="cf-tile-art">
        <Art folder={folder} certificate={certificate} size={96} />
      </span>
      <span className="cf-tile-title">{certificate.title}</span>
      <Status certificate={certificate} />
    </Entry>
  );
}

function ListRow({ folder, certificate }: { folder: CertificateFolder; certificate: FolderCertificate }) {
  return (
    <Entry certificate={certificate} className="cf-row">
      <span className="cf-row-art">
        <Art folder={folder} certificate={certificate} size={24} />
      </span>
      <span className="cf-row-title">{certificate.title}</span>
      <Status certificate={certificate} />
    </Entry>
  );
}

/* Remounted per folder (key), so a search never carries over to the next one. */
function FolderList({
  folder,
  view,
  onView,
}: {
  folder: CertificateFolder;
  view: View;
  onView: (view: View) => void;
}) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const total = folder.certificates.length;
  const earned = folder.certificates.filter((c) => c.status === "earned").length;

  const groups = useMemo(() => {
    const needle = deferred.trim().toLowerCase();
    const found = needle
      ? folder.certificates.filter((c) =>
          `${c.title} ${c.issuer} ${c.level ?? ""} ${c.year} ${c.renewed ?? ""}`.toLowerCase().includes(needle)
        )
      : folder.certificates;
    return groupCertificates(found);
  }, [folder, deferred]);
  const shown = groups.reduce((sum, group) => sum + group.list.length, 0);
  const headed = groups.length > 1;
  const goal = FOLDER_GOALS[folder.id];

  return (
    <Tabs value={view} onValueChange={(next) => onView(next as View)} className="cf-sheet-body">
      <div className="cf-sheet-head" data-folder={folder.id}>
        <span className="cf-sticker">
          <FolderMark folder={folder} />
        </span>
        <div>
          <SheetTitle className="cf-sheet-title">{folder.name}</SheetTitle>
          <SheetDescription className="cf-sheet-count">
            {earned} of {plural(total)} earned
          </SheetDescription>
        </div>
      </div>

      {goal ? (
        <div className="cf-goal">
          <Medal size={20} weight="fill" aria-hidden="true" />
          <div className="cf-goal-text">
            <p>
              <span>Goal: {goal.title}</span>
              <span>
                {earned} of {total}
              </span>
            </p>
            <span className="cf-goal-track" aria-hidden="true">
              <span style={{ transform: `scaleX(${earned / total})` }} />
            </span>
            <p className="cf-goal-note">{goal.note}</p>
          </div>
        </div>
      ) : null}

      <div className="cf-tools">
        {total >= SEARCH_FROM ? (
          <div className="cf-search">
            <MagnifyingGlass size={16} aria-hidden="true" />
            <input
              type="search"
              name="certificate-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${folder.name}…`}
              aria-label={`Search ${folder.name} certificates`}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        ) : null}
        <TabsList aria-label="View" className="cf-views">
          <TabsTrigger value="grid" data-cursor="pointer">
            <SquaresFour size={16} aria-hidden="true" />
            Certificates
          </TabsTrigger>
          <TabsTrigger value="list" data-cursor="pointer">
            <ListBullets size={16} aria-hidden="true" />
            List
          </TabsTrigger>
        </TabsList>
      </div>
      <p className="sr-only" role="status">
        {query ? `${plural(shown)} found` : ""}
      </p>

      <div className="cf-list" data-lenis-prevent data-view={view} tabIndex={-1}>
        {groups.map((group) => (
          <section key={group.label} aria-label={headed ? group.label : undefined}>
            {headed ? (
              <h3 className="cf-group">
                {group.label}
                <span>{group.list.length}</span>
              </h3>
            ) : null}
            <ul className={view === "grid" ? "cf-tiles" : "cf-rows"}>
              {group.list.map((certificate) => (
                <li key={certificate.title}>
                  {view === "grid" ? (
                    <GridCard folder={folder} certificate={certificate} />
                  ) : (
                    <ListRow folder={folder} certificate={certificate} />
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {shown === 0 ? (
          <div className="cf-none">
            <p>No {folder.name} certificates match “{deferred.trim()}”.</p>
            <button type="button" className="writing-button" onClick={() => setQuery("")}>
              Clear search
            </button>
          </div>
        ) : null}
      </div>
    </Tabs>
  );
}

/*
 * Everything in a folder, however many: a wide panel from the right, or from
 * the bottom on a phone. Built on the site's kit Sheet, which brings the focus
 * trap, Escape, the backdrop and focus return. The chosen view carries over
 * from one folder to the next.
 */
export default function FolderSheet({
  folder,
  onClose,
}: {
  folder: CertificateFolder | null;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("grid");
  const phone = useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches, () => false);
  // Keeps the last folder on screen while the panel slides away.
  const [last, setLast] = useState(folder);
  if (folder && folder !== last) setLast(folder);
  const shown = folder ?? last;

  return (
    <Sheet open={Boolean(folder)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={phone ? "bottom" : "right"}
        className="cf-sheet-panel"
        // On a phone, focus the panel rather than the search box: opening a
        // folder should show its list, not pop up the keyboard over it.
        initialFocus={phone ? panel : undefined}
        ref={panel}
        tabIndex={-1}
      >
        {shown ? <FolderList key={shown.id} folder={shown} view={view} onView={setView} /> : null}
      </SheetContent>
    </Sheet>
  );
}
