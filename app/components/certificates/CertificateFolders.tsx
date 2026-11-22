"use client";

import { ArrowUpRight, ArrowsClockwise } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { hasExpired, NOT_EARNED, type CertificateFolder, type FolderCertificate } from "../../lib/certificates";
import { haptic } from "../../lib/haptics";
import { useToday } from "../../lib/use-today";
import FolderMark from "./FolderMark";
import FolderSheet from "./FolderSheet";

/** A hover shows this many cards at most; past that, the last says "View all". */
const FAN_MAX = 3;
/** Spacing between fanned cards: wide enough that every title stays readable. */
const FAN_X = 140;
const FAN_TURN = 4;
/** Half a fan card, and the margin a fan keeps from the window's edges. */
const CARD_HALF = 74;
const EDGE = 16;
/** Grace for the pointer to cross a gap before a folder closes. */
const CLOSE_AFTER = 120;
/** Sheets peeking out of a folder: it looks fuller as it fills, up to here. */
const MAX_SHEETS = 4;

/* The open folder's list lives in the URL (?folder=aws): linkable, survives a reload. */
const FOLDER_EVENT = "certificates:folder";
const readFolder = () => new URLSearchParams(window.location.search).get("folder");
const subscribeFolder = (listener: () => void) => {
  window.addEventListener("popstate", listener);
  window.addEventListener(FOLDER_EVENT, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(FOLDER_EVENT, listener);
  };
};
const writeFolder = (id: string | null) => {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("folder", id);
  else url.searchParams.delete("folder");
  window.history.replaceState(window.history.state, "", url);
  window.dispatchEvent(new Event(FOLDER_EVENT));
};

/*
 * A card rising out of a folder on hover. A pointer shortcut only: keyboard
 * and screen-reader users get every certificate from the folder's list, so
 * the fan stays out of the tab order and the accessibility tree.
 */
function FanCard({ folder, certificate }: { folder: CertificateFolder; certificate: FolderCertificate }) {
  const body = (
    <>
      <span className="cf-card-art">
        {certificate.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={certificate.image} alt="" width={56} height={56} loading="lazy" decoding="async" />
        ) : (
          <FolderMark folder={folder} title={certificate.title} />
        )}
      </span>
      <span className="cf-card-title">{certificate.title}</span>
      {certificate.status === "planned" ? (
        <span className="cf-card-meta">{NOT_EARNED}</span>
      ) : certificate.renewed ? (
        <span className="cf-card-meta cf-renewed">
          <ArrowsClockwise size={12} aria-hidden="true" />
          Recertified {certificate.renewed}
        </span>
      ) : (
        <span className="cf-card-meta">{certificate.year}</span>
      )}
    </>
  );
  return certificate.href ? (
    <a className="cf-card" href={certificate.href} target="_blank" rel="noreferrer" tabIndex={-1} onClick={haptic}>
      {body}
      <ArrowUpRight className="cf-card-out" size={14} aria-hidden="true" />
    </a>
  ) : (
    <span className="cf-card" data-status={certificate.status}>
      {body}
    </span>
  );
}

