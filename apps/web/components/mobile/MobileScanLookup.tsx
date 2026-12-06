"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ScanInput } from "../ui/ScanInput";
import { useCanOpen } from "../PermissionsProvider";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { mobileScanHref } from "../../lib/mobile";
import type { ScanMatch, ScanResult } from "../../lib/types";
import { MobileList, MobileNotice, MobileRow } from "./MobileScreen";
import styles from "./Mobile.module.css";

const KIND_LABELS: Record<ScanMatch["kind"], string> = {
  location: "Lagerplats",
  article: "Artikel",
  purchaseOrder: "Inköpsorder",
  salesOrder: "Kundorder",
  manufacturingOrder: "Tillverkningsorder",
  batch: "Batch",
};

function matchTitle(m: ScanMatch): string {
  switch (m.kind) {
    case "location":
      return m.name;
    case "article":
      return `${m.articleNumber} ${m.name}`;
    case "purchaseOrder":
    case "salesOrder":
      return `${m.orderNumber} · ${m.partyName}`;
    case "manufacturingOrder":
      return `${m.orderNumber} · ${m.articleNumber} ${m.articleName}`;
    case "batch":
      return `${m.batchNumber} · ${m.articleNumber} ${m.articleName}`;
  }
}

function hrefOf(m: ScanMatch): string | null {
  return mobileScanHref(m.kind === "batch" ? { kind: "batch", id: m.id, articleId: m.articleId } : m);
}

// The start screen's Skanna eller sök: GET /scan (the same lookup as Lager →
// Skanna), then one match the account can open goes straight to its screen;
// several are listed; none says so. A slow answer for an earlier scan never
// overwrites a newer one.
export function MobileScanLookup() {
  const router = useRouter();
  const canOpen = useCanOpen();
  const [matches, setMatches] = useState<ScanMatch[] | null>(null);
  const [message, setMessage] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);

  async function onScan(code: string) {
    const mine = ++sequence.current;
    setLoading(true);
    setMessage(null);
    setMatches(null);
    try {
      const found = await apiFetch<ScanResult>(`/api/v1/scan?code=${encodeURIComponent(code)}`);
      if (mine !== sequence.current) return;
      const openable = found.matches.filter((m) => {
        const href = hrefOf(m);
        return href !== null && canOpen(href);
      });
      if (openable.length === 1) {
        router.push(hrefOf(openable[0]!)!);
        return;
      }
      if (openable.length === 0) {
        setMessage({
          tone: "warn",
          text: found.matches.length === 0 ? `Hittade inget för ${code}.` : `${code} finns, men inget som går att öppna här.`,
        });
        return;
      }
      setMatches(openable);
    } catch (err) {
      if (mine === sequence.current) setMessage({ tone: "error", text: apiErrorMessage(err, "Kunde inte slå upp koden") });
    } finally {
      if (mine === sequence.current) setLoading(false);
    }
  }

  return (
    <div className={styles.section}>
      <span className={styles.label}>Skanna eller sök</span>
      <ScanInput onScan={(code) => void onScan(code)} placeholder="Order, artikel eller lagerplats" />
      {loading && <p className={styles.muted}>Söker…</p>}
      {message && <MobileNotice tone={message.tone}>{message.text}</MobileNotice>}
      {matches && (
        <MobileList label="Träffar">
          {matches.map((m) => (
            <MobileRow key={`${m.kind}-${m.id}`} href={hrefOf(m)!} title={matchTitle(m)} sub={KIND_LABELS[m.kind]} />
          ))}
        </MobileList>
      )}
    </div>
  );
}
