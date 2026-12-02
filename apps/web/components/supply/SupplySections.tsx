"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormActions, FormError, FormHint, FormNotice } from "../ui/Form";
import { GatedLink } from "../ui/GatedLink";
import { SectionHeading } from "../ui/SectionHeading";
import { PdfActions } from "../documents/PdfActions";
import { SendEmailModal } from "../mail/MailSection";
import { StatusPill } from "../ui/StatusPill";
import { formatQuantity } from "../../lib/format";
import { fetchPurchaseOrderRecipientAndLanguage } from "../../lib/mail";
import type { DocumentLanguage } from "../../lib/documentLanguage";
import { REFILL_REASON_LABELS, type CreateSupplyResult, type SupplyGroup, type SupplyPreview } from "../../lib/supply";
import styles from "../manufacturing/Pegging.module.css";

// Skapa det som saknas — the parts the kundorder's and the TO card's dialogs
// share (KO → TO → inköp, etapp 1 and 2): the bought and lego lines per
// supplier, the lagerstyrda articles with their refills, the lines without a
// supplier, the notes and the result card with Maila. Everything shown is
// the server's preview.

// Köps / Lego: one block per supplier — on its draft or a new order.
// `ownOrderNumber`: a lego line without a batch is an operation of the TO
// the dialog is for (the TO card); otherwise it is a new TO's.
export function SupplyGroupsSection({ groups, kind, ownOrderNumber }: { groups: SupplyGroup[]; kind: "purchase" | "subcontract"; ownOrderNumber?: string }) {
  const list = groups.filter((g) => g.kind === kind);
  if (list.length === 0) return null;
  return (
    <>
      <SectionHeading>{kind === "purchase" ? "Köps" : "Lego"}</SectionHeading>
      {list.map((g) => (
        <div key={g.key}>
          <p className={styles.surplus}>
            <strong>{g.supplierName}</strong>
            <span className={styles.muted}> — {g.target ? `läggs till på utkastet ${g.target.orderNumber}` : "ny inköpsorder"}</span>
          </p>
          <ul className={styles.list}>
            {g.lines.map((l) => (
              <li key={l.key} className={styles.item}>
                <div className={styles.itemBody}>
                  <div>
                    <strong>{l.articleNumber}</strong> ·{" "}
                    {kind === "purchase"
                      ? l.articleName
                      : `Op ${l.sequenceNo} på ${l.batchKey === null && ownOrderNumber ? ownOrderNumber : "den nya tillverkningsordern"}`}
                  </div>
                  <div className={styles.dates}>
                    <span>
                      <span className={styles.label}>Antal </span>
                      {formatQuantity(l.quantity)}
                    </span>
                    {kind === "purchase" && l.needDate && (
                      <span>
                        <span className={styles.label}>Behövs </span>
                        {l.needDate}
                      </span>
                    )}
                    <span>
                      <span className={styles.label}>{kind === "purchase" ? "Önskat leveransdatum " : "Tillbaka "}</span>
                      {l.deliveryDate ?? "—"}
                      {l.late && <span className={styles.late}>{kind === "purchase" ? " · kommer efter behovet" : " · hinner inte"}</span>}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

// Lagerstyrt: the warning and the behovsberäkning's refills, off by default
// (the user's choice 2026-12-01).
export function SupplyStockSection({
  stock,
  owner,
  refillKeys,
  setRefillKeys,
  canBuy,
  canMakeRefill,
  pending,
}: {
  stock: SupplyPreview["stock"];
  owner: "Ordern" | "Tillverkningsordern";
  refillKeys: ReadonlySet<string>;
  setRefillKeys: Dispatch<SetStateAction<Set<string>>>;
  canBuy: boolean;
  canMakeRefill: boolean;
  pending: boolean;
}) {
  if (stock.length === 0) return null;
  return (
    <>
      <SectionHeading>Lagerstyrt</SectionHeading>
      <FormHint attached>
        Lagerstyrda artiklar köps och tillverkas inte per order — de fylls på mot säkerhetslagret i Behovsberäkningen. Kryssa i en påfyllnad
        för att skapa den nu (behovsberäkningens eget förslag).
      </FormHint>
      <ul className={styles.list}>
        {stock.map((s) => (
          <li key={s.articleId} className={styles.item}>
            <div className={styles.itemBody}>
              <div>
                <strong>{s.articleNumber}</strong> · {s.articleName}
              </div>
              <div className={styles.late}>
                {owner} saknar {formatQuantity(s.shortQuantity)} — lager och inkommande räcker inte
              </div>
              {(s.refills ?? []).map((r) => {
                const allowed = r.kind === "manufacture" ? canMakeRefill : canBuy;
                return (
                  <label key={r.key} style={{ display: "flex", alignItems: "center", gap: 8 }} data-disabled={!allowed || undefined}>
                    <Checkbox
                      checked={refillKeys.has(r.key)}
                      disabled={!allowed || pending}
                      onChange={(e) =>
                        setRefillKeys((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(r.key);
                          else next.delete(r.key);
                          return next;
                        })
                      }
                    />
                    <span>
                      {r.kind === "manufacture" ? "Tillverka" : "Köp"} {formatQuantity(r.quantity)} ({REFILL_REASON_LABELS[r.reason]}
                      {r.latestDate ? `, senast ${r.latestDate}` : ""})
                      {r.late && <span className={styles.late}> · passerat</span>}
                    </span>
                  </label>
                );
              })}
              {s.refills !== null && s.refills.length === 0 && <span className={styles.muted}>Behovsberäkningen föreslår ingen påfyllnad just nu.</span>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function SupplyWithoutSupplier({ items }: { items: SupplyPreview["withoutSupplier"] }) {
  if (items.length === 0) return null;
  return (
    <>
      <SectionHeading>Saknar leverantör</SectionHeading>
      <ul className={styles.notes}>
        {items.map((w, i) => (
          <li key={i}>
            {w.articleNumber}
            {w.sequenceNo !== null ? ` Op ${w.sequenceNo}` : ""} · {formatQuantity(w.quantity)} —{" "}
            {w.kind === "subcontract" ? "legooperationen saknar leverantör" : "artikeln saknar huvudleverantör"}, köps inte här
          </li>
        ))}
      </ul>
    </>
  );
}

export function SupplyNotes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <ul className={styles.notes}>
      {notes.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  );
}

// What was made: the IOs (PDF, Skriv ut, Maila) and the TOs, the warnings
// and a refill that Skapa ordrar refused.
export function SupplyResult({
  result,
  onClose,
  canBuy,
}: {
  result: Pick<CreateSupplyResult, "orderNumber" | "purchaseOrders" | "warnings" | "refill"> & {
    deliveryDate?: string | null;
    manufacturingOrders: { id: string; orderNumber: string; articleNumber: string }[];
  };
  onClose: () => void;
  canBuy: boolean;
}) {
  // Maila on a purchase order — the recipient and language from its supplier.
  const [mailTarget, setMailTarget] = useState<{ id: string; orderNumber: string; supplierId: string; supplierName: string } | null>(null);
  const [mailTo, setMailTo] = useState<string | null>(null);
  const [mailLanguage, setMailLanguage] = useState<DocumentLanguage>("sv");
  const [sent, setSent] = useState<string[]>([]);
  useEffect(() => {
    if (!mailTarget) return;
    let cancelled = false;
    setMailTo(null);
    fetchPurchaseOrderRecipientAndLanguage(mailTarget.id).then(({ to, language }) => {
      if (cancelled) return;
      setMailTo(to);
      setMailLanguage(language);
    });
    return () => {
      cancelled = true;
    };
  }, [mailTarget]);

  const purchaseOrders = [...result.purchaseOrders, ...(result.refill?.purchaseOrders ?? []).map((o) => ({ ...o, created: true, kind: "purchase" as const }))];
  const manufacturingOrders = [...result.manufacturingOrders, ...(result.refill?.manufacturingOrders ?? [])];
  return (
    <>
      <FormNotice role="status">
        Klart för {result.orderNumber}: {manufacturingOrders.length} {manufacturingOrders.length === 1 ? "tillverkningsorder" : "tillverkningsordrar"} och{" "}
        {purchaseOrders.length} inköpsorder
        {result.deliveryDate ? ` · leveransdatum ${result.deliveryDate}` : ""}.
      </FormNotice>
      <ul className={styles.list}>
        {purchaseOrders.map((po) => (
          <li key={po.id} className={styles.item}>
            <div className={styles.itemBody}>
              <div>
                <GatedLink href={`/inkop/ordrar/${po.id}`}>{po.orderNumber}</GatedLink> · {po.supplierName} · {po.rowCount}{" "}
                {po.rowCount === 1 ? "rad" : "rader"}
                {!po.created && <span className={styles.muted}> · tillagda på utkastet</span>}
              </div>
              <div className={styles.dates}>
                <PdfActions href={`/api/v1/purchase-orders/${po.id}/pdf`} />
                {canBuy && (
                  <Button type="button" variant="ghost" size="small" onClick={() => setMailTarget(po)}>
                    Maila
                  </Button>
                )}
                {sent.includes(po.id) && <StatusPill status="running" label="Skickad" compact />}
              </div>
            </div>
          </li>
        ))}
        {manufacturingOrders.map((mo) => (
          <li key={mo.id} className={styles.item}>
            <div className={styles.itemBody}>
              <div>
                <GatedLink href={`/tillverkning/ordrar/${mo.id}`}>{mo.orderNumber}</GatedLink> · {mo.articleNumber}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {result.warnings.length > 0 && (
        <FormNotice>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {result.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </FormNotice>
      )}
      {result.refill && result.refill.errors.length > 0 && (
        <FormError>Påfyllnaden kunde inte skapas för {result.refill.errors.map((e) => `${e.articleNumber} (${e.message})`).join(", ")}</FormError>
      )}
      <FormActions>
        <Button type="button" variant="secondary" onClick={onClose}>
          Stäng
        </Button>
      </FormActions>
      {mailTarget && mailTo !== null && (
        <SendEmailModal
          open
          onClose={() => setMailTarget(null)}
          config={{
            label: "Maila",
            modalTitle: `Skicka ${mailTarget.orderNumber} via e-post`,
            endpoint: `/api/v1/purchase-orders/${mailTarget.id}/send-email`,
            ccSupplierId: mailTarget.supplierId,
            mail: { kind: "purchaseOrder", language: mailLanguage, values: { number: mailTarget.orderNumber, supplier: mailTarget.supplierName } },
          }}
          defaultTo={mailTo}
          drawingCount={0}
          onSuccess={() => {
            setSent((prev) => [...prev, mailTarget.id]);
            setMailTarget(null);
          }}
        />
      )}
    </>
  );
}