function Folder({
  folder,
  index,
  isOpen,
  onHover,
  onLeave,
  onChoose,
}: {
  folder: CertificateFolder;
  index: number;
  isOpen: boolean;
  onHover: () => void;
  onLeave: () => void;
  onChoose: () => void;
}) {
  const count = folder.certificates.length;
  const earned = folder.certificates.filter((c) => c.status === "earned").length;
  const overflow = count > FAN_MAX;
  const fan = folder.certificates.slice(0, overflow ? FAN_MAX - 1 : FAN_MAX);
  const slots = fan.length + (overflow ? 1 : 0);
  const middle = (slots - 1) / 2;
  const place = (i: number) =>
    ({
      "--n": i,
      "--x": `${(i - middle) * FAN_X}px`,
      "--y": `${Math.abs(i - middle) * 8}px`,
      "--r": `${(i - middle) * FAN_TURN}deg`,
    }) as React.CSSProperties;

  return (
    <li
      className="cf panel-chunk"
      data-folder={folder.id}
      data-open={isOpen ? "" : undefined}
      style={{ "--i": index + 1 } as React.CSSProperties}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        // A folder near the window's edge slides its fan inward to stay on screen.
        const box = event.currentTarget.getBoundingClientRect();
        const centre = box.left + box.width / 2;
        const reach = middle * FAN_X + CARD_HALF;
        const over = Math.max(0, EDGE - (centre - reach));
        const under = Math.max(0, centre + reach - (window.innerWidth - EDGE));
        event.currentTarget.style.setProperty("--nudge", `${over - under}px`);
        onHover();
      }}
      onPointerLeave={(event) => event.pointerType === "mouse" && onLeave()}
    >
      <div className="cf-tilt">
        <span className="cf-back" aria-hidden="true" />
        {Array.from({ length: Math.min(count, MAX_SHEETS) }, (_, s) => (
          <span key={s} className="cf-leaf" style={{ "--s": s } as React.CSSProperties} aria-hidden="true" />
        ))}

        <button type="button" className="cf-trigger" aria-haspopup="dialog" onClick={onChoose}>
          <span className="sr-only">
            Open {folder.name}, {earned} of {count} earned
          </span>
        </button>

        <div className="cf-papers" aria-hidden="true">
          {fan.map((certificate, i) => (
            <div key={certificate.title} className="cf-paper" style={place(i)}>
              <FanCard folder={folder} certificate={certificate} />
            </div>
          ))}
          {overflow ? (
            <div className="cf-paper" style={place(fan.length)}>
              <button type="button" className="cf-card cf-card-more" tabIndex={-1} onClick={onChoose}>
                <span className="cf-more-count">+{count - fan.length}</span>
                <span className="cf-card-title">View all {count}</span>
              </button>
            </div>
          ) : null}
        </div>

        <span className="cf-front" aria-hidden="true">
          <span className="cf-sticker">
            <FolderMark folder={folder} />
          </span>
          <span className="cf-label">
            <span className="cf-name">{folder.name}</span>
            <span className="cf-count">
              {earned} of {count}
              <span className="cf-count-word"> earned</span>
            </span>
          </span>
        </span>
      </div>
    </li>
  );
}

/*
 * The desk. A mouse hovers a folder to peek at its newest certificates; a
 * click, tap or Enter opens the full list. Folders scale to the screen, so the
 * page stays one view however many issuers there are (within reason).
 */
export default function CertificateFolders({ folders: filed }: { folders: CertificateFolder[] }) {
  const today = useToday();
  // Filed at build; anything that has lapsed since then drops out here.
  const folders = useMemo(() => {
    if (today === null) return filed;
    return filed
      .map((folder) => ({
        ...folder,
        certificates: folder.certificates.filter((c) => !hasExpired(c.expires, today)),
      }))
      .filter((folder) => folder.certificates.length > 0);
  }, [filed, today]);

  const [peek, setPeek] = useState<string | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(closing.current), []);

  const asked = useSyncExternalStore(subscribeFolder, readFolder, () => null);
  const listed = folders.find((folder) => folder.id === asked) ?? null;

  const rows = (columns: number) => Math.ceil(folders.length / columns);

  return (
    <>
      <ul
        className="cf-stage"
        style={
          { "--r3": rows(3), "--r4": rows(4), "--r6": rows(6) } as React.CSSProperties
        }
      >
        {folders.map((folder, index) => (
          <Folder
            key={folder.id}
            folder={folder}
            index={index}
            isOpen={peek === folder.id}
            onHover={() => {
              clearTimeout(closing.current);
              setPeek(folder.id);
            }}
            onLeave={() => {
              clearTimeout(closing.current);
              closing.current = setTimeout(() => setPeek((now) => (now === folder.id ? null : now)), CLOSE_AFTER);
            }}
            onChoose={() => {
              haptic();
              setPeek(null);
              writeFolder(folder.id);
            }}
          />
        ))}
      </ul>
      <FolderSheet folder={listed} onClose={() => writeFolder(null)} />
    </>
  );
}
