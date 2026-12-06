"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArticlePicker } from "../../ui/ArticlePicker";
import { ScanInput } from "../../ui/ScanInput";
import { useCanOpen } from "../../PermissionsProvider";
import { mobileScanHref } from "../../../lib/mobile";
import type { ScanMatch } from "../../../lib/types";
import { MobileList, MobileNotice, MobileRow, MobileScreen } from "../MobileScreen";
import { useMobileScan } from "./useMobileScan";
import styles from "../Mobile.module.css";
import own from "./MobileArticle.module.css";

// What a scan here can open: an article (EAN or article number), a batch or
// serienummer (its article) or a lagerplats (its articles).
const KINDS = ["article", "batch", "location"] as const;

function hrefOf(m: ScanMatch): string | null {
  return mobileScanHref(m.kind === "batch" ? { kind: "batch", id: m.id, articleId: m.articleId } : m);
}

function matchTitle(m: ScanMatch): string {
  if (m.kind === "article") return `${m.articleNumber} ${m.name}`;
  if (m.kind === "batch") return `${m.batchNumber} · ${m.articleNumber} ${m.articleName}`;
  if (m.kind === "location") return m.name;
  return "";
}

const KIND_LABELS: Partial<Record<ScanMatch["kind"], string>> = { article: "Artikel", batch: "Batch", location: "Lagerplats" };

// Artikel och saldo: find the article — scan its streckkod (or a batch, or a
// lagerplats' label) or search by number or benämning — and open it.
export function MobileArticleFind() {
  const router = useRouter();
  const canOpen = useCanOpen();
  const [matches, setMatches] = useState<ScanMatch[] | null>(null);
  const { scan, message, setMessage, busy } = useMobileScan(KINDS, (found, code) => {
    const openable = found.filter((m) => {
      const href = hrefOf(m);
      return href !== null && canOpen(href);
    });
    if (openable.length === 1) {
      router.push(hrefOf(openable[0]!)!);
      return;
    }
    if (openable.length === 0) {
      setMessage({ tone: "warn", text: `${code} finns, men inget som går att öppna här.` });
      return;
    }
    setMatches(openable);
  });

  return (
    <MobileScreen title="Artikel och saldo" back="/mobil">
      <div className={styles.section}>
        <span className={styles.label}>Skanna</span>
        <ScanInput
          onScan={(code) => {
            setMatches(null);
            void scan(code);
          }}
          placeholder="Streckkod, artikelnummer eller lagerplats"
        />
        {busy && <p className={styles.muted}>Söker…</p>}
        {message && <MobileNotice tone={message.tone}>{message.text}</MobileNotice>}
        {matches && (
          <MobileList label="Träffar">
            {matches.map((m) => (
              <MobileRow key={`${m.kind}-${m.id}`} href={hrefOf(m)!} title={matchTitle(m)} sub={KIND_LABELS[m.kind]} />
            ))}
          </MobileList>
        )}
      </div>

      <div className={`${styles.field} ${own.touchField}`}>
        <label className={styles.label} htmlFor="mobile-article-search">
          Sök artikel
        </label>
        <ArticlePicker
          id="mobile-article-search"
          value={null}
          onChange={(article) => {
            if (article) router.push(`/mobil/artikel/${article.id}`);
          }}
        />
      </div>
    </MobileScreen>
  );
}
