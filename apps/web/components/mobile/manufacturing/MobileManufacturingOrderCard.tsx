"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { StatusPill } from "../../ui/StatusPill";
import { MaterialMarks } from "../../manufacturing/MaterialMarks";
import { useCanOpen } from "../../PermissionsProvider";
import { useDevice } from "../../PhoneGuard";
import { API_URL } from "../../../lib/api";
import { configurationLines } from "../../../lib/configurationLines";
import { formatQuantity } from "../../../lib/format";
import {
  MOBILE_MO_ROOT,
  OPERATION_STATE_PILL,
  coverageOfMaterial,
  hasWorkableOperation,
  isWorkableOperation,
  materialCoverageLines,
  mobileReportHref,
  mobileStampHref,
  operationState,
  operationsDoneText,
  plannedDaysText,
} from "../../../lib/mobileManufacturingOrder";
import { toUnitQuantity } from "../../../lib/units";
import {
  MANUFACTURING_ORDER_STATUS_PILL,
  type CoverageMaterial,
  type LegoPurchaseOperation,
  type ManufacturingOrder,
  type ManufacturingOrderCoverage,
  type MOMaterialConsumption,
  type MOOperation,
  type OrderRevisions,
  type RevisionFile,
} from "../../../lib/types";
import { MobileFact, MobileList, MobileNotice, MobileRow, MobileScreen } from "../MobileScreen";
import styles from "../Mobile.module.css";
import own from "./MobileManufacturingOrder.module.css";

