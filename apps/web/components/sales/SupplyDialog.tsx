"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { FormActions, FormError, FormHint, FormNotice } from "../ui/Form";
import { GatedLink } from "../ui/GatedLink";
import { HelpLink } from "../ui/HelpLink";
import { SectionHeading } from "../ui/SectionHeading";
import { PdfActions } from "../documents/PdfActions";
import { SendEmailModal } from "../mail/MailSection";
import { StatusPill } from "../ui/StatusPill";
import { useCan } from "../PermissionsProvider";
import { apiFetch, ApiError } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatQuantity } from "../../lib/format";
import { fetchPurchaseOrderRecipientAndLanguage } from "../../lib/mail";
import type { DocumentLanguage } from "../../lib/documentLanguage";
import {
  REFILL_REASON_LABELS,
  SUPPLY_ROW_LABELS,
  defaultSetDeliveryDate,
  supplyButtonLabel,
  supplyHasWork,
  supplyHintText,
  supplyPayload,
  supplyPermissionProblem,
  type CreateSupplyResult,
  type SupplyPreview,
} from "../../lib/supply";
import styles from "../manufacturing/Pegging.module.css";

interface Props {
  open: boolean;
  onClose: () => void;
  salesOrderId: string;
  onCreated: () => void;
}

// Skapa det som saknas (KO → TO → inköp, etapp 1): what the kundorder still
// lacks, made and bought in ONE action — the TO tree (the reservation's),
// the bought rows per supplier (on the supplier's oldest open draft or a new
// one) and the lego operations of the new TOs. Lagerstyrda articles are the
// behovsberäkning's: shown, with its own refill proposals to tick (off by
// default). Everything is the server's; the dialog shows and sends back what
// it showed.
export function SupplyDialog(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Skapa det som saknas" wide>
      {props.open && <SupplyForm {...props} />}
    </Modal>
  );
}

