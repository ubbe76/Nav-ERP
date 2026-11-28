import Link from "next/link";
import type { ReactNode } from "react";
import { hubIconFor } from "../../lib/hubIcons";
import buttonStyles from "./Button.module.css";

// A shortcut in a page's topbar to a neighbouring register (Kunder on the
// orders, Leverantörer on the purchase orders …): a button with the target
// page's own menu icon, not a bare word (Nav som program 2, förslag 2 —
// "åtgärder som knappar med ikon"). Server-compatible.
export function TopbarLink({ href, children }: { href: string; children: ReactNode }) {
  const Icon = hubIconFor(href);
  return (
    <Link href={href} className={`${buttonStyles.button} ${buttonStyles.secondary}`}>
      {Icon && <Icon size={15} aria-hidden />}
      {children}
    </Link>
  );
}
