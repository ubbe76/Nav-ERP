"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Table, shareTrack } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { ListExportLink, ListFilterSelect, ListToggleFilter, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { useListColumns } from "../ui/ListColumns";
import { HelpLink } from "../ui/HelpLink";
import { TopbarLink } from "../ui/TopbarLink";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Field";
import { SelectAllCheckbox } from "../ui/SelectAllCheckbox";
import { FormError, FormNotice } from "../ui/Form";
import { Modal } from "../ui/Modal";
import { useCan } from "../PermissionsProvider";
import { SwitchWorkCenterDialog } from "./SwitchWorkCenterDialog";
import shellStyles from "../../components/AppShell.module.css";
import styles from "./WorkCenterOperationsPageClient.module.css";
import { ApiError, apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatUnitPrice } from "../../lib/format";
import { withRowWindow } from "../../lib/listTable";
import { formatRunTime } from "../../lib/runTime";
import type { Paged, WorkCenter, WorkCenterOperation, WorkCenterSwitchProblem, WorkCenterSwitchResult } from "../../lib/types";

// Tillverkning → Resurser → Operationer i beredningen (the user 2026-12-09:
// "lista upp alla operationer som är kopplade till en resurs i
// beredningen"): every routing operation the resource is the ordinarie or
// an alternativ resurs of, with the times it runs it with. The article
// opens on its Beredning tab, where the operation is changed. Byt resurs
// (the user 2026-12-09, "Det vore en trevlig funktion"): the checked rows
// move to another resource in one go (SwitchWorkCenterDialog) — for whoever
// may change the beredning (Artiklar or Tillverkning, the route's rule).

const muted = { color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 } as const;

function minutes(value: string): string {
  return `${Number(value).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} min`;
}

function kronor(value: string | null): string {
  return value !== null ? `${Number(value).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr` : "—";
}

// The switch takes at most this many operations at a time (the API's
// MAX_WORK_CENTER_SWITCH_OPERATIONS) — also the largest list window.
const MAX_SWITCH = 1000;
const NO_SELECTION: ReadonlySet<string> = new Set();

interface SwitchOutcome {
  message: string;
  skipped: WorkCenterSwitchProblem[];
  // The open orders' part: a line, the TO operations not switched (with the
  // error dictionary's text) and the replanning's warnings.
  orders: { message: string; skipped: string[]; warnings: string[] } | null;
}