function SupplyForm({ onClose, salesOrderId, onCreated }: Props) {
  const can = useCan();
  const canMakeOrders = can(["forsaljning", "tillverkning"]);
  const canBuy = can(["inkop", "tillverkning"]);
  const canMakeRefill = can(["tillverkning"]);
  const [preview, setPreview] = useState<SupplyPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changedNotice, setChangedNotice] = useState(false);
  const [pending, setPending] = useState(false);
  const [lockPlans, setLockPlans] = useState(true);
  const [setDate, setSetDate] = useState(false);
  const [refillKeys, setRefillKeys] = useState<Set<string>>(new Set());
  const [created, setCreated] = useState<CreateSupplyResult | null>(null);
  // One write at a time: the ref closes the gap before `pending` renders.
  const inFlight = useRef(false);

  // A new preview (the first, or a 409's) resets the choices that hang on it.
  function adopt(next: SupplyPreview) {
    setPreview(next);
    setSetDate(defaultSetDeliveryDate(next));
    setRefillKeys(new Set());
  }

  useEffect(() => {
    let cancelled = false;
    apiFetch<SupplyPreview>(`/api/v1/sales-orders/${salesOrderId}/supply?withRefills=true`)
      .then((p) => {
        if (!cancelled) adopt(p);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, "Kunde inte räkna vad som saknas"));
      });
    return () => {
      cancelled = true;
    };
  }, [salesOrderId]);

  async function submit() {
    if (!preview || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setChangedNotice(false);
    setPending(true);
    try {
      const res = await apiFetch<CreateSupplyResult>(`/api/v1/sales-orders/${salesOrderId}/supply`, {
        method: "POST",
        body: JSON.stringify(supplyPayload(preview, { lockPlans, setDeliveryDate: setDate, refillKeys })),
      });
      setCreated(res);
      onCreated();
    } catch (err) {
      // supply-changed: the 409 body carries the fresh preview — shown in
      // place of the old one, the choices reset.
      const body = err instanceof ApiError && err.status === 409 ? (err.body as { code?: string; result?: SupplyPreview } | undefined) : undefined;
      if (body?.code === "supply-changed" && body.result) {
        adopt(body.result);
        setChangedNotice(true);
      } else {
        setError(apiErrorMessage(err, "Kunde inte skapa det som saknas"));
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  if (created) return <SupplyResult result={created} onClose={onClose} canBuy={canBuy} />;

  const work = preview ? supplyHasWork(preview) : false;
  const refillSelected = refillKeys.size > 0;
  const permission = preview ? supplyPermissionProblem(preview, { makeOrders: canMakeOrders, buy: canBuy }) : null;
  const purchaseGroups = preview?.groups.filter((g) => g.kind === "purchase") ?? [];
  const legoGroups = preview?.groups.filter((g) => g.kind === "subcontract") ?? [];
  const lateDate = preview && preview.deliveryDate !== null && preview.promisedDeliveryDate !== null && preview.deliveryDate > preview.promisedDeliveryDate;

  return (
    <>
      <div className={styles.intro}>
        <span>
          Tillverkningsordrar och inköp för det ordern saknar, i ett svep. Inköpen blir utkast — granska och skicka dem som vanligt.
        </span>
        <HelpLink chapter="forsaljning" anchor="skapa-det-som-saknas" label="Hjälp om Skapa det som saknas" />
      </div>
      <FormError margin="below">{error}</FormError>
      {changedNotice && <FormNotice role="status">Läget har ändrats sedan förhandsvisningen — den har räknats om. Kontrollera och försök igen.</FormNotice>}
      {!preview && !error && <p>Räknar…</p>}

      {preview && (
        <>
          <p className={styles.surplus}>
            <span className={styles.label}>Beräknad leverans </span>
            {preview.deliveryDate ?? "inget datum inom två år"}
            {preview.promisedDeliveryDate && (
              <span className={lateDate ? styles.late : styles.muted}> · lovat {preview.promisedDeliveryDate}</span>
            )}
          </p>

          <SectionHeading>Orderns rader</SectionHeading>
          <ul className={styles.list}>
            {preview.rows.map((r) => (
              <li key={r.rowKey} className={styles.item}>
                <div className={styles.itemBody}>
                  <div>
                    <strong>{r.articleNumber}</strong> · {r.articleName}
                  </div>
                  <div className={styles.dates}>
                    <span>
                      <span className={styles.label}>Antal </span>
                      {formatQuantity(r.quantity)}
                    </span>
                    <span>{SUPPLY_ROW_LABELS[r.supply]}</span>
                    {r.readyDate && (
                      <span>
                        <span className={styles.label}>Klar </span>
                        {r.readyDate}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {preview.manufacture.length > 0 && (
            <>
              <SectionHeading>Tillverkas ({preview.manufacture.length} TO)</SectionHeading>
              <ul className={styles.list}>
                {preview.manufacture.map((m) => (
                  <li key={m.key} className={styles.item} style={{ marginLeft: Math.min(m.level - 1, 4) * 16 }}>
                    <div className={styles.itemBody}>
                      <div>
                        <strong>{m.articleNumber}</strong> · {m.articleName}
                      </div>
                      <div className={styles.dates}>
                        <span>
                          <span className={styles.label}>Antal </span>
                          {formatQuantity(m.quantity)}
                        </span>
                        <span>
                          <span className={styles.label}>Klar </span>
                          {m.readyDate}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {purchaseGroups.length > 0 && (
            <>
              <SectionHeading>Köps</SectionHeading>
              {purchaseGroups.map((g) => (
                <div key={g.key}>
                  <p className={styles.surplus}>
                    <strong>{g.supplierName}</strong>
                    <span className={styles.muted}>
                      {" "}
                      — {g.target ? `läggs till på utkastet ${g.target.orderNumber}` : "ny inköpsorder"}
                    </span>
                  </p>
                  <ul className={styles.list}>
                    {g.lines.map((l) => (
                      <li key={l.key} className={styles.item}>
                        <div className={styles.itemBody}>
                          <div>
                            <strong>{l.articleNumber}</strong> · {l.articleName}
                          </div>
                          <div className={styles.dates}>
                            <span>
                              <span className={styles.label}>Antal </span>
                              {formatQuantity(l.quantity)}
                            </span>
                            {l.needDate && (
                              <span>
                                <span className={styles.label}>Behövs </span>
                                {l.needDate}
                              </span>
                            )}
                            <span>
                              <span className={styles.label}>Önskat leveransdatum </span>
                              {l.deliveryDate ?? "—"}
                              {l.late && <span className={styles.late}> · kommer efter behovet</span>}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}

          {legoGroups.length > 0 && (
            <>
              <SectionHeading>Lego</SectionHeading>
              {legoGroups.map((g) => (
                <div key={g.key}>
                  <p className={styles.surplus}>
                    <strong>{g.supplierName}</strong>
                    <span className={styles.muted}>
                      {" "}
                      — {g.target ? `läggs till på utkastet ${g.target.orderNumber}` : "ny inköpsorder"}
                    </span>
                  </p>
                  <ul className={styles.list}>
                    {g.lines.map((l) => (
                      <li key={l.key} className={styles.item}>
                        <div className={styles.itemBody}>
                          <div>
                            <strong>{l.articleNumber}</strong> · Op {l.sequenceNo} på den nya tillverkningsordern
                          </div>
                          <div className={styles.dates}>
                            <span>
                              <span className={styles.label}>Antal </span>
                              {formatQuantity(l.quantity)}
                            </span>
                            <span>
                              <span className={styles.label}>Tillbaka </span>
                              {l.deliveryDate ?? "—"}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}

          {preview.stock.length > 0 && (
            <>
              <SectionHeading>Lagerstyrt</SectionHeading>
              <FormHint attached>
                Lagerstyrda artiklar köps och tillverkas inte per order — de fylls på mot säkerhetslagret i Behovsberäkningen. Kryssa i en
                påfyllnad för att skapa den nu (behovsberäkningens eget förslag).
              </FormHint>
              <ul className={styles.list}>
                {preview.stock.map((s) => (
                  <li key={s.articleId} className={styles.item}>
                    <div className={styles.itemBody}>
                      <div>
                        <strong>{s.articleNumber}</strong> · {s.articleName}
                      </div>
                      <div className={styles.late}>Ordern saknar {formatQuantity(s.shortQuantity)} — lager och inkommande räcker inte</div>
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
                      {s.refills !== null && s.refills.length === 0 && (
                        <span className={styles.muted}>Behovsberäkningen föreslår ingen påfyllnad just nu.</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {preview.withoutSupplier.length > 0 && (
            <>
              <SectionHeading>Saknar leverantör</SectionHeading>
              <ul className={styles.notes}>
                {preview.withoutSupplier.map((w, i) => (
                  <li key={i}>
                    {w.articleNumber}
                    {w.sequenceNo !== null ? ` Op ${w.sequenceNo}` : ""} · {formatQuantity(w.quantity)} —{" "}
                    {w.kind === "subcontract" ? "legooperationen saknar leverantör" : "artikeln saknar huvudleverantör"}, köps inte här
                  </li>
                ))}
              </ul>
            </>
          )}

          {preview.notes.length > 0 && (
            <ul className={styles.notes}>
              {preview.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}

          {!work && !refillSelected && <p>Ordern saknar inget som skapas här.</p>}

          {(work || refillSelected) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, margin: "var(--space-3) 0" }}>
              {preview.manufacture.length > 0 && (
                <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Checkbox checked={lockPlans} disabled={pending} onChange={(e) => setLockPlans(e.target.checked)} />
                  Lås dagarna så att leveransdatumet håller
                </label>
              )}
              {preview.deliveryDate !== null && preview.deliveryDate !== preview.promisedDeliveryDate && (
                <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Checkbox checked={setDate} disabled={pending} onChange={(e) => setSetDate(e.target.checked)} />
                  Sätt orderns leveransdatum till {preview.deliveryDate}
                </label>
              )}
            </div>
          )}
          {permission && <FormNotice>{permission}</FormNotice>}
        </>
      )}

      <FormActions>
        <Button type="button" variant="secondary" onClick={onClose}>
          Avbryt
        </Button>
        {preview && (work || refillSelected) && (
          <Button type="button" disabled={pending || permission !== null} onClick={submit}>
            {pending ? "Skapar…" : work ? supplyButtonLabel(preview) : "Skapa påfyllnad"}
          </Button>
        )}
      </FormActions>
    </>
  );
}

function SupplyResult({ result, onClose, canBuy }: { result: CreateSupplyResult; onClose: () => void; canBuy: boolean }) {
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
        <FormError>
          Påfyllnaden kunde inte skapas för {result.refill.errors.map((e) => `${e.articleNumber} (${e.message})`).join(", ")}
        </FormError>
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

// The kundorder card's line (the user's choice 2026-12-01: no automation,
// a line saying what lacks an order): read with the card and again when the
// card's rows change (router.refresh). Without the refills — the dialog reads
// those. Nothing missing, or a failed read, shows nothing.
export function SupplyHint({ salesOrderId, refreshKey, onOpen }: { salesOrderId: string; refreshKey: unknown; onOpen: () => void }) {
  const [counts, setCounts] = useState<SupplyPreview["counts"] | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    apiFetch<SupplyPreview>(`/api/v1/sales-orders/${salesOrderId}/supply`)
      .then((p) => {
        if (mine === seq.current) setCounts(p.counts);
      })
      .catch(() => {
        if (mine === seq.current) setCounts(null);
      });
  }, [salesOrderId, refreshKey]);
  const text = counts ? supplyHintText(counts) : null;
  if (!text) return null;
  return (
    <FormNotice>
      <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span>{text}</span>
        <Button type="button" variant="ghost" size="small" onClick={onOpen}>
          Skapa det som saknas…
        </Button>
      </span>
    </FormNotice>
  );
}
