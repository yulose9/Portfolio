import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { MouseEventHandler, ReactNode } from "react";

export type Crumb = {
  label: ReactNode;
  /** Plain text for a label that isn't a string: the back button's name, the full-title tooltip. */
  name?: string;
  href?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  /** For a product or person's name, which a page translator shouldn't touch. */
  noTranslate?: boolean;
};

/*
 * Every subpage's way back, in one place: a small back button to the parent
 * page, then the trail from Home. `items` is everything after Home, ending
 * with the current page. Back goes up the site rather than through history,
 * so it still works for someone who landed here from a shared link.
 */
export default function PageCrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  const trail: Crumb[] = [{ label: "Home", href: "/" }, ...items];
  const parent = trail[trail.length - 2];
  const parentName = parent.name ?? (typeof parent.label === "string" ? parent.label : "previous page");

  return (
    <nav className={className ? `crumbs ${className}` : "crumbs"} aria-label="Breadcrumb">
      <Link href={parent.href ?? "/"} className="crumbs-back" aria-label={`Back to ${parentName}`} onClick={parent.onClick}>
        <ArrowLeft size={14} weight="bold" aria-hidden="true" />
      </Link>
      <ol className="breadcrumbs">
        {trail.map((crumb, i) =>
          i === trail.length - 1 ? (
            <li key={i} aria-current="page" title={crumb.name} translate={crumb.noTranslate ? "no" : undefined}>
              {crumb.label}
            </li>
          ) : (
            <li key={i}>
              <Link href={crumb.href ?? "/"} onClick={crumb.onClick}>
                {crumb.label}
              </Link>
            </li>
          )
        )}
      </ol>
    </nav>
  );
}