export function WorkCenterOperationsPageClient({
  workCenter,
  workCenters,
  operations,
  source,
  pageSize,
}: {
  workCenter: WorkCenter;
  // Every resource, for the dialog's Ny resurs.
  workCenters: WorkCenter[];
  operations: Paged<WorkCenterOperation>;
  source: string;
  pageSize: number;
}) {
  const router = useRouter();
  const list = useListRows(operations, source);
  const sort = useListSort();
  const lego = workCenter.type === "subcontract";
  const can = useCan();
  const canSwitch = can(["artiklar", "tillverkning"]);
  const canEditOrders = can(["tillverkning"]);
  // The checked operations belong to the list they were checked in: a new
  // search, filter or sort starts with none, so Byt resurs never moves rows
  // the list no longer shows.
  const [selection, setSelection] = useState<{ source: string; ids: ReadonlySet<string> }>({ source, ids: NO_SELECTION });
  const selected = selection.source === source ? selection.ids : NO_SELECTION;
  const setSelected = (next: ReadonlySet<string> | ((prev: ReadonlySet<string>) => ReadonlySet<string>)) =>
    setSelection((current) => ({ source, ids: typeof next === "function" ? next(current.source === source ? current.ids : NO_SELECTION) : next }));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [outcome, setOutcome] = useState<SwitchOutcome | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [selectingAll, setSelectingAll] = useState(false);
  // Välj alla's rows beyond those the list has fetched — for the dialog's
  // count of their Öppna TO. Belongs to the source like the selection.
  const [fetchedAll, setFetchedAll] = useState<{ source: string; rows: WorkCenterOperation[] }>({ source, rows: [] });

  const selectedOnPage = list.rows.filter((row) => selected.has(row.id)).length;
  const allSelectedOnPage = list.rows.length > 0 && selectedOnPage === list.rows.length;
  const moreThanShown = list.rows.length < list.total && selected.size < Math.min(list.total, MAX_SWITCH);

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(list.rows.map((row) => row.id)) : new Set());
  }

  function toggleRow(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  // Every operation the list matches (search and filters), not only the
  // rows fetched so far — at most MAX_SWITCH.
  async function selectEverything() {
    setSelectError(null);
    setSelectingAll(true);
    try {
      const all = await apiFetch<Paged<WorkCenterOperation>>(withRowWindow(source, 0, MAX_SWITCH));
      setFetchedAll({ source, rows: all.rows });
      setSelected(new Set(all.rows.map((row) => row.id)));
    } catch (err) {
      setSelectError(apiErrorMessage(err, "Operationerna kunde inte hämtas"));
    } finally {
      setSelectingAll(false);
    }
  }

  // Σ Öppna TO over the checked operations (the rows this list has read).
  const knownRows = new Map<string, WorkCenterOperation>();
  for (const row of fetchedAll.source === source ? fetchedAll.rows : []) knownRows.set(row.id, row);
  for (const row of list.rows) knownRows.set(row.id, row);
  const selectedOpenOrderOperations = [...selected].reduce((sum, id) => sum + (knownRows.get(id)?.openOrderOperations ?? 0), 0);

  function switched(result: WorkCenterSwitchResult, to: WorkCenter) {
    setDialogOpen(false);
    const n = result.switched.length;
    const orders = result.orders;
    setOutcome({
      message: `${n === 1 ? "1 operation flyttad" : `${n} operationer flyttade`} till ${to.code} ${to.name}.`,
      skipped: result.skipped,
      orders: orders && {
        message:
          orders.switched.length === 0
            ? "Ingen operation på öppna tillverkningsordrar flyttades."
            : `På öppna tillverkningsordrar: ${orders.switched.length === 1 ? "1 operation flyttad" : `${orders.switched.length} operationer flyttade`}, och ordrarna har planerats om.`,
        skipped: orders.skipped.map(
          (p) => `${p.orderNumber} op ${p.sequenceNo} — ${apiErrorMessage(new ApiError(p.error, 409, p.code), p.error)}`
        ),
        // The replanning's warnings per order — named by the order when the
        // text does not already, and once even when several of its
        // operations moved.
        warnings: [...new Set(orders.switched.flatMap((o) => o.warnings.map((w) => (w.includes(o.orderNumber) ? w : `${o.orderNumber}: ${w}`))))],
      },
    });
    // The skipped ones stay checked — they are still this resource's.
    setSelected(new Set(result.skipped.map((p) => p.operationId)));
    router.refresh();
  }

  const selectedSummary = `${selected.size} ${selected.size === 1 ? "operation vald" : "operationer valda"}`;
  const bulkButtons = (
    <span className={styles.bulkActions}>
      {moreThanShown && (
        <Button type="button" size="small" variant="ghost" disabled={selectingAll} onClick={() => void selectEverything()}>
          {selectingAll ? "Hämtar…" : `Välj alla ${Math.min(list.total, MAX_SWITCH).toLocaleString("sv-SE")}`}
        </Button>
      )}
      <Button type="button" size="small" variant="secondary" onClick={() => setDialogOpen(true)}>
        Byt resurs…
      </Button>
      <Button type="button" size="small" variant="ghost" onClick={() => setSelected(new Set())}>
        Avmarkera
      </Button>
    </span>
  );
  const selectAll = (
    <SelectAllCheckbox
      checked={allSelectedOnPage}
      indeterminate={selectedOnPage > 0 && !allSelectedOnPage}
      disabled={list.rows.length === 0}
      onChange={toggleAll}
      ariaLabel="Välj alla operationer i listan"
    />
  );

  const selectColumn = canSwitch ? [{ key: "select", label: "", width: "36px", header: selectAll }] : [];
  const view = useListColumns(
    lego
      ? [
          ...selectColumn,
          { key: "articleNumber", label: "Artikel", width: shareTrack(160, 2), sortKey: "articleNumber" },
          { key: "sequenceNo", label: "Op", width: "56px", align: "right" as const, sortKey: "sequenceNo" },
          { key: "description", label: "Beskrivning", width: shareTrack(120, 2), sortKey: "description" },
          { key: "supplier", label: "Leverantör", width: shareTrack(120, 2) },
          { key: "setupPrice", label: "Ställpris", width: "120px", align: "right" as const },
          { key: "unitPrice", label: "Styckpris", width: "100px", align: "right" as const },
          { key: "openOrderOperations", label: "Öppna TO", width: "84px", align: "right" as const, sortKey: "openOrderOperations" },
        ]
      : [
          ...selectColumn,
          { key: "articleNumber", label: "Artikel", width: shareTrack(160, 2), sortKey: "articleNumber" },
          { key: "sequenceNo", label: "Op", width: "56px", align: "right" as const, sortKey: "sequenceNo" },
          { key: "description", label: "Beskrivning", width: shareTrack(120, 2), sortKey: "description" },
          { key: "role", label: "Roll", width: shareTrack(120), sortKey: "role" },
          { key: "setupTime", label: "Ställtid", width: "96px", align: "right" as const, sortKey: "setupTime" },
          { key: "runTimePerUnit", label: "Tid/enhet", width: "120px", align: "right" as const, sortKey: "runTimePerUnit" },
          { key: "openOrderOperations", label: "Öppna TO", width: "84px", align: "right" as const, sortKey: "openOrderOperations" },
        ]
  );

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>
            {workCenter.code} {workCenter.name}
          </div>
          <div className={shellStyles.meta}>
            {operations.total.toLocaleString("sv-SE")} {operations.total === 1 ? "operation" : "operationer"} i beredningen
          </div>
        </div>
        <div className={shellStyles.topbarActions}>
          {lego ? (
            <TopbarLink href="/tillverkning/legoresurser">Legoresurser</TopbarLink>
          ) : (
            <TopbarLink href="/tillverkning/resurser">Resurser</TopbarLink>
          )}
          <HelpLink chapter="tillverkning" anchor="operationer-i-beredningen" label="Hjälp om resursens operationer" />
        </div>
      </div>

      <ListToolbar placeholder="Sök artikel eller operation…">
        {/* A legoresurs is never an alternative (#15) — nothing to choose. */}
        {!lego && (
          <ListFilterSelect
            param="role"
            allLabel="Ordinarie och alternativ"
            ariaLabel="Filtrera på roll"
            options={[
              { value: "ordinary", label: "Ordinarie" },
              { value: "alternative", label: "Alternativ" },
            ]}
          />
        )}
        <ListToggleFilter param="activeOnly" label="Bara aktiva artiklar" />
        <ListExportLink endpoint={`/api/v1/work-centers/${workCenter.id}/routing-operations/csv`} />
        {view.chooser}
      </ListToolbar>

      {outcome && (
        <FormNotice className={styles.listMessage}>
          {outcome.message}
          {outcome.skipped.length > 0 && (
            <>
              {" "}
              {outcome.skipped.length === 1 ? "En operation byttes inte:" : `${outcome.skipped.length} operationer byttes inte:`}
              <ul className={styles.problems}>
                {outcome.skipped.map((p) => (
                  <li key={p.operationId}>
                    <strong>{p.articleNumber !== null ? `${p.articleNumber} op ${p.sequenceNo}` : "Okänd operation"}</strong> — {p.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
          {outcome.orders && (
            <div className={styles.ordersOutcome}>
              {outcome.orders.message}
              {outcome.orders.skipped.length > 0 && (
                <>
                  {" "}
                  {outcome.orders.skipped.length === 1 ? "En byttes inte:" : `${outcome.orders.skipped.length} byttes inte:`}
                  <ul className={styles.problems}>
                    {outcome.orders.skipped.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
              {outcome.orders.warnings.length > 0 && (
                <>
                  {" "}
                  Varningar vid omplaneringen:
                  <ul className={styles.problems}>
                    {outcome.orders.warnings.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </FormNotice>
      )}
      {selectError && <FormError margin="below">{selectError}</FormError>}

      {/* Phone: the table's header row (and its checkbox) is hidden in the
          stacked cards — this sticky bar carries Välj alla and Byt resurs. */}
      {canSwitch && (
        <div className={styles.selectBar} role="region" aria-label="Markera operationer">
          <label className={styles.selectAllLabel}>
            {selectAll}
            Välj alla i listan ({list.rows.length})
          </label>
          {selected.size > 0 && (
            <>
              <span>{selectedSummary}</span>
              {bulkButtons}
            </>
          )}
        </div>
      )}

      <Table<WorkCenterOperation>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={list.rows}
        sort={sort}
        emptyText={/[?&](search|role|activeOnly)=/.test(source) ? "Inga operationer matchar sökningen" : "Resursen används inte i någon beredning"}
        renderCell={(row, key) => {
          switch (key) {
            case "select":
              return (
                <Checkbox
                  checked={selected.has(row.id)}
                  onChange={(e) => toggleRow(row.id, e.target.checked)}
                  aria-label={`Välj ${row.articleNumber} op ${row.sequenceNo}`}
                />
              );
            case "articleNumber":
              return (
                <span>
                  <Link href={`/artiklar/${row.articleId}?flik=beredning`}>{row.articleNumber}</Link>
                  {!row.articleActive && (
                    <>
                      {" "}
                      <StatusPill status="draft" label="Inaktiv" compact />
                    </>
                  )}
                  <div style={muted}>{row.articleName}</div>
                </span>
              );
            case "sequenceNo":
              return row.sequenceNo;
            case "description":
              return (
                <span>
                  {row.description ?? "–"}
                  {row.costingOnly && <div style={muted}>Kalkyl — bara i förkalkylen</div>}
                </span>
              );
            case "role":
              return row.role === "ordinary" ? (
                "Ordinarie"
              ) : (
                <span>
                  Alternativ {row.rank}
                  <div style={muted}>
                    Ordinarie: {row.ordinaryWorkCenterCode} {row.ordinaryWorkCenterName}
                  </div>
                </span>
              );
            case "setupTime":
              return (
                <span>
                  {minutes(row.setupTime)}
                  {row.role === "alternative" && row.setupFromOrdinary && <div style={muted}>som ordinarie</div>}
                </span>
              );
            case "runTimePerUnit":
              return (
                <span>
                  {formatRunTime(row.runTimePerUnit, row.timeUnit)}
                  {row.cycleTimePerUnit !== null && <div style={muted}>Cykeltid {formatRunTime(row.cycleTimePerUnit, row.timeUnit)}</div>}
                  {row.role === "alternative" && row.runFromOrdinary && <div style={muted}>som ordinarie</div>}
                </span>
              );
            case "supplier":
              return row.subcontractSupplierName ?? "–";
            case "setupPrice":
              return (
                <span>
                  {kronor(row.setupPrice)}
                  {row.transportPrice !== null && <div style={muted}>Transport {kronor(row.transportPrice)}</div>}
                </span>
              );
            case "openOrderOperations":
              return row.openOrderOperations > 0 ? row.openOrderOperations : <span style={{ color: "var(--color-text-muted)" }}>–</span>;
            case "unitPrice":
              return row.unitPrice !== null ? `${formatUnitPrice(row.unitPrice)} kr` : "—";
            default:
              return null;
          }
        }}
      />

      {canSwitch && selected.size > 0 && (
        <div className={styles.bulkBar} role="region" aria-label="Åtgärder för valda operationer">
          <span>{selectedSummary}</span>
          {bulkButtons}
        </div>
      )}

      <ListMore list={list} pageSize={pageSize} />

      {canSwitch && (
        <Modal open={dialogOpen} onClose={() => setDialogOpen(false)} title="Byt resurs">
          {dialogOpen && (
            <SwitchWorkCenterDialog
              from={workCenter}
              workCenters={workCenters}
              operationIds={[...selected]}
              openOrderOperations={selectedOpenOrderOperations}
              canEditOrders={canEditOrders}
              onCancel={() => setDialogOpen(false)}
              onDone={switched}
            />
          )}
        </Modal>
      )}
    </>
  );
}
