"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { useCanOpen } from "../PermissionsProvider";
import { isModifiedClick, overviewAccessPath, overviewCardHref, type OverviewTarget } from "../../lib/overview";

// The props every overview's content takes (Artikelöversikt and the three
// order overviews), in the panel, the window and on a page.
export interface OverviewContentProps {
  id: string;
  // Drill-down: an article or order clicked inside the overview is shown in
  // the same panel/window. Absent (a page) = the links open the cards.
  onOpen?: (target: OverviewTarget) => void;
  // The loaded document's short label ("IO-1024", "1001 Bänkskiva") for the
  // window title and the Tillbaka button. Called again when the data changes.
  onLabel?: (label: string) => void;
}

interface OverviewLinkProps {
  target: OverviewTarget;
  onOpen?: (target: OverviewTarget) => void;
  className?: string;
  title?: string;
  children: ReactNode;
}

// A link to an article or order inside an overview. With `onOpen` a plain
// click shows that overview in the same panel/window (the href stays the
// card, so ⌘/Ctrl-click still opens the card in a new tab); without it the
// link is the card. Plain text when the user can't open the target — gated
// like GatedLink, on the overview's page for a drill-down.
export function OverviewLink({ target, onOpen, className, title, children }: OverviewLinkProps) {
  const canOpen = useCanOpen();
  const href = overviewCardHref(target);
  if (!canOpen(onOpen ? overviewAccessPath(target) : href)) {
    return (
      <span className={className} title={title}>
        {children}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className={className}
      title={title}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (!onOpen || isModifiedClick(e)) return;
        e.preventDefault();
        onOpen(target);
      }}
    >
      {children}
    </Link>
  );
}
