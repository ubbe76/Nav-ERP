"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { API_WRITE_EVENT } from "../../lib/api";
import styles from "./Mobile.module.css";

// Surfplattan's larger format (lib/mobile.ts, the user's choice 2026-12-06):
// a section whose list leads to an order or article (Inleverans, Utleverans,
// Inköpsorder, Kundorder, Artikel och saldo) keeps its list beside what it
// opened when the screen is wide enough — the list on the left, the order
// on the right, each scrolling on its own (Mobile.module.css .split). On a
// phone it is the list at the section's address and the order below it, as
// before. The section's layout renders the list here once (it keeps its
// filter, search and place while orders open beside it); the section's own
// page is only the right side's "choose one" text.
export function MobileSplit({ root, list, children }: { root: string; list: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const atRoot = pathname === root;
  return (
    <div className={styles.split} data-at-root={atRoot}>
      <div className={styles.splitList}>{list}</div>
      <div className={styles.splitDetail}>{children}</div>
    </div>
  );
}

// The right side before anything is chosen (wide screens only — a phone
// shows the list there).
export function MobileSplitEmpty({ children }: { children: ReactNode }) {
  return (
    <div className={styles.splitEmpty}>
      <p>{children}</p>
    </div>
  );
}

// The id the right side shows (/mobil/<section>/<id>…), for the list to mark
// it (aria-current) — null at the section's own address.
export function useOpenId(root: string): string | null {
  const pathname = usePathname();
  if (!pathname.startsWith(`${root}/`)) return null;
  return pathname.slice(root.length + 1).split("/")[0] || null;
}

// Whether the list is the page being shown (it may then write its filter to
// the address; beside an open order that would close the order).
export function useAtSectionRoot(root: string): boolean {
  return usePathname() === root;
}

// The list reads itself again after a change made through the API (a
// receipt booked, an order sent) — beside the order on a tablet, and hidden
// under it on a phone, so Tillbaka shows it fresh. Gathered: a booking is
// often several requests.
export function useAfterApiWrite(reload: () => void) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    let timer: number | undefined;
    const onWrite = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => latest.current(), 400);
    };
    window.addEventListener(API_WRITE_EVENT, onWrite);
    return () => {
      window.removeEventListener(API_WRITE_EVENT, onWrite);
      window.clearTimeout(timer);
    };
  }, []);
}
