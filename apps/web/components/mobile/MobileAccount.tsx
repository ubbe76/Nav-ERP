"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { logout } from "../../lib/api";
import { clearBrowserTraces } from "../../lib/commandPalette";
import styles from "./Mobile.module.css";

const ROLE_LABELS: Record<string, string> = { admin: "Administratör", supervisor: "Arbetsledare", user: "Användare" };

// The start screen's account button: name and role, Mina inställningar,
// Hjälp, Öppna hela Nav (only with Får öppna hela Nav på telefonen) and
// Logga ut. Closes on Esc and on a tap outside.
// `fullNav`: the device's Får öppna hela Nav (lib/mobile.ts fullNavAllowedOn).
export function MobileAccount({ name, role, fullNav }: { name: string; role: string; fullNav: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: PointerEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleLogout() {
    await logout();
    clearBrowserTraces();
    router.push("/login");
    router.refresh();
  }

  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={styles.accountWrap} ref={wrapRef}>
      <button
        type="button"
        className={styles.iconButton}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Konto för ${name}`}
        onClick={() => setOpen(!open)}
      >
        <span className={styles.avatar} aria-hidden="true">
          {initials}
        </span>
      </button>
      {open && (
        <div className={styles.accountPanel}>
          <div className={styles.accountWho}>
            <strong>{name}</strong>
            <span className={styles.muted}>{ROLE_LABELS[role] ?? role}</span>
          </div>
          <Link href="/mobil/installningar" className={styles.accountItem}>
            Mina inställningar
          </Link>
          <Link href="/mobil/hjalp/mobilen" className={styles.accountItem}>
            Hjälp
          </Link>
          {fullNav && (
            // A route handler (sets the choice and redirects) — a plain link, not next/link.
            <a href="/mobil/hela" className={styles.accountItem}>
              Öppna hela Nav
            </a>
          )}
          <button type="button" className={styles.accountItem} onClick={() => void handleLogout()}>
            Logga ut
          </button>
        </div>
      )}
    </div>
  );
}
