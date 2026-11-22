"use client";

import { ArrowsClockwise, ArrowUpRight, MagnifyingGlass } from "@phosphor-icons/react";
import { useDeferredValue, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { haptic } from "../../lib/haptics";
import {
  groupCertificates,
  type CertificateFolder,
  type FolderCertificate,
} from "../../lib/certificates";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../kit/sheet";
import FolderMark from "./FolderMark";

/** From this many certificates, a folder's list gets a search box. */
const SEARCH_FROM = 8;

const PHONE = "(max-width: 639px)";
const subscribePhone = (listener: () => void) => {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

const plural = (n: number) => `${n} ${n === 1 ? "certificate" : "certificates"}`;

function Row({
  folder,
  certificate,
  showIssuer,
}: {
  folder: CertificateFolder;
  certificate: FolderCertificate;
  showIssuer: boolean;
}) {
  const body = (
    <>
      <span className="cf-row-art">
        {certificate.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={certificate.image} alt="" width={44} height={44} loading="lazy" decoding="async" />
        ) : (
          <FolderMark folder={folder} />
        )}
      </span>
      <span className="cf-row-text">
        <span className="cf-row-title">{certificate.title}</span>
        <span className="cf-row-meta">
          {certificate.renewed ? (
            <>
              <span className="cf-renewed">
                <ArrowsClockwise size={12} aria-hidden="true" />
                Recertified {certificate.renewed}
              </span>
              <span>Since {certificate.year}</span>
            </>
          ) : (
            <span>{certificate.year}</span>
          )}
          {showIssuer && certificate.issuer ? <span>{certificate.issuer}</span> : null}
        </span>
      </span>
    </>
  );
  return certificate.href ? (
    <a className="cf-row" href={certificate.href} target="_blank" rel="noreferrer" onClick={haptic}>
      {body}
      <ArrowUpRight className="cf-row-out" size={14} aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    <span className="cf-row">{body}</span>
  );
}

/* Remounted per folder (key), so a search never carries over to the next one. */
function FolderList({ folder }: { folder: CertificateFolder }) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const total = folder.certificates.length;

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
  // In a long list from one issuer, repeating its name on every row is noise.
  const showIssuer = total === 1 || new Set(folder.certificates.map((c) => c.issuer)).size > 1;

  return (
    <>
      <div className="cf-sheet-head" data-folder={folder.id}>
        <span className="cf-sticker">
          <FolderMark folder={folder} />
        </span>
        <div>
          <SheetTitle className="cf-sheet-title">{folder.name}</SheetTitle>
          <SheetDescription className="cf-sheet-count">{plural(total)}</SheetDescription>
        </div>
      </div>

      {total >= SEARCH_FROM ? (
        <div className="cf-search">
          <MagnifyingGlass size={16} aria-hidden="true" />
          <input
            type="search"
            name="certificate-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${folder.name} certificates…`}
            aria-label={`Search ${folder.name} certificates`}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      ) : null}
      <p className="sr-only" role="status">
        {query ? `${plural(shown)} found` : ""}
      </p>

      <div className="cf-list" data-lenis-prevent tabIndex={-1}>
        {groups.map((group) => (
          <section key={group.label} aria-label={headed ? group.label : undefined}>
            {headed ? (
              <h3 className="cf-group">
                {group.label}
                <span>{group.list.length}</span>
              </h3>
            ) : null}
            <ul>
              {group.list.map((certificate) => (
                <li key={certificate.title}>
                  <Row folder={folder} certificate={certificate} showIssuer={showIssuer} />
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
    </>
  );
}

/*
 * Everything in a folder, however many: a panel from the right, or from the
 * bottom on a phone. Built on the site's kit Sheet, which brings the focus
 * trap, Escape, the backdrop and focus return.
 */
export default function FolderSheet({
  folder,
  onClose,
}: {
  folder: CertificateFolder | null;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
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
        {shown ? <FolderList key={shown.id} folder={shown} /> : null}
      </SheetContent>
    </Sheet>
  );
}
