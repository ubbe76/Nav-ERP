"use client";

import { useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Button } from "../ui/Button";
import { GatedLink } from "../ui/GatedLink";
import { FormError } from "../ui/Form";
import { ListFilterSelect, ListToolbar, useListNavigation } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { useCan } from "../PermissionsProvider";
import { API_URL, apiErrorFromBody } from "../../lib/api";
import { formatStockholmDate } from "../../lib/date";
import {
  ORDER_CONFIRMATION_SOURCE_LABELS,
  ORDER_CONFIRMATION_STATUS,
  ORDER_CONFIRMATION_TABS,
  type OrderConfirmationListRow,
  type OrderConfirmationListStatus,
  type OrderConfirmationUploadResult,
} from "../../lib/orderConfirmation";
import type { Paged } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import styles from "./InvoiceInboxPageClient.module.css";
import { apiErrorMessage } from "../../lib/errorMessages";

const MAX_FILES_PER_UPLOAD = 20;
const ACCEPT = "application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png";

// Multipart upload — apiFetch sets a JSON content type, so this goes through
// fetch directly. 201 when something was created, 200 when everything was a
// duplicate or rejected.
async function uploadConfirmations(files: File[]): Promise<OrderConfirmationUploadResult> {
  const body = new FormData();
  for (const file of files) body.append("file", file);
  const res = await fetch(`${API_URL}/api/v1/order-confirmations`, { method: "POST", credentials: "include", body });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw apiErrorFromBody(res.status, payload, "Uppladdningen misslyckades");
  return payload as OrderConfirmationUploadResult;
}

