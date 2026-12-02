"use client";

import { RowDeviationLink } from "../quality/RowDeviationLink";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { Button } from "../ui/Button";
import buttonStyles from "../ui/Button.module.css";
import { StatusPill } from "../ui/StatusPill";
import { DateInput } from "../ui/DateInput";
import { minutesPerUnitToSecondsPerUnit, minutesPerUnitToUnitsPerHour, toUnitQuantity } from "../../lib/units";
import { useUnsavedGuard } from "../../lib/unsavedGuard";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { takeReleaseWarnings } from "../../lib/releaseWarnings";
import { confirmDelete } from "../../lib/confirm";
import { MoMaterialModal } from "./MoMaterialModal";
import { OperationModal, type OperationPayload } from "../articles/OperationModal";
import { ReportsSection } from "./ReportsSection";
import { ReportPanel } from "./ReportPanel";
import { OrderRevisionsSection } from "./OrderRevisionsSection";
import { PalletCardDialog, type PalletCardTarget } from "../documents/PalletCardDialog";
import { RowMenu } from "../ui/RowMenu";
import { GatedLink } from "../ui/GatedLink";
import { LegoInquiryModal } from "../articles/LegoInquiryModal";
import { LegoPurchaseOrderModal } from "./LegoPurchaseOrderModal";
import { moOperationLabel } from "../../lib/moReportRows";
import { useCan, useCanOpen } from "../PermissionsProvider";
import { ACTION_LABELS, actionsForStatus, confirmOrderAction, runOrderAction, type OrderAction } from "../../lib/manufacturingOrderActions";
import { moOperationPatch } from "../../lib/moOperationPatch";
import {
  INQUIRY_STATUS_PILL,
  MANUFACTURING_ORDER_STATUS_PILL,
  PURCHASE_ORDER_STATUS_PILL,
  type CostCalculation,
  type CostCalculationDraft,
  type CostVarianceAnalysis,
  type EmployeeDirectoryEntry,
  type LegoPurchaseOperation,
  type ManufacturingOrder,
  type ManufacturingOrderCoverage,
  type MOMaterialConsumption,
  type MOOperationDeleteResult,
  type MOOperationSaveResult,
  type WorkCenter,
  type MOOperation,
  type MOReport,
  type ScrapEntry,
  type StockLocation,
  type TimeReport,
  TIME_KIND_LABELS,
} from "../../lib/types";
import { Card } from "../ui/Card";
import { ConfigurationLineList } from "../configurator/ConfigurationLines";
import { configurationLines } from "../../lib/configurationLines";
import { formatMoney, formatQuantity, formatRunMinutes, formatUnitPrice } from "../../lib/format";
import { FormError, FormHint, FormNotice, FormStack } from "../ui/Form";
import { CostCalculationList } from "../costing/CostCalculationList";
import { CostChain } from "../ui/CostChain";
import { VarianceSummary } from "../costing/VarianceSummary";
import { chainLines } from "../../lib/costChain";
import { perUnitDivisor } from "../../lib/calculationDivisor";
import { SectionHeading } from "../ui/SectionHeading";
import { AuditTrailSection } from "../system/AuditTrailSection";
import { Lock } from "lucide-react";
import { suggestionText } from "../../lib/resourceSuggestion";
import { SwitchResourceButton } from "../planning/SwitchResourceButton";
import { plannedDateLabel } from "../../lib/planning";
import { CoveredByCell, GoesToSection, StructureLink, coverageOfRow } from "./CoverageSections";
import { MoveComponentsDialog } from "./MoveComponentsDialog";
import { ManufacturingSupplyDialog, ManufacturingSupplyHint } from "./ManufacturingSupplyDialog";
import { ReplanStructureDialog } from "../planning/ReplanStructureDialog";
import { PrintButton } from "../documents/PrintButton";
import { DocumentActionBar } from "../documents/DocumentActionBar";
import { MaterialMarks } from "./MaterialMarks";
import { formatStockholmDateTime } from "../../lib/date";

interface ManufacturingOrderDetailProps {
  order: ManufacturingOrder;
  materials: MOMaterialConsumption[];
  operations: MOOperation[];
  locations: StockLocation[];
  timeReports: TimeReport[];
  employees: EmployeeDirectoryEntry[];
  costCalculations: CostCalculation[];
  scrap: ScrapEntry[];
  reports: MOReport[];
  // Legoinköp: per lego operation what is bought and the IO rows / open
  // förfrågningar behind it (GET …/lego-purchases).
  legoPurchases: LegoPurchaseOperation[];
  // Ångra rapportering — admin/arbetsledare with Tillverkning.
  canUndoReports: boolean;
  // Dela tid i ställ och produktion (System → Inställningar).
  timeKindSplit?: boolean;
  // Rest som förslag i antalsfältet → Rapportering: Antal klart starts with
  // the remaining amount (default) or empty.
  suggestRest?: boolean;
}

