"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { ArrowDownToLine, ArrowLeftRight, ClipboardList, Clock, Factory, FileText, Package, Timer, Truck, type LucideProps } from "lucide-react";
import { useCanOpen } from "../PermissionsProvider";
import { useDevice } from "../PhoneGuard";
import { STAMP_TERMINAL, fullNavAllowedOn, type Device } from "../../lib/mobile";
import { MobileAccount } from "./MobileAccount";
import { MobileScanLookup } from "./MobileScanLookup";
import { MobileList, MobileRow, MobileScreen } from "./MobileScreen";
import { StatusPill } from "../ui/StatusPill";
import styles from "./Mobile.module.css";

type ModuleKey = "articles" | "purchase" | "sales" | "manufacturing" | "stock";

// The routines of the mobile part, in the order the start shows them. Each
// is shown only when the account can open its screen (lib/pageAccess.ts).
const TILES: readonly { href: string; label: string; module: ModuleKey; icon: ComponentType<LucideProps> }[] = [
  { href: "/mobil/inleverans", label: "Inleverans", module: "purchase", icon: ArrowDownToLine },
  { href: "/mobil/utleverans", label: "Utleverans", module: "sales", icon: Truck },
  { href: "/mobil/inkopsorder", label: "Inköpsorder", module: "purchase", icon: FileText },
  { href: "/mobil/kundorder", label: "Kundorder", module: "sales", icon: ClipboardList },
  { href: "/mobil/tillverkningsorder", label: "Tillverkningsorder", module: "manufacturing", icon: Factory },
  { href: "/mobil/artikel", label: "Artikel och saldo", module: "articles", icon: Package },
  { href: "/mobil/flytta", label: "Flytta", module: "stock", icon: ArrowLeftRight },
  { href: "/mobil/stampla", label: "Stämpla", module: "manufacturing", icon: Clock },
  { href: "/mobil/rapportera", label: "Rapportera", module: "manufacturing", icon: Timer },
];

const TERMINAL_TILE: (typeof TILES)[number] = { href: STAMP_TERMINAL, label: "Stämpelterminal", module: "manufacturing", icon: Clock };

// The day at a glance: counts read by the page (null = not read — no access
// or the read failed; the row is left out).
export interface MobileTodayCounts {
  receiptsDue: number | null;
  deliveriesDue: number | null;
  latePurchaseOrders: number | null;
}

export function MobileStart({
  user,
  today,
  dateLabel,
  initialDevice,
}: {
  user: { name: string; role: string; fullNavOnPhone: boolean; fullNavOnTablet: boolean };
  today: MobileTodayCounts;
  dateLabel: string;
  initialDevice: Device;
}) {
  const canOpen = useCanOpen();
  const device = useDevice(initialDevice);
  // Öppna hela Nav: the device's own setting (a computer always may).
  const fullNav = fullNavAllowedOn(device, user);
  // A tablet opens the stamp terminal itself, närvaro and all (the user's
  // choice) — its tile instead of Stämpla, the work-only screen for a phone.
  const tiles = (device === "tablet" ? TILES.map((t) => (t.href === "/mobil/stampla" ? TERMINAL_TILE : t)) : TILES).filter((t) =>
    canOpen(t.href),
  );
  const todayRows = [
    today.receiptsDue !== null && (
      <MobileRow key="receipts" href="/mobil/inleverans" title="Inleveranser som väntas" end={<strong>{today.receiptsDue}</strong>} />
    ),
    today.deliveriesDue !== null && (
      <MobileRow key="deliveries" href="/mobil/utleverans" title="Kundorder att leverera" end={<strong>{today.deliveriesDue}</strong>} />
    ),
    today.latePurchaseOrders !== null && (
      <MobileRow
        key="late"
        href="/mobil/inkopsorder?status=late"
        title="Sena inköpsorder"
        end={
          today.latePurchaseOrders > 0 ? (
            <StatusPill status="delayed" label={`${today.latePurchaseOrders} sena`} />
          ) : (
            <strong>0</strong>
          )
        }
      />
    ),
  ].filter(Boolean);

  return (
    <MobileScreen
      header={
        <div className={styles.wordmark}>
          <span className={styles.wordmarkNav}>nav</span>
          <span className={styles.wordmarkMobile}>mobil</span>
        </div>
      }
      action={<MobileAccount name={user.name} role={user.role} fullNav={fullNav} />}
    >
      <p className={styles.muted}>{dateLabel}</p>

      <MobileScanLookup />

      {todayRows.length > 0 && (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>I dag</h2>
          <MobileList label="I dag">{todayRows}</MobileList>
        </section>
      )}

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Rutiner</h2>
        {tiles.length === 0 ? (
          <p className={styles.muted}>Din behörighetsgrupp ger inga rutiner i mobildelen.</p>
        ) : (
          <div className={styles.tiles}>
            {tiles.map(({ href, label, module, icon: Icon }) => (
              <Link key={href} href={href} className={styles.tile}>
                <span className={styles.tileIcon} data-module={module}>
                  <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                </span>
                {label}
              </Link>
            ))}
          </div>
        )}
      </section>

      {fullNav && (
        // A route handler (sets the choice and redirects) — a plain link, not next/link.
        <a href="/mobil/hela" className={styles.secondary} style={{ marginTop: "auto" }}>
          Öppna hela Nav
        </a>
      )}
    </MobileScreen>
  );
}
