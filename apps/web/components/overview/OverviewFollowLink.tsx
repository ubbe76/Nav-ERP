"use client";

import type { MouseEvent, ReactNode } from "react";
import { GatedLink } from "../ui/GatedLink";
import { useOverview } from "./OverviewProvider";
import { isModifiedClick, type OverviewTarget } from "../../lib/overview";

interface OverviewFollowLinkProps {
  href: string;
  target: OverviewTarget;
  className?: string;
  title?: string;
  children: ReactNode;
}

// An order link on a page the Översiktsfönster follows (Dagplan). While the
// window is open a plain click shows the order there and the page stays
// (user's choice 2026-12-06: "Visas i fönstret"); otherwise — and with a
// modifier key — it is the ordinary link (a GatedLink). The attribute tells
// the tabs' link capture (EmbeddedBridge, DocumentTabs), which runs before
// this handler, to leave the click to it.
export function OverviewFollowLink({ href, target, className, title, children }: OverviewFollowLinkProps) {
  const { windowOpen, follow } = useOverview();
  return (
    <GatedLink
      href={href}
      className={className}
      title={title}
      data-overview-follow={windowOpen ? "" : undefined}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (!windowOpen || isModifiedClick(e)) return;
        e.preventDefault();
        follow(target);
      }}
    >
      {children}
    </GatedLink>
  );
}

// A click on a row of a followed page (Dagplan) while the window is open:
// the row's order is shown there. A click on something of its own in the
// row — a link, a button, a field, the drag grip — is left alone.
export function useOverviewRowClick(): (e: MouseEvent<HTMLElement>, target: OverviewTarget) => void {
  const { windowOpen, follow } = useOverview();
  return (e, target) => {
    if (!windowOpen || e.defaultPrevented || isModifiedClick(e)) return;
    const own = (e.target as Element | null)?.closest?.('a, button, input, select, textarea, label, [draggable="true"], [role="menu"]');
    if (own && e.currentTarget.contains(own)) return;
    follow(target);
  };
}