export function ManufacturingOrderDetail({
  order,
  materials,
  operations,
  locations,
  timeReports,
  employees,
  costCalculations,
  scrap,
  reports,
  legoPurchases,
  canUndoReports,
  timeKindSplit = false,
  suggestRest = true,
}: ManufacturingOrderDetailProps) {
  const router = useRouter();
  const can = useCan();
  const canOpen = useCanOpen();
  const isAdmin = can(["admin"]);
  // Skapa avvikelse per kassationsrad.
  const canReportDeviation = can(["kvalitet"]);
  // Workshop profile: the card is read-only (no actions, calculations or due date).
  const readOnly = !can(["tillverkning"]);
  const pill = MANUFACTURING_ORDER_STATUS_PILL[order.status];
  const [releaseWarnings, setReleaseWarnings] = useState<string[] | null>(null);
  // A TO is released when it is created — the form hands its shortage
  // warnings over (read once, so a reload does not show them again).
  useEffect(() => {
    const handedOver = takeReleaseWarnings(order.id);
    if (handedOver) setReleaseWarnings(handedOver);
  }, [order.id]);
  // Produktionsplanering: Sen (planned finish after the due date), from the
  // order's plan summary.
  const late = order.late === true;

  // Pegging (#9): what covers each material row, where this TO's output goes,
  // and the Flytta halvfabrikaten rows. Fetched on the client (derived at
  // read); never fails the card. Refetched when the card refreshes.
  const [coverage, setCoverage] = useState<ManufacturingOrderCoverage | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  const [replanOpen, setReplanOpen] = useState(false);
  // A request sequence: the effect and the dialogs' onMoved/onCreated can
  // overlap, and only the LAST request may write — an older answer landing
  // after the post-commit one would show stale Saknas/moves.
  const coverageSeq = useRef(0);
  const loadCoverage = useCallback(async () => {
    const seq = ++coverageSeq.current;
    try {
      const res = await apiFetch<ManufacturingOrderCoverage>(`/api/v1/manufacturing-orders/${order.id}/coverage`);
      if (seq === coverageSeq.current) setCoverage(res);
    } catch (err) {
      if (seq === coverageSeq.current) throw err;
    }
  }, [order.id]);
  useEffect(() => {
    loadCoverage().catch(() => setCoverage(null));
    // The server props change with router.refresh(), so the card's own data
    // (materials, due date, status) are the refetch triggers.
  }, [loadCoverage, materials, order.dueDate, order.status, order.updatedAt]);
  const componentLate = coverage?.componentLate ?? order.componentLate === true;
  // Material sent / Material saknas (KO → TO → inköp etapp 4), the same batch.
  const materialLate = coverage?.materialLate ?? order.materialLate === true;
  const materialMissing = coverage?.materialMissing ?? order.materialMissing === true;
  // Opens the specification for the calculation that was just made.
  const [openCalculationId, setOpenCalculationId] = useState<string | null>(null);
  // The toolbar's status actions (Frisläpp, Stäng order, Makulera order) —
  // labels and endpoints shared with the TO list.
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState<OrderAction | null>(null);
  const statusActions = readOnly ? [] : actionsForStatus(order.status);
  async function runStatusAction(action: OrderAction) {
    if (!(await confirmOrderAction(action, [order.orderNumber]))) return;
    setActionError(null);
    setActionPending(action);
    try {
      const warnings = await runOrderAction(order.id, action);
      if (action === "release") setReleaseWarnings(warnings);
      router.refresh();
    } catch (err) {
      setActionError(apiErrorMessage(err, "Åtgärden misslyckades"));
    } finally {
      // One state for all the buttons: a pending flag left over from Frisläpp
      // would keep Makulera order disabled on the released order.
      setActionPending(null);
    }
  }
  const postCalc = usePostCalculate(order.id, (calculationId) => {
    setOpenCalculationId(calculationId);
    router.refresh();
  });

  // Ändra material och operationer: only while the order is released or in
  // progress, and never in the workshop profile's read-only mode.
  const canPegging = !readOnly && (order.status === "planned" || order.status === "released" || order.status === "in_progress");
  const canEditLines = !readOnly && (order.status === "released" || order.status === "in_progress");
  const [materialDialog, setMaterialDialog] = useState<{ editing: MOMaterialConsumption | null } | null>(null);
  // An unsaved Planerat färdigdatum: Flytta halvfabrikaten, Skapa det som
  // saknas and the lego Skapa inköpsorder all count from the SAVED date on
  // the server, so they wait until it is saved.
  const [dueDateDirty, setDueDateDirty] = useState(false);
  // Material rows a report line points at, undone ones included: the server
  // refuses their Ta bort and component swap (mo-material-consumed).
  const reportedMaterialIds = new Set(reports.flatMap((r) => r.materials.map((m) => m.materialConsumptionId)));
  const [operationDialog, setOperationDialog] = useState<{ editing: MOOperation | null } | null>(null);
  const [workCenters, setWorkCenters] = useState<WorkCenter[]>([]);
  const [palletCard, setPalletCard] = useState<PalletCardTarget | null>(null);
  // Legoinköp from the operation's ⋯ menu: Skapa inköpsorder (the
  // behovsberäkning's Skapa ordrar for this one operation — Tillverkning, like
  // the planning routes) and Skapa förfrågan (an Inköp write).
  const canInkop = can(["inkop"]);
  // Skapa det som saknas (KO → TO → inköp, etapp 2): an open TO, the planner
  // or the purchaser (the dialog says what each may create).
  const canSupply = !readOnly && (order.status === "released" || order.status === "in_progress") && can(["tillverkning", "inkop"]);
  const [legoPurchaseOp, setLegoPurchaseOp] = useState<MOOperation | null>(null);
  const [legoInquiryOp, setLegoInquiryOp] = useState<MOOperation | null>(null);
  const purchasesOf = (opId: string) => legoPurchases.find((p) => p.moOperationId === opId);
  // A pending lego operation on an open TO is what the behovsberäkning
  // proposes; only those rows get the menu.
  const legoBuyable = (op: MOOperation) => canEditLines && op.workCenterType === "subcontract" && op.status === "pending";
  // Warnings (shortage, planning) and the outcome of the last change.
  const [changeNotice, setChangeNotice] = useState<{ warnings: string[]; message?: string } | null>(null);
  const [lineError, setLineError] = useState<string | null>(null);
  // Historik fetches on mount — remounted after a change so the new event shows.
  const [historyKey, setHistoryKey] = useState(0);
  function afterLineChange() {
    setHistoryKey((k) => k + 1);
    router.refresh();
  }

  function openOperationDialog(editing: MOOperation | null) {
    setOperationDialog({ editing });
    if (workCenters.length === 0) {
      apiFetch<WorkCenter[]>("/api/v1/work-centers")
        .then((rows) => setWorkCenters(rows.filter((wc) => wc.active)))
        .catch(() => setWorkCenters([]));
    }
  }

  // Nothing reported on the operation, as far as this card can see — the
  // server makes the final call (mo-operation-reported / -linked-purchase).
  function operationUntouched(op: MOOperation) {
    return (
      op.status === "pending" &&
      !(Number(op.quantityCompleted ?? 0) > 0) &&
      !(Number(op.quantityScrapped) > 0) &&
      op.actualTime === null &&
      !reports.some((r) => r.moOperationId === op.id) &&
      !timeReports.some((t) => t.operationSequenceNo === op.sequenceNo)
    );
  }

  async function removeMaterial(row: MOMaterialConsumption) {
    if (!(await confirmDelete(`Ta bort materialet ${row.componentArticleNumber} från ordern?`))) return;
    setLineError(null);
    try {
      await apiFetch(`/api/v1/manufacturing-orders/${order.id}/materials/${row.id}`, { method: "DELETE" });
      setChangeNotice(null);
      afterLineChange();
    } catch (err) {
      setLineError(apiErrorMessage(err, "Kunde inte ta bort materialet"));
    }
  }

  async function removeOperation(op: MOOperation) {
    if (!(await confirmDelete(`Ta bort operation ${op.sequenceNo} från ordern?`))) return;
    setLineError(null);
    try {
      const res = await apiFetch<MOOperationDeleteResult>(
        `/api/v1/manufacturing-orders/${order.id}/operations/${op.id}`,
        { method: "DELETE" }
      );
      const unlinked = res?.unlinkedMaterials ?? 0;
      setChangeNotice({
        warnings: res?.warnings ?? [],
        message:
          unlinked > 0
            ? `${unlinked} materialrad${unlinked === 1 ? "" : "er"} var kopplad${unlinked === 1 ? "" : "e"} till operationen och dras nu vid inleverans.`
            : undefined,
      });
      afterLineChange();
    } catch (err) {
      setLineError(apiErrorMessage(err, "Kunde inte ta bort operationen"));
    }
  }

  async function saveOperation(editing: MOOperation | null, payload: OperationPayload) {
    // Ändra sends only what changed (moOperationPatch): a whole form built on
    // this card's copy would undo a resource switch made elsewhere since.
    const body = editing ? moOperationPatch(editing, payload) : payload;
    if (editing && Object.keys(body).length === 0) return;
    const res = await apiFetch<MOOperationSaveResult>(
      editing
        ? `/api/v1/manufacturing-orders/${order.id}/operations/${editing.id}`
        : `/api/v1/manufacturing-orders/${order.id}/operations`,
      { method: editing ? "PATCH" : "POST", body: JSON.stringify(body) }
    );
    setChangeNotice({ warnings: res?.warnings ?? [] });
  }

  return (
    <div>
      <DocumentActionBar label={order.orderNumber} pill={pill} error={actionError ?? postCalc.error}>
        {statusActions
          .filter((action) => ACTION_LABELS[action].variant !== "danger")
          .map((action) => (
            <Button
              key={action}
              type="button"
              variant={ACTION_LABELS[action].variant}
              disabled={actionPending !== null}
              onClick={() => runStatusAction(action)}
            >
              {actionPending === action ? "Arbetar…" : ACTION_LABELS[action].label}
            </Button>
          ))}
        {/* Efterkalkyl: no status gate in the backend, so always offered. */}
        {!readOnly && (
          <Button type="button" variant="secondary" disabled={postCalc.pending} onClick={postCalc.run}>
            {postCalc.pending ? "Beräknar…" : "Efterkalkylera"}
          </Button>
        )}
        {canPegging && (coverage?.moves.length ?? 0) > 0 && (
          <Button
            type="button"
            variant="ghost"
            disabled={dueDateDirty}
            title={dueDateDirty ? "Spara färdigdatumet först" : undefined}
            onClick={() => setMoveOpen(true)}
          >
            Flytta halvfabrikaten…
          </Button>
        )}
        {canSupply && (
          <Button
            type="button"
            variant="ghost"
            disabled={dueDateDirty}
            title={dueDateDirty ? "Spara färdigdatumet först" : undefined}
            onClick={() => setMissingOpen(true)}
          >
            Skapa det som saknas…
          </Button>
        )}
        {/* Planera om strukturen: this TO and the halvfabrikat-TOs under it,
            children first, locked — only an open order, only with Tillverkning. */}
        {canEditLines && (
          <Button
            type="button"
            variant="ghost"
            disabled={dueDateDirty}
            title={dueDateDirty ? "Spara färdigdatumet först" : undefined}
            onClick={() => setReplanOpen(true)}
          >
            Planera om strukturen…
          </Button>
        )}
        {/* Shop-floor printout — the article's drawings are appended. */}
        <PrintButton href={`/api/v1/manufacturing-orders/${order.id}/pdf`} label="Skriv ut TO" size="default" />
        <a
          href={`/api/v1/manufacturing-orders/${order.id}/pdf`}
          className={`${buttonStyles.button} ${buttonStyles.ghost}`}
          download
        >
          Ladda ner PDF
        </a>
        {statusActions
          .filter((action) => ACTION_LABELS[action].variant === "danger")
          .map((action) => (
            <Button
              key={action}
              type="button"
              variant="danger"
              disabled={actionPending !== null}
              onClick={() => runStatusAction(action)}
            >
              {actionPending === action ? "Arbetar…" : ACTION_LABELS[action].label}
            </Button>
          ))}
      </DocumentActionBar>

      {postCalc.preview && (
        <PostCalculatePreview
          preview={postCalc.preview}
          saving={postCalc.saving}
          error={postCalc.saveError}
          onSave={postCalc.save}
          onClose={postCalc.close}
        />
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, marginBottom: 20, alignItems: "center" }}>
        <StatusPill status={pill.status} label={pill.label} />
        {late && (
          <span title="Planerat klar ligger efter färdigdatumet">
            <StatusPill status="delayed" label="Sen" />
          </span>
        )}
        {componentLate && (
          <span title="En halvfabrikat-TO som ordern behöver blir klar efter behovet">
            <StatusPill status="delayed" label="Halvfabrikat sent" />
          </span>
        )}
        <MaterialMarks materialLate={materialLate} materialMissing={materialMissing} compact={false} />
        <span>
          Antal: <strong>{Number(order.quantity)}</strong>
        </span>
        {/* Delinleverans: OK on the last operation goes into stock at once. */}
        {Number(order.quantityReceived) > 0 && (
          <span>
            Inlevererat: <strong>{Number(order.quantityReceived)}</strong> av {Number(order.quantity)}
          </span>
        )}
        {order.salesOrder && (
          <span>
            Kundorder:{" "}
            {canOpen(`/forsaljning/ordrar/${order.salesOrder.id}`) ? (
              <Link href={`/forsaljning/ordrar/${order.salesOrder.id}`}>
                {order.salesOrder.orderNumber} ({order.salesOrder.customerName})
              </Link>
            ) : (
              <>
                {order.salesOrder.orderNumber} ({order.salesOrder.customerName})
              </>
            )}
          </span>
        )}
        {/* E2 Beläggning: editable only while the order is still open — once
            done/closed/cancelled the planned date is moot. */}
        {!readOnly && (order.status === "planned" || order.status === "released" || order.status === "in_progress") && (
          <DueDateField
            orderId={order.id}
            dueDate={order.dueDate}
            onDone={() => router.refresh()}
            onDirtyChange={setDueDateDirty}
          />
        )}
        {/* Beställningsvara: the förkalkyl's cost per unit is what the finished goods are valued at on
            receipt. Office data — the workshop profile gets null from the server and never sees the row. */}
        {order.configuration && can(["office"]) && (
          <span>
            Lagervärde vid inleverans:{" "}
            <strong>
              {order.configuration.cost.manufacturingCostPerUnit !== null
                ? `${formatMoney(order.configuration.cost.manufacturingCostPerUnit)} kr/st (förkalkyl)`
                : "saknas"}
            </strong>
          </span>
        )}
      </div>
      {order.configuration && (
        <div style={{ marginBottom: "var(--space-6)" }}>
          <ConfigurationLineList lines={configurationLines(order.configuration.selection)} />
        </div>
      )}
      {order.note && <p>{order.note}</p>}

      {releaseWarnings && releaseWarnings.length > 0 && (
        <FormError margin="below">
          <strong>Varning vid frisläpp:</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {releaseWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </FormError>
      )}

      {changeNotice && (changeNotice.warnings.length > 0 || changeNotice.message) && (
        <FormNotice style={{ marginBottom: 12 }} role="status">
          {changeNotice.message && <div>{changeNotice.message}</div>}
          {changeNotice.warnings.length > 0 && (
            <ul style={{ margin: changeNotice.message ? "6px 0 0" : 0, paddingLeft: 18 }}>
              {changeNotice.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </FormNotice>
      )}
      {lineError && <FormError margin="below">{lineError}</FormError>}

      {/* Ritningar: the revisions the order is built from (0200). */}
      <OrderRevisionsSection
        orderId={order.id}
        canRefresh={canEditLines}
        onRefreshed={() => setHistoryKey((k) => k + 1)}
      />

      <SectionHeading
        actions={
          <>
            <StructureLink manufacturingOrderId={order.id} />
            {canEditLines && (
              <Button type="button" variant="ghost" size="small" onClick={() => setMaterialDialog({ editing: null })}>
                + Lägg till material
              </Button>
            )}
          </>
        }
      >
        Material
      </SectionHeading>
      {canSupply && !dueDateDirty && <ManufacturingSupplyHint orderId={order.id} refreshKey={materials} onOpen={() => setMissingOpen(true)} />}
      {materials.length > 0 ? (
        <Table<MOMaterialConsumption>
          columns={[
            { key: "componentArticleNumber", label: "Artikelnummer", width: "150px" },
            { key: "componentName", label: "Benämning", width: "1fr" },
            { key: "moOperationId", label: "Operation", width: "130px" },
            { key: "quantityPlanned", label: "Planerat", width: "90px", align: "right" },
            { key: "unitCode", label: "Enhet", width: "70px" },
            { key: "quantityConsumed", label: "Förbrukat", width: "90px", align: "right" },
            ...((coverage?.materials.length ?? 0) > 0 ? [{ key: "coveredBy", label: "Täcks av", width: "minmax(170px, 1.2fr)" }] : []),
            ...(canEditLines ? [{ key: "id", label: "", width: "150px", align: "right" as const }] : []),
          ]}
          rows={materials}
          renderCell={(row, key) => {
            switch (key) {
              case "quantityPlanned":
              case "quantityConsumed":
                // Displayed in the BOM row's unit (snapshotted at release) —
                // stored values are in the component's base unit.
                return toUnitQuantity(Number(row[key]), row.unitFactor);
              case "coveredBy":
                return <CoveredByCell row={row} material={coverageOfRow(coverage, row)} />;
              case "id":
                return (
                  <span style={{ display: "inline-flex", gap: 2, flexWrap: "nowrap", whiteSpace: "nowrap", justifyContent: "flex-end", alignItems: "center" }}>
                    <Button type="button" variant="ghost" size="small" style={{ padding: "4px 8px" }} onClick={() => setMaterialDialog({ editing: row })}>
                      Ändra
                    </Button>
                    {Number(row.quantityConsumed) === 0 && !reportedMaterialIds.has(row.id) && (
                      <Button type="button" variant="ghost" size="small" style={{ padding: "4px 8px" }} onClick={() => removeMaterial(row)}>
                        Ta bort
                      </Button>
                    )}
                  </span>
                );
              case "moOperationId": {
                // Linked material is drawn when its operation is completed;
                // unlinked material is drawn at final reporting.
                const op = operations.find((o) => o.id === row.moOperationId);
                return op ? moOperationLabel(op) : "Vid slutrapportering";
              }
              default:
                return row[key as keyof MOMaterialConsumption];
            }
          }}
        />
      ) : (
        <p>Inga materialrader (artikeln saknar struktur, eller ordern är inte frisläppt än).</p>
      )}

      <GoesToSection coverage={coverage} unit={order.articleUnitCode ?? "st"} />

      <MoveComponentsDialog
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        orderId={order.id}
        moves={coverage?.moves ?? []}
        onReload={loadCoverage}
        onMoved={() => {
          setHistoryKey((k) => k + 1);
          router.refresh();
          loadCoverage().catch(() => undefined);
        }}
      />
      {canEditLines && (
        <ReplanStructureDialog
          target={replanOpen ? { manufacturingOrderId: order.id, orderNumber: order.orderNumber } : null}
          onClose={() => setReplanOpen(false)}
          onChanged={() => {
            setHistoryKey((k) => k + 1);
            router.refresh();
            loadCoverage().catch(() => undefined);
          }}
        />
      )}
      <ManufacturingSupplyDialog
        open={missingOpen}
        onClose={() => setMissingOpen(false)}
        orderId={order.id}
        onCreated={() => {
          setHistoryKey((k) => k + 1);
          router.refresh();
          loadCoverage().catch(() => undefined);
        }}
      />

      <SectionHeading
        spaced
        actions={
          canEditLines && (
            <Button type="button" variant="ghost" size="small" onClick={() => openOperationDialog(null)}>
              + Lägg till operation
            </Button>
          )
        }
      >
        Operationer
      </SectionHeading>
      {operations.length > 0 ? (
        <Table<MOOperation>
          columns={[
            { key: "sequenceNo", label: "Sekvensnr", width: "64px", align: "right" },
            { key: "workCenterName", label: "Operation", width: "minmax(100px, 1fr)" },
            { key: "plannedWeek", label: "Planerad", width: "80px" },
            { key: "setupTime", label: "Ställtid (min)", width: "62px", align: "right" },
            { key: "runTimePerUnit", label: "Tid/enhet", width: "62px", align: "right" },
            { key: "status", label: "Status", width: "76px" },
            { key: "quantityCompleted", label: "Antal OK", width: "50px", align: "right" },
            { key: "quantityScrapped", label: "Kasserat", width: "60px", align: "right" },
            { key: "actualTime", label: "Faktisk tid (h)", width: "54px", align: "right" },
            { key: "id", label: "", width: canEditLines ? "110px" : "80px", align: "right" },
          ]}
          rows={operations}
          renderCell={(row, key) => {
            switch (key) {
              case "sequenceNo":
                return row.sequenceNo;
              case "id": {
                // Reprint the pallet card for the operation — no quantity
                // param, so it shows the accumulated reported quantity.
                const openPalletCard = () =>
                  setPalletCard({
                    kind: "single",
                    url: `/api/v1/manufacturing-orders/${order.id}/operations/${row.id}/pallet-card`,
                    // Same default as the API: accumulated OK, else the order quantity.
                    quantity: Number(row.quantityCompleted ?? 0) > 0 ? Number(row.quantityCompleted) : Number(order.quantity),
                    unit: order.articleUnitCode,
                  });
                // Läsläge and a closed order: Pallkort is the one action.
                if (!canEditLines) {
                  return (
                    <Button type="button" variant="ghost" size="small" style={{ padding: "4px 8px" }} onClick={openPalletCard}>
                      Pallkort
                    </Button>
                  );
                }
                // The order cards' row pattern: Ändra visible, the rest in
                // the ⋯ menu — so a lego row with its purchase actions stays
                // as narrow as the others.
                return (
                  <span style={{ display: "inline-flex", gap: 2, flexWrap: "nowrap", whiteSpace: "nowrap", justifyContent: "flex-end", alignItems: "center" }}>
                    {row.status === "pending" && (
                      <Button type="button" variant="ghost" size="small" style={{ padding: "4px 8px" }} onClick={() => openOperationDialog(row)}>
                        Ändra
                      </Button>
                    )}
                    <RowMenu
                      label={`Fler åtgärder för operation ${row.sequenceNo}`}
                      items={[
                        legoBuyable(row) && {
                          label: "Skapa inköpsorder",
                          onSelect: () => setLegoPurchaseOp(row),
                          // Supplier and prices come from the operation —
                          // without a supplier there is nobody to buy from.
                          // The delivery date counts back from the saved
                          // färdigdatum, so an unsaved one waits.
                          disabled: row.subcontractSupplierId === null || dueDateDirty,
                        },
                        legoBuyable(row) && canInkop && { label: "Skapa förfrågan", onSelect: () => setLegoInquiryOp(row) },
                        // Avsändning lego: one entry per open IO that buys the
                        // operation, linking to the routine.
                        ...(canInkop && row.workCenterType === "subcontract"
                          ? (purchasesOf(row.id)?.purchaseOrders ?? [])
                              .filter((po) => ["draft", "sent", "confirmed", "partially_received"].includes(po.status))
                              .map((po) => ({ label: `Avsändning ${po.orderNumber}`, href: `/inkop/avsandning?order=${po.purchaseOrderId}` }))
                          : []),
                        { label: "Pallkort", onSelect: openPalletCard },
                        operationUntouched(row) && { label: "Ta bort", onSelect: () => removeOperation(row), danger: true },
                      ]}
                    />
                  </span>
                );
              }
              // The description is what the step IS; the resource code keeps
              // the machine visible. Falls back to the resource name.
              // ONE block: the mobile stack lays a cell's children out as a
              // flex row, so loose lines would sit side by side.
              case "workCenterName":
                return (
                  <div>
                    {row.workCenterCode} · {row.description ?? row.workCenterName}
                    {(row.resources?.length ?? 0) > 0 && row.workCenterType !== "subcontract" && (
                      // Alternativa resurser: which resource the order uses and
                      // whether it is an alternative; Vald för hand = switched by hand.
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                        {row.resources!.find((r) => r.workCenterId === row.workCenterId)?.rank !== 0 && (
                          <span title={`Ordinarie: ${row.resources!.find((r) => r.rank === 0)?.code ?? ""}`}>
                            <StatusPill status="running" label="Alternativ" compact />
                          </span>
                        )}
                        {row.resourceLocked && (
                          <span title="Resursen är vald för hand — Planeringen föreslår inget byte">
                            <StatusPill status="draft" label="Vald för hand" compact />
                          </span>
                        )}
                      </div>
                    )}
                    {canEditLines && row.suggestion && (
                      // Förslag på alternativ resurs (derived at read; Planera
                      // never switches). Byt till X = PATCH workCenterId.
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4, fontSize: 12, color: "var(--color-text-secondary)" }}>
                        <StatusPill status="delayed" label={`Förslag: ${row.suggestion.code}`} compact />
                        <span>{suggestionText(row.suggestion)}</span>
                        <SwitchResourceButton
                          manufacturingOrderId={order.id}
                          moOperationId={row.id}
                          fromWorkCenterId={row.workCenterId}
                          workCenterId={row.suggestion.workCenterId}
                          code={row.suggestion.code}
                          onSwitched={() => {
                            setChangeNotice(null);
                            afterLineChange();
                          }}
                          onError={setLineError}
                        />
                      </div>
                    )}
                    {row.workCenterType === "subcontract" && (
                      // Lego: bought from a supplier, not stamped — the
                      // terminal hides it, so say where the receipt comes
                      // from. Slutför operation stays as manual fallback.
                      <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
                        Lego · {row.subcontractSupplierName ?? "leverantör saknas"} — avrapporteras vid inleverans
                      </div>
                    )}
                    {row.workCenterType === "subcontract" && (
                      <LegoPurchaseLines purchases={purchasesOf(row.id)} unit={order.articleUnitCode ?? "st"} pending={row.status === "pending"} />
                    )}
                    {row.packingInstructions && (
                      <div
                        style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}
                        title={row.packingInstructions}
                      >
                        📦 {row.packingInstructions}
                      </div>
                    )}
                  </div>
                );
              // Produktionsplanering: the planned days; Låst = moved by hand
              // in the Beläggning and left alone by Planera.
              case "plannedWeek": {
                if (row.status === "done" || row.workCenterType === "subcontract") return "–";
                const weeks = plannedDateLabel(row.plannedStartDate, row.plannedEndDate);
                if (!weeks) return <span style={{ color: "var(--color-text-muted)" }}>Ej planerad</span>;
                return (
                  <span style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    {weeks}
                    {row.planLocked && (
                      <span
                        title="Flyttad för hand — Planera låter dagen ligga kvar"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          fontSize: 12,
                          color: "var(--color-text-secondary)",
                        }}
                      >
                        <Lock size={12} aria-hidden="true" />
                        Låst
                      </span>
                    )}
                  </span>
                );
              }
              case "setupTime":
              case "runTimePerUnit": {
                // Lego operations carry prices, not times.
                if (row.workCenterType === "subcontract") {
                  const price = key === "setupTime" ? row.setupPrice : row.unitPrice;
                  // Styckpris has four decimals (numeric(12,4)), Ställpris öre.
                  const priceText =
                    price != null ? `${key === "setupTime" ? formatMoney(price) : formatUnitPrice(price)} kr` : "–";
                  if (key === "setupTime" && row.transportPrice != null) {
                    return (
                      <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                        <span>{priceText}</span>
                        {/* Wraps in the narrow Ställtid column instead of being clipped. */}
                        <span style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
                          Transport {formatMoney(row.transportPrice)} kr
                        </span>
                      </span>
                    );
                  }
                  return priceText;
                }
                if (key === "setupTime") return formatQuantity(row.setupTime);
                // Tid/enhet shows the unit the beredning was saved in — see
                // packages/shared/src/units.ts. Guard: 0 has no meaningful
                // st/h conversion, so it always renders in minutes.
                const runTimePerUnit = Number(row.runTimePerUnit);
                if (row.timeUnit === "units_per_hour" && runTimePerUnit > 0) {
                  return `${minutesPerUnitToUnitsPerHour(runTimePerUnit).toLocaleString("sv-SE")} st/h`;
                }
                if (row.timeUnit === "seconds_per_unit") {
                  return `${formatQuantity(minutesPerUnitToSecondsPerUnit(runTimePerUnit))} sek`;
                }
                return formatRunMinutes(runTimePerUnit);
              }
              case "status":
                return row.status === "done" ? (
                  <StatusPill status="done" label="Klar" compact />
                ) : (
                  <StatusPill status="draft" label="Väntar" compact />
                );
              case "quantityCompleted":
                return row.quantityCompleted !== null ? formatQuantity(row.quantityCompleted) : "–";
              case "quantityScrapped":
                return Number(row.quantityScrapped) > 0 ? formatQuantity(row.quantityScrapped) : "–";
              case "actualTime":
                return row.actualTime !== null ? Number(row.actualTime) : "–";
              default:
                return null;
            }
          }}
        />
      ) : (
        <p>Inga operationer (artikeln saknar operationer i beredningen, eller ordern är inte frisläppt än).</p>
      )}

      {timeReports.length > 0 && (
        <>
          <SectionHeading spaced>Rapporterad tid</SectionHeading>
          <Table<TimeReport>
            columns={[
              { key: "employeeName", label: "Anställd", width: "1fr" },
              { key: "operationSequenceNo", label: "Operation", width: "160px" },
              { key: "date", label: "Datum", width: "120px" },
              { key: "hours", label: "Timmar", width: "100px", align: "right" },
              ...(timeReports.some((r) => r.kind) ? [{ key: "kind", label: "Typ", width: "110px" }] : []),
              { key: "note", label: "Anteckning", width: "1fr" },
            ]}
            rows={timeReports}
            renderCell={(row, key) => {
              switch (key) {
                case "operationSequenceNo":
                  return `${row.operationSequenceNo} — ${row.workCenterName}`;
                case "hours":
                  return formatQuantity(row.hours);
                case "kind":
                  return row.kind ? TIME_KIND_LABELS[row.kind] : "–";
                case "note":
                  return row.note ?? "–";
                default:
                  return row[key as keyof TimeReport];
              }
            }}
          />
        </>
      )}

      {scrap.length > 0 && (
        <>
          <SectionHeading spaced>Kassationer</SectionHeading>
          <Table<ScrapEntry>
            columns={[
              { key: "createdAt", label: "Tid", width: "150px" },
              { key: "sequenceNo", label: "Operation", width: "1fr" },
              { key: "quantity", label: "Antal", width: "90px", align: "right" },
              { key: "reason", label: "Orsak", width: "2fr" },
              { key: "employeeName", label: "Anställd", width: "1fr" },
              ...(canReportDeviation ? [{ key: "id", label: "", width: "140px", align: "right" as const }] : []),
            ]}
            rows={scrap}
            renderCell={(row, key) => {
              switch (key) {
                case "createdAt":
                  return formatStockholmDateTime(row.createdAt);
                case "sequenceNo":
                  return `${row.sequenceNo} — ${row.workCenterName}`;
                case "quantity":
                  return formatQuantity(row.quantity);
                case "employeeName":
                  return row.employeeName ?? "–";
                case "reason":
                  // Orsak from the register, then the comment (older rows: the free text alone).
                  return row.reasonName
                    ? `${row.reasonName}${row.reason ? ` — ${row.reason}` : ""}`
                    : (row.reason ?? "–");
                case "id":
                  return (
                    <RowDeviationLink
                      label="Skapa avvikelse"
                      params={{
                        type: "internal",
                        manufacturingOrderId: order.id,
                        moOperationId: row.moOperationId,
                        articleId: order.articleId,
                        quantity: Number(row.quantity),
                        reasonId: row.reasonId ?? undefined,
                        title: `Kassation operation ${row.sequenceNo}`,
                      }}
                    />
                  );
                default:
                  return row[key as keyof ScrapEntry] as string;
              }
            }}
          />
        </>
      )}

      {canEditLines && (
        <>
          <MoMaterialModal
            open={materialDialog !== null}
            onClose={() => setMaterialDialog(null)}
            orderId={order.id}
            orderArticleId={order.articleId}
            operations={operations}
            editing={materialDialog?.editing ?? null}
            editingHasReports={materialDialog?.editing ? reportedMaterialIds.has(materialDialog.editing.id) : false}
            onSaved={(warnings) => {
              setMaterialDialog(null);
              setLineError(null);
              setChangeNotice({ warnings });
              afterLineChange();
            }}
          />
          <OperationModal
            open={operationDialog !== null}
            onClose={() => setOperationDialog(null)}
            workCenters={workCenters}
            editing={operationDialog?.editing ?? null}
            defaultSequenceNo={(operations.reduce((max, op) => Math.max(max, op.sequenceNo), 0)) + 10}
            reportedTime={operationDialog?.editing ? !operationUntouched(operationDialog.editing) : false}
            onSubmit={(payload) => saveOperation(operationDialog?.editing ?? null, payload)}
            onSaved={() => {
              setOperationDialog(null);
              setLineError(null);
              afterLineChange();
            }}
          />
        </>
      )}

      <PalletCardDialog target={palletCard} onClose={() => setPalletCard(null)} />

      {legoPurchaseOp && (
        <LegoPurchaseOrderModal
          open
          onClose={() => setLegoPurchaseOp(null)}
          orderNumber={order.orderNumber}
          articleId={order.articleId}
          unitCode={order.articleUnitCode ?? null}
          operation={legoPurchaseOp}
          orderQuantity={Number(order.quantity)}
          orderedQuantity={purchasesOf(legoPurchaseOp.id)?.orderedQuantity ?? 0}
          onCreated={afterLineChange}
        />
      )}
      {legoInquiryOp && (
        <LegoInquiryModal
          open
          onClose={() => setLegoInquiryOp(null)}
          articleId={order.articleId}
          articleNumber={order.articleNumber}
          target={{
            kind: "mo",
            operation: legoInquiryOp,
            orderNumber: order.orderNumber,
            defaultQuantity: Math.max(Number(order.quantity) - (purchasesOf(legoInquiryOp.id)?.orderedQuantity ?? 0), 0),
          }}
          onCreated={() => router.refresh()}
        />
      )}

      {/* Efterrapportering: a done order still takes reports (time, scrap
          and material, no finished goods) until Stäng order. */}
      {!readOnly && (order.status === "released" || order.status === "in_progress" || order.status === "done") && (
        <>
          <SectionHeading spaced>Rapportera</SectionHeading>
          <ReportPanel
            orderId={order.id}
            orderStatus={order.status}
            orderQuantity={order.quantity}
            quantityReceived={order.quantityReceived}
            operations={operations}
            materials={materials}
            locations={locations}
            employees={employees}
            timeReports={timeReports}
            timeKindSplit={timeKindSplit}
            suggestRest={suggestRest}
            canUndoReports={canUndoReports}
            onDone={() => router.refresh()}
          />
        </>
      )}

      <ReportsSection
        orderId={order.id}
        reports={reports}
        onPalletCard={(report) =>
          setPalletCard({
            kind: "single",
            url: `/api/v1/manufacturing-orders/${order.id}/reports/${report.id}/pallet-card`,
            quantity: Number(report.quantityOk),
            unit: order.articleUnitCode,
          })
        }
        canUndo={!readOnly && canUndoReports}
        onDone={() => router.refresh()}
      />

      {!readOnly && costCalculations.length > 0 && (
        <>
          <SectionHeading spaced>Kalkyl</SectionHeading>
          <CostCalculationList
            calculations={costCalculations}
            openId={openCalculationId}
            onCloseSpecification={() => setOpenCalculationId(null)}
            onDeleted={() => router.refresh()}
          />
        </>
      )}

      {/* The audit-log API is admin-only. */}
      {isAdmin && <AuditTrailSection key={historyKey} entityType="manufacturing_order" entityId={order.orderNumber} />}
    </div>
  );
}