// One tillverkningsorder in the mobile part (the user 2026-12-09: an
// overview with Rapportera — lib/mobileManufacturingOrder.ts), read only and
// without prices: the status and its marks (Sen, Halvfabrikat sent,
// Material saknas/sent), quantity and received, Färdigdatum and the planned
// days, the kundorder, the operations with OK/kasserat, the material with
// planned/consumed and what covers it, and the drawings. Rapportera (the
// order, or one operation from its row) and Stämpla (the order's
// operations; a tablet stamps at the terminal) when the order has an
// operation to work on.
export function MobileManufacturingOrderCard({
  order,
  operations,
  materials,
  coverage,
  revisions,
  legoPurchases,
}: {
  order: ManufacturingOrder;
  operations: MOOperation[];
  materials: MOMaterialConsumption[];
  coverage: ManufacturingOrderCoverage | null;
  revisions: OrderRevisions | null;
  legoPurchases: LegoPurchaseOperation[];
}) {
  const canOpen = useCanOpen();
  const device = useDevice();
  const pill = MANUFACTURING_ORDER_STATUS_PILL[order.status];
  const unit = order.articleUnitCode ?? "st";
  const quantity = Number(order.quantity);
  const received = Number(order.quantityReceived);
  const workable = hasWorkableOperation(order.status, operations);
  const canReport = workable && canOpen("/mobil/rapportera");
  const canStamp = workable && device !== "tablet" && canOpen("/mobil/stampla");
  // The coverage reflects the material marks of this very read.
  const componentLate = coverage?.componentLate ?? order.componentLate === true;
  const materialLate = coverage?.materialLate ?? order.materialLate === true;
  const materialMissing = coverage?.materialMissing ?? order.materialMissing === true;
  const planned = plannedDaysText(order.plannedStartDate, order.plannedEndDate);
  const articleHref = canOpen("/mobil/artikel") ? `/mobil/artikel/${order.articleId}` : null;
  const salesHref = order.salesOrder && canOpen("/mobil/kundorder") ? `/mobil/kundorder/${order.salesOrder.id}` : null;
  const configuration = order.configuration ? configurationLines(order.configuration.selection) : [];
  const ordered = [...operations].sort((a, b) => a.sequenceNo - b.sequenceNo);

  const buttons = [
    canReport && (
      <Link key="report" href={mobileReportHref(order.id)} className={styles.primary}>
        Rapportera
      </Link>
    ),
    canStamp && (
      <Link key="stamp" href={mobileStampHref(order.id)} className={styles.secondary}>
        Stämpla
      </Link>
    ),
  ].filter(Boolean);

  return (
    <MobileScreen
      title={order.orderNumber}
      subtitle={order.articleName}
      back={MOBILE_MO_ROOT}
      bottom={buttons.length > 0 ? <div className={styles.bottomRow}>{buttons}</div> : undefined}
    >
      <section className={styles.card}>
        <div className={styles.cardTitleRow}>
          <h2 className={styles.cardTitle}>
            {order.articleNumber} {order.articleName}
          </h2>
        </div>
        <div className={own.cardPills}>
          {pill && <StatusPill status={pill.status} label={pill.label} compact />}
          {order.late && <StatusPill status="delayed" label="Sen" compact />}
          {componentLate && <StatusPill status="delayed" label="Halvfabrikat sent" compact />}
          <MaterialMarks materialLate={materialLate} materialMissing={materialMissing} />
        </div>
        <div className={styles.facts}>
          <MobileFact label="Antal">
            {formatQuantity(quantity)} {unit}
          </MobileFact>
          <MobileFact label="Inlevererat">
            {formatQuantity(received)} av {formatQuantity(quantity)} {unit}
          </MobileFact>
          <MobileFact label="Färdigdatum">{order.dueDate ?? "–"}</MobileFact>
          <MobileFact label="Planerad">{planned ? <Days text={planned} /> : "Inte planerad"}</MobileFact>
          {ordered.length > 0 && <MobileFact label="Operationer">{operationsDoneText(ordered)}</MobileFact>}
          <MobileFact label="Artikel">
            {articleHref ? (
              <Link href={articleHref} className={own.link}>
                {order.articleNumber}
              </Link>
            ) : (
              order.articleNumber
            )}
          </MobileFact>
          {order.salesOrder && (
            <MobileFact label="Kundorder" wide>
              {salesHref ? (
                <Link href={salesHref} className={own.link}>
                  {order.salesOrder.orderNumber}
                </Link>
              ) : (
                order.salesOrder.orderNumber
              )}{" "}
              {order.salesOrder.customerName}
            </MobileFact>
          )}
          {configuration.length > 0 && (
            <MobileFact label="Konfiguration" wide>
              <ul className={own.configuration}>
                {configuration.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </MobileFact>
          )}
          {order.note && (
            <MobileFact label="Anteckning" wide>
              {order.note}
            </MobileFact>
          )}
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Operationer</h2>
        {ordered.length === 0 ? (
          <p className={styles.muted}>Ordern har inga operationer.</p>
        ) : (
          <MobileList label="Operationer">
            {ordered.map((op) => (
              <OperationRow
                key={op.id}
                op={op}
                quantity={quantity}
                unit={unit}
                lego={legoPurchases.find((l) => l.moOperationId === op.id) ?? null}
                href={canReport && isWorkableOperation(op) ? mobileReportHref(order.id, op.id) : undefined}
                purchaseLinks={canOpen("/mobil/inkopsorder")}
              />
            ))}
          </MobileList>
        )}
        {canReport && <p className={styles.muted}>Tryck på en operation för att rapportera på den.</p>}
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Material</h2>
        {materials.length === 0 ? (
          <p className={styles.muted}>Ordern har inget material.</p>
        ) : (
          <MobileList label="Material">
            {materials.map((row) => (
              <MaterialRow
                key={row.id}
                row={row}
                operation={operations.find((o) => o.id === row.moOperationId) ?? null}
                coverage={coverageOfMaterial(coverage?.materials, row)}
                href={canOpen("/mobil/artikel") ? `/mobil/artikel/${row.componentArticleId}` : undefined}
              />
            ))}
          </MobileList>
        )}
      </section>

      {revisions && <Drawings orderId={order.id} revisions={revisions} />}
    </MobileScreen>
  );
}

// A day or a span of days, each date kept whole on a narrow screen.
function Days({ text }: { text: string }) {
  const [start, end] = text.split(" – ");
  return (
    <>
      <span className={styles.nowrap}>{start}</span>
      {end && (
        <>
          {" – "}
          <span className={styles.nowrap}>{end}</span>
        </>
      )}
    </>
  );
}

// A line of text whose dates (YYYY-MM-DD) never break at their hyphens.
function WholeDates({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className={styles.nowrap}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

// A base-unit quantity in the material row's own unit, as the desktop card shows it.
function inRowUnit(baseQuantity: number, row: MOMaterialConsumption): string {
  return `${formatQuantity(toUnitQuantity(baseQuantity, row.unitFactor))} ${row.unitCode}`;
}

function OperationRow({
  op,
  quantity,
  unit,
  lego,
  href,
  purchaseLinks,
}: {
  op: MOOperation;
  quantity: number;
  unit: string;
  lego: LegoPurchaseOperation | null;
  href?: string;
  purchaseLinks: boolean;
}) {
  const state = operationState(op);
  const statePill = OPERATION_STATE_PILL[state];
  const subcontract = op.workCenterType === "subcontract";
  const days = plannedDaysText(op.plannedStartDate, op.plannedEndDate);
  const ok = Number(op.quantityCompleted ?? 0);
  const scrapped = Number(op.quantityScrapped ?? 0);
  const resource = subcontract ? `Lego · ${op.subcontractSupplierName ?? op.workCenterName}` : `${op.workCenterCode} ${op.workCenterName}`;
  return (
    <MobileRow
      href={href}
      title={`${op.sequenceNo} ${op.description ?? op.workCenterName}`}
      sub={
        days ? (
          <>
            {resource} · Planerad <Days text={days} />
          </>
        ) : (
          resource
        )
      }
      note={
        <span className={own.lines}>
          {state !== "waiting" && (
            <span>
              OK {formatQuantity(ok)} av {formatQuantity(quantity)} {unit}
              {scrapped > 0 && ` · Kasserat ${formatQuantity(scrapped)}`}
            </span>
          )}
          {/* Lego: the purchase orders behind it (the row has no link of its own). */}
          {lego?.purchaseOrders.map((po) => (
            <span key={po.purchaseOrderId}>
              {purchaseLinks && !href ? (
                <Link href={`/mobil/inkopsorder/${po.purchaseOrderId}`} className={own.link}>
                  {po.orderNumber}
                </Link>
              ) : (
                po.orderNumber
              )}
              {` · mottaget ${formatQuantity(po.quantityReceived)} av ${formatQuantity(po.quantityOrdered)}`}
              {po.expectedDeliveryDate && (
                <>
                  {" · "}
                  <span className={styles.nowrap}>{po.expectedDeliveryDate}</span>
                </>
              )}
            </span>
          ))}
          {op.comment && <span>{op.comment}</span>}
        </span>
      }
      end={<StatusPill status={statePill.status} label={statePill.label} compact />}
    />
  );
}

function MaterialRow({
  row,
  operation,
  coverage,
  href,
}: {
  row: MOMaterialConsumption;
  operation: MOOperation | null;
  coverage: CoverageMaterial | null;
  href?: string;
}) {
  const planned = Number(row.quantityPlanned);
  const consumed = Number(row.quantityConsumed);
  const lines = materialCoverageLines(coverage, (q) => inRowUnit(q, row));
  const missing = (coverage?.uncovered ?? 0) > 0;
  const drawnAt = operation ? `Op ${operation.sequenceNo} ${operation.description ?? operation.workCenterName}` : "Vid slutrapportering";
  return (
    <MobileRow
      href={href}
      title={`${row.componentArticleNumber} ${row.componentName}`}
      sub={`Planerat ${inRowUnit(planned, row)} · Förbrukat ${inRowUnit(consumed, row)}`}
      note={
        <span className={own.lines}>
          <span>{drawnAt}</span>
          {lines.map((line, i) => (
            <span key={i} className={line.late ? own.late : undefined}>
              <WholeDates text={line.text} />
            </span>
          ))}
        </span>
      }
      end={
        missing ? (
          <StatusPill status="delayed" label="Saknas" compact />
        ) : planned > 0 && consumed >= planned ? (
          <StatusPill status="done" label="Förbrukat" compact />
        ) : undefined
      }
    />
  );
}

// Ritningar: the files the order is built from (its snapshot), each opening
// in the phone's viewer. A newer revision since release is said, not taken —
// Uppdatera is on the computer.
function Drawings({ orderId, revisions }: { orderId: string; revisions: OrderRevisions }) {
  const files: { file: RevisionFile; label: string }[] = [
    ...revisions.drawings
      .filter((d) => !d.added && d.file)
      .map((d) => ({ file: d.file!, label: `${d.drawingNumber}${d.revision ? ` rev ${d.revision}` : ""} · ${d.file!.filename}` })),
    ...revisions.looseFiles.map((f) => ({ file: f, label: f.filename })),
  ];
  if (files.length === 0 && !revisions.changed) return null;
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>Ritningar</h2>
      {revisions.changed && (
        <MobileNotice tone="warn">Det finns en ny revision sedan ordern frisläpptes. Ordern följer de revisioner som visas här.</MobileNotice>
      )}
      {revisions.articleRevision && <p className={styles.muted}>Artikelrevision {revisions.articleRevision}</p>}
      <div className={own.files}>
        {files.map(({ file, label }) => (
          <a
            key={file.id}
            className={own.fileLink}
            href={`${API_URL}/api/v1/manufacturing-orders/${orderId}/files/${file.id}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <FileText size={18} strokeWidth={2} aria-hidden="true" />
            {label}
          </a>
        ))}
      </div>
    </section>
  );
}
