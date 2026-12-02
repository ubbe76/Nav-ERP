"use client";

import { useEffect, useRef, useState } from "react";
import { StructureView } from "../planning/StructurePageClient";
import { GatedLink } from "../ui/GatedLink";
import { HelpLink } from "../ui/HelpLink";

// Försörjning (KO → TO → inköp etapp 6): the kundorder's whole supply in one
// place — Att göra and the Strukturvy for the order, with the inköpsordrar's
// status on the leaves. The view reads GET /planning/structure?salesOrderId=
// itself; nothing here is stored. The card keeps every tab mounted (hidden),
// so the tree is read only once the tab has been shown — the structure costs
// a pegging per level — and again when the card is read again (`refreshKey`).
export function SupplyTab({ salesOrderId, refreshKey }: { salesOrderId: string; refreshKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (shown || !ref.current) return;
    // A hidden panel has no box: it never intersects until the tab opens.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [shown]);
  return (
    <div ref={ref}>
      <p style={{ margin: "0 0 var(--space-3)", display: "flex", flexWrap: "wrap", gap: "var(--space-3)", alignItems: "center", fontSize: 13.5 }}>
        <GatedLink href={`/tillverkning/struktur?ko=${salesOrderId}`}>Öppna i Strukturvyn</GatedLink>
        <HelpLink chapter="forsaljning" anchor="forsorjning" label="Hjälp om Försörjning" />
      </p>
      {shown && <StructureView query={`salesOrderId=${encodeURIComponent(salesOrderId)}`} embedded refreshKey={refreshKey} />}
    </div>
  );
}