// --- Planned completion date (E2 Beläggning) — inline edit, no card ---

function DueDateField({
  orderId,
  dueDate,
  onDone,
  onDirtyChange,
}: {
  orderId: string;
  dueDate: string | null;
  onDone: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [value, setValue] = useState(dueDate ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Osparade ändringar: a typed date not yet saved.
  const dirty = value !== (dueDate ?? "");
  useUnsavedGuard(dirty);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Resync when the server value changes underneath us (router.refresh()
  // after any other action on the card) — otherwise a stale unsaved draft
  // in the input could get POSTed over a newer date on the next Spara.
  useEffect(() => {
    setValue(dueDate ?? "");
  }, [dueDate]);

  async function save() {
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/manufacturing-orders/${orderId}`, {
        method: "PATCH",
        body: JSON.stringify({ dueDate: value || null }),
      });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara datumet"));
    } finally {
      setPending(false);
    }
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
      <label htmlFor="dueDate" style={{ whiteSpace: "nowrap" }}>
        Planerat färdigdatum:
      </label>
      <DateInput id="dueDate" size="sm" value={value} onValueChange={setValue} />
      <Button type="button" size="small" variant="secondary" disabled={pending} onClick={save}>
        {pending ? "Sparar…" : "Spara"}
      </Button>
      {dirty && !error && (
        <span style={{ color: "var(--color-text-secondary)" }}>Inte sparat — åtgärderna som räknar från färdigdatumet väntar.</span>
      )}
      {error && <span style={{ color: "var(--status-stopped-text)" }}>{error}</span>}
    </span>
  );
}

// --- Efterkalkyl — shown first, saved only on request. No status gate in the
// backend, so the toolbar always offers it. The button sits in the toolbar
// and the preview right under it, so the state lives in a hook. ---

type PostCalculateResult = {
  calculation: CostCalculationDraft;
  warnings: string[];
  analysis: CostVarianceAnalysis | null;
};

function usePostCalculate(orderId: string, onSaved: (calculationId: string) => void) {
  // The computed but unsaved calculation, warnings included — they belong to
  // the figures on screen, not to a past run.
  const [preview, setPreview] = useState<PostCalculateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);

  async function run() {
    setError(null);
    setSaveError(null);
    setPending(true);
    try {
      setPreview(
        await apiFetch<PostCalculateResult>(`/api/v1/manufacturing-orders/${orderId}/cost-calculations/post-calculate`, {
          method: "POST",
        })
      );
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte efterkalkylera"));
    } finally {
      setPending(false);
    }
  }

  // Recomputed server-side rather than posting the previewed figures back —
  // the API never trusts numbers from the browser.
  async function save() {
    setSaveError(null);
    setSaving(true);
    try {
      const result = await apiFetch<{ calculation: CostCalculation; warnings: string[] }>(
        `/api/v1/manufacturing-orders/${orderId}/cost-calculations/post-calculate`,
        { method: "POST", body: JSON.stringify({ save: true }) }
      );
      setPreview(null);
      // Hand the saved calculation up so its specification opens right away
      // instead of making the user hunt for it in the history.
      onSaved(result.calculation.id);
    } catch (err) {
      setSaveError(apiErrorMessage(err, "Kunde inte spara kalkylen"));
    } finally {
      setSaving(false);
    }
  }

  function close() {
    setPreview(null);
    setSaveError(null);
  }

  return { run, pending, error, preview, save, saving, saveError, close };
}

function PostCalculatePreview({
  preview,
  saving,
  error,
  onSave,
  onClose,
}: {
  preview: PostCalculateResult;
  saving: boolean;
  error: string | null;
  onSave: () => void;
  onClose: () => void;
}) {
  const divisor = perUnitDivisor({
    type: "post",
    quantity: preview.calculation.quantity,
    outputQuantity: preview.analysis?.outputQuantity ?? null,
    preliminary: preview.analysis?.preliminary ?? null,
  });

  return (
    <Card maxWidth={360} style={{ marginBottom: 20 }}>
      <FormStack>
        <strong>Efterkalkyl</strong>
        <FormHint>Beräkningen sparas först när du klickar Spara kalkyl.</FormHint>
        {preview.warnings.length > 0 && (
          <FormError>
            <strong>Varning:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {preview.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </FormError>
        )}
        {/* Per st as the saved specification will show it and as Sätt
            standardpris will write it (perUnitDivisor): the received
            quantity on a final efterkalkyl, no Per st column while the order
            is open or when nothing is received. */}
        <CostChain lines={chainLines(preview.calculation, divisor.divisor ?? undefined)} />
        {divisor.divisor !== null && divisor.basis === "output" && (
          <FormHint>Per st är delat med inlevererat antal ({formatQuantity(divisor.divisor)} st).</FormHint>
        )}
        {preview.analysis && <VarianceSummary analysis={preview.analysis} />}
        <FormError>{error}</FormError>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Button type="button" variant="primary" disabled={saving} onClick={onSave}>
            {saving ? "Sparar…" : "Spara kalkyl"}
          </Button>
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            Stäng
          </Button>
        </div>
      </FormStack>
    </Card>
  );
}

// Under a lego operation: the IO rows that buy it (number, status, quantity,
// received, the row's Önskat leveransdatum) and the förfrågningar still open
// — the same links the behovsberäkning's lego row shows. Nothing bought yet
// on a pending operation says so, so the ⋯ menu is where to look.
function LegoPurchaseLines({
  purchases,
  unit,
  pending,
}: {
  purchases: LegoPurchaseOperation | undefined;
  unit: string;
  pending: boolean;
}) {
  const lineStyle = { color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 } as const;
  const orders = purchases?.purchaseOrders ?? [];
  const asks = purchases?.inquiries ?? [];
  if (orders.length === 0 && asks.length === 0) {
    return pending ? <div style={lineStyle}>Ingen inköpsorder än</div> : null;
  }
  return (
    <>
      {orders.map((po, i) => (
        <div key={`${po.purchaseOrderId}-${i}`} style={lineStyle}>
          <GatedLink href={`/inkop/ordrar/${po.purchaseOrderId}`}>{po.orderNumber}</GatedLink> (
          {PURCHASE_ORDER_STATUS_PILL[po.status].label}) · {formatQuantity(po.quantityOrdered)} {unit}
          {po.dispatchedQuantity > 0 && ` · skickat ${formatQuantity(po.dispatchedQuantity)}`}
          {po.quantityReceived > 0 && ` · mottaget ${formatQuantity(po.quantityReceived)}`}
          {po.expectedDeliveryDate && ` · önskat ${po.expectedDeliveryDate}`}
        </div>
      ))}
      {asks.map((inq) => (
        <div key={inq.inquiryId} style={lineStyle}>
          <GatedLink href={`/inkop/forfragningar/${inq.inquiryId}`}>Förfrågan {inq.inquiryNumber}</GatedLink> (
          {INQUIRY_STATUS_PILL[inq.status].label})
        </div>
      ))}
    </>
  );
}