export function OrderConfirmationInboxPageClient({
  confirmations,
  source,
  pageSize,
}: {
  confirmations: Paged<OrderConfirmationListRow>;
  source: string;
  pageSize: number;
}) {
  const list = useListRows(confirmations, source);
  const sort = useListSort();
  const router = useRouter();
  const can = useCan();
  const canWrite = can(["inkop"]);
  const { params, setFilter } = useListNavigation();
  const tab = (params.get("status") ?? "pending") as OrderConfirmationListStatus;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [result, setResult] = useState<OrderConfirmationUploadResult | null>(null);

  async function upload(files: File[]) {
    if (files.length === 0) return;
    setUploadError(null);
    setResult(null);
    if (files.length > MAX_FILES_PER_UPLOAD) {
      setUploadError(`Högst ${MAX_FILES_PER_UPLOAD} filer per uppladdning`);
      return;
    }
    setUploading(true);
    try {
      setResult(await uploadConfirmations(files));
      router.refresh();
    } catch (err) {
      setUploadError(apiErrorMessage(err, "Uppladdningen misslyckades"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setOver(false);
    if (!canWrite || uploading) return;
    void upload(Array.from(e.dataTransfer.files));
  }

  const waiting = tab === "pending";

  const view = useListColumns([
    { key: "confirmationNumber", label: "Nr", width: "90px", sortKey: "confirmationNumber" },
    { key: "received", label: "Inkommen", width: "110px", sortKey: "received" },
    { key: "source", label: "Källa", width: "minmax(0, 1fr)", sortKey: "source" },
    { key: "filename", label: "Fil", width: "minmax(0, 1.2fr)", sortKey: "filename" },
    { key: "supplierName", label: "Leverantör", width: "minmax(0, 1.2fr)", sortKey: "supplierName" },
    { key: "orderNumber", label: "Inköpsorder", width: "120px", sortKey: "orderNumber" },
    { key: "supplierOrderNumber", label: "Lev. ordernr", width: "130px" },
    { key: "deliveryDate", label: "Leveransdatum", width: "120px" },
    { key: "status", label: "Status", width: "minmax(110px, 1fr)" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Ordererkännanden</div>
          <div className={shellStyles.meta}>
            {confirmations.total.toLocaleString("sv-SE")} {confirmations.total === 1 ? "ordererkännande" : "ordererkännanden"}
            {waiting ? " att granska" : ""}
          </div>
        </div>
        <div className={shellStyles.topbarActions}>
          <HelpLink chapter="inkop" anchor="ordererkannanden" label="Hjälp om ordererkännanden" />
        </div>
      </div>

      {canWrite && (
        <div
          className={styles.dropZone}
          data-over={over}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <div className={styles.dropText}>
            <strong>Dra och släpp leverantörernas ordererkännanden här</strong>, eller välj filer. PDF, JPEG eller PNG, max
            20 MB per fil och högst {MAX_FILES_PER_UPLOAD} åt gången.
          </div>
          <div className={styles.dropActions}>
            <Button type="button" variant="primary" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
              {uploading ? "Laddar upp…" : "Ladda upp filer"}
            </Button>
          </div>
          <input
            ref={fileInputRef}
            className={styles.hiddenInput}
            type="file"
            multiple
            accept={ACCEPT}
            aria-label="Välj ordererkännanden att ladda upp"
            onChange={(e) => void upload(Array.from(e.target.files ?? []))}
          />
        </div>
      )}

      <FormError>{uploadError}</FormError>
      {result && (
        <div className={styles.results} role="status">
          {result.created.length > 0 && (
            <div className={styles.resultLine}>
              {result.created.length === 1 ? "1 fil lästes in" : `${result.created.length} filer lästes in`}:{" "}
              {result.created.map((c, i) => (
                <span key={c.id}>
                  {i > 0 ? ", " : ""}
                  <Link href={`/inkop/ordererkannanden/${c.id}`}>{c.confirmationNumber}</Link>
                </span>
              ))}
              . Öppna en post för att granska förslaget.
            </div>
          )}
          {result.duplicates.map((dup) => (
            <div key={dup.filename} className={styles.resultLine}>
              {dup.filename} finns redan som{" "}
              <Link href={`/inkop/ordererkannanden/${dup.existing.id}`}>{dup.existing.confirmationNumber}</Link> (
              {ORDER_CONFIRMATION_STATUS[dup.existing.status].label}).
            </div>
          ))}
          {result.rejected.map((rej) => (
            <div key={rej.filename} className={styles.resultLine}>
              {rej.filename} lästes inte in: {rej.reason}
            </div>
          ))}
        </div>
      )}

      <div className={styles.tabStrip} role="tablist" aria-label="Visa ordererkännanden">
        {ORDER_CONFIRMATION_TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={t.value === tab}
            className={styles.tab}
            data-active={t.value === tab}
            onClick={() => void setFilter("status", t.value === "pending" ? null : t.value)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <ListToolbar placeholder="Sök fil, OE-nummer, leverantör, inköpsorder eller leverantörens ordernummer…">
        <ListFilterSelect
          param="source"
          allLabel="Alla källor"
          ariaLabel="Filtrera på källa"
          options={Object.entries(ORDER_CONFIRMATION_SOURCE_LABELS).map(([value, label]) => ({ value, label }))}
        />
        {view.chooser}
      </ListToolbar>

      <Table<OrderConfirmationListRow>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText={
          waiting
            ? "Inga ordererkännanden att granska — ladda upp ett ovan"
            : "Inga ordererkännanden matchar sökningen"
        }
        renderCell={(c, key) => {
          switch (key) {
            case "confirmationNumber":
              return (
                <Link href={`/inkop/ordererkannanden/${c.id}`} className={styles.rowLink}>
                  {c.confirmationNumber}
                </Link>
              );
            case "received":
              return formatStockholmDate(c.emailReceivedAt ?? c.createdAt);
            case "source":
              return (
                <span className={styles.ellipsis} title={c.emailFrom ?? undefined}>
                  {ORDER_CONFIRMATION_SOURCE_LABELS[c.source]}
                  {c.source === "email" && c.emailFrom ? ` · ${c.emailFrom}` : ""}
                </span>
              );
            case "filename":
              return (
                <Link href={`/inkop/ordererkannanden/${c.id}`} className={`${styles.rowLink} ${styles.ellipsis}`} title={c.filename}>
                  {c.filename}
                </Link>
              );
            case "supplierName":
              return c.supplierName ?? <span className={styles.muted}>–</span>;
            case "orderNumber":
              return c.purchaseOrderId && c.orderNumber ? (
                <GatedLink href={`/inkop/ordrar/${c.purchaseOrderId}`}>{c.orderNumber}</GatedLink>
              ) : (
                <span className={styles.muted}>–</span>
              );
            case "supplierOrderNumber":
              return c.supplierOrderNumber ?? <span className={styles.muted}>–</span>;
            case "deliveryDate":
              return c.deliveryDate ?? <span className={styles.muted}>–</span>;
            case "status": {
              const pill = ORDER_CONFIRMATION_STATUS[c.status];
              return (
                <span className={styles.statusCell}>
                  <StatusPill status={pill.status} label={pill.label} compact />
                </span>
              );
            }
            default:
              return null;
          }
        }}
      />

      <ListMore list={list} pageSize={pageSize} />
    </>
  );
}
