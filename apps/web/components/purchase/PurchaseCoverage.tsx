"use client";

import { useEffect, useRef, useState } from "react";
import { GatedLink } from "../ui/GatedLink";
import { FormNotice } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { formatQuantity } from "../../lib/format";
import { toUnitQuantity, type UnitFactor } from "../../lib/units";
import {
  COVERAGE_STATUSES,
  lateText,
  needText,
  needWarningLines,
  type PurchaseCoverageEnd,
  type PurchaseCoverageRow,
  type PurchaseCoverageTarget,
  type PurchaseOrderCoverage,
} from "../../lib/purchaseCoverage";
import styles from "../manufacturing/Pegging.module.css";

// Till på inköpsordern (KO → TO → inköp, etapp 3): the coverage of an open
// order, read with the card and again when its rows change (router.refresh
// hands new rows). A failed read shows nothing — Till is information.
export function usePurchaseCoverage(orderId: string, status: string, refreshKey: unknown): PurchaseOrderCoverage | null {
  const [coverage, setCoverage] = useState<PurchaseOrderCoverage | null>(null);
  const seq = useRef(0);
  const open = COVERAGE_STATUSES.has(status);
  useEffect(() => {
    const mine = ++seq.current;
    if (!open) {
      setCoverage(null);
      return;
    }
    apiFetch<PurchaseOrderCoverage>(`/api/v1/purchase-orders/${orderId}/coverage`)
      .then((c) => {
        if (mine === seq.current) setCoverage(c);
      })
      .catch(() => {
        if (mine === seq.current) setCoverage(null);
      });
  }, [orderId, open, refreshKey]);
  return coverage;
}

// Read once more after a write that moved the dates (Bekräfta, Bekräfta
// rader) — the warning words what it finds.
export async function fetchNeedWarnings(orderId: string, rows: readonly { id: string; articleNumber: string }[]): Promise<string[]> {
  try {
    return needWarningLines(await apiFetch<PurchaseOrderCoverage>(`/api/v1/purchase-orders/${orderId}/coverage`), rows);
  } catch {
    return [];
  }
}

function DocLink({ kind, id, children }: { kind: "manufacturing_order" | "sales_order"; id: string | null; children: string }) {
  if (!id) return <>{children}</>;
  return <GatedLink href={kind === "sales_order" ? `/forsaljning/ordrar/${id}` : `/tillverkning/ordrar/${id}`}>{children}</GatedLink>;
}

function Ends({ ends }: { ends: PurchaseCoverageEnd[] }) {
  if (ends.length === 0) return null;
  return (
    <>
      {" → "}
      {ends.map((e, i) => (
        <span key={i}>
          {i > 0 && ", "}
          {e.kind === "stock" ? (
            "lager"
          ) : (
            <>
              <DocLink kind="sales_order" id={e.salesOrderId}>
                {e.orderNumber ?? "–"}
              </DocLink>
              {e.customer ? ` ${e.customer}` : ""}
            </>
          )}
        </span>
      ))}
    </>
  );
}

function TargetLine({ target, qty }: { target: PurchaseCoverageTarget; qty: string | null }) {
  const need = needText(target);
  return (
    <span className={styles.line}>
      Till{" "}
      {target.kind === "stock" ? (
        "negativt lagersaldo"
      ) : target.kind === "sales_order" ? (
        <>
          <DocLink kind="sales_order" id={target.documentId}>
            {target.documentNumber ?? "–"}
          </DocLink>
          {target.partner ? ` ${target.partner}` : ""}
        </>
      ) : (
        <>
          {target.operationSequenceNo !== null && `Op ${target.operationSequenceNo} på `}
          <DocLink kind="manufacturing_order" id={target.documentId}>
            {target.documentNumber ?? "–"}
          </DocLink>
          <Ends ends={target.ends} />
        </>
      )}
      {need && ` · ${need}`}
      {qty && ` · ${qty}`}
      {target.late && <span className={styles.late}> · {lateText(target.daysLate)}</span>}
    </span>
  );
}

// The lines under the row's Benämning: one per demand the row covers, then
// what is left for stock. The quantity only when several share the row.
export function PurchaseRowTill({ covered, unitFactor, unitCode }: { covered: PurchaseCoverageRow | null; unitFactor: UnitFactor; unitCode: string }) {
  if (!covered || (covered.targets.length === 0 && !(covered.surplus > 0))) return null;
  const inUnit = (q: number) => `${formatQuantity(toUnitQuantity(q, unitFactor))} ${unitCode}`;
  const showQty = covered.targets.length > 1 || covered.surplus > 0;
  return (
    <div className={styles.lines} style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
      {covered.targets.map((t, i) => (
        <TargetLine key={i} target={t} qty={showQty ? inUnit(t.quantity) : null} />
      ))}
      {covered.surplus > 0 && <span className={styles.line}>Till lager · {inUnit(covered.surplus)}</span>}
    </div>
  );
}

// After Bekräfta, Bekräfta rader or an ordererkännande: the rows that now
// come after what they cover needs them. Never blocks.
export function NeedWarnings({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <FormNotice role="status">
      <strong>Kommer för sent för behovet</strong>
      {lines.map((line, i) => (
        <span key={i} style={{ display: "block" }}>
          {line}
        </span>
      ))}
    </FormNotice>
  );
}

// The ordererkännande's view once applied: the order's rows as they stand.
export function PurchaseNeedWarnings({ orderId, rows }: { orderId: string; rows: readonly { id: string; articleNumber: string }[] }) {
  const [lines, setLines] = useState<string[]>([]);
  const rowKey = rows.map((r) => r.id).join(",");
  useEffect(() => {
    let cancelled = false;
    void fetchNeedWarnings(orderId, rows).then((found) => {
      if (!cancelled) setLines(found);
    });
    return () => {
      cancelled = true;
    };
    // rows by their ids: a new array with the same rows is the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, rowKey]);
  return <NeedWarnings lines={lines} />;
}
