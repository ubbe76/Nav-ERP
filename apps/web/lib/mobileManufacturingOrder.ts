// Tillverkningsorder in the mobile part (/mobil/tillverkningsorder, the user
// 2026-12-09: "Lägg till så man kan öppna tillverkningsorder i mobilt läge.
// Man får ingen bra översikt som det är nu"). The user's choices: an
// overview with Rapportera (and Stämpla) — no status actions, no Förbruka,
// no färdigdatum on the phone — and a scanned TO opens this card. Pure: the
// list's query, what the card says about operations and material, and where
// its buttons go. Type-only imports, so the API suite loads it
// (web-mobile-manufacturing-order.test.ts).
import type {
  CoverageMaterial,
  ManufacturingOrderStatus,
  MOMaterialConsumption,
  MOOperation,
} from "./types";

export const MOBILE_MO_ROOT = "/mobil/tillverkningsorder";

export type MobileMoView = "open" | "all";

export const MOBILE_MO_PAGE = 20;

// Öppna = what is still to be made (the desktop list's Visa avslutade rule:
// done/closed/cancelled are the finished ones), earliest Färdigdatum first
// (undated last — the list sort's rule); Alla = every order, newest first.
export const OPEN_MO_STATUSES: readonly ManufacturingOrderStatus[] = ["planned", "released", "in_progress"];

export function mobileMoListPath(view: MobileMoView, search: string, offset: number): string {
  const params = new URLSearchParams({ limit: String(MOBILE_MO_PAGE), offset: String(offset) });
  if (view === "open") {
    params.set("status", OPEN_MO_STATUSES.join(","));
    params.set("sort", "dueDate");
  }
  if (search) params.set("search", search);
  return `/api/v1/manufacturing-orders?${params.toString()}`;
}

// The list's own address (Tillbaka from an order comes back to it).
export function mobileMoListAddress(view: MobileMoView, search: string): string {
  const params = new URLSearchParams();
  if (view === "all") params.set("visa", "alla");
  if (search) params.set("search", search);
  const qs = params.toString();
  return qs ? `${MOBILE_MO_ROOT}?${qs}` : MOBILE_MO_ROOT;
}

// Rapportera and Stämpla list the terminal's operations: a released or
// in-progress order's pending operations that are not lego (bought via IO).
export function isWorkableOrder(status: ManufacturingOrderStatus): boolean {
  return status === "released" || status === "in_progress";
}

export function isWorkableOperation(op: Pick<MOOperation, "status" | "workCenterType">): boolean {
  return op.status === "pending" && op.workCenterType !== "subcontract";
}

export function hasWorkableOperation(
  status: ManufacturingOrderStatus,
  operations: Pick<MOOperation, "status" | "workCenterType">[],
): boolean {
  return isWorkableOrder(status) && operations.some(isWorkableOperation);
}

// Rapportera on the order (its only operation opens directly, otherwise its
// operations are listed — MobileReport's ?to=) or on one operation (?op=).
export function mobileReportHref(orderId: string, operationId?: string): string {
  return operationId ? `/mobil/rapportera?to=${orderId}&op=${operationId}` : `/mobil/rapportera?to=${orderId}`;
}

// Stämpla in på arbete showing this order's operations only.
export function mobileStampHref(orderId: string): string {
  return `/mobil/stampla?starta=1&to=${orderId}`;
}

// Where an operation stands: Klar, Påbörjad (something reported, not
// finished) or Väntar.
export type OperationState = "done" | "started" | "waiting";

export function operationState(op: Pick<MOOperation, "status" | "quantityCompleted" | "quantityScrapped" | "actualTime">): OperationState {
  if (op.status === "done") return "done";
  const reported = Number(op.quantityCompleted ?? 0) > 0 || Number(op.quantityScrapped ?? 0) > 0 || Number(op.actualTime ?? 0) > 0;
  return reported ? "started" : "waiting";
}

export const OPERATION_STATE_PILL: Record<OperationState, { status: "done" | "running" | "draft"; label: string }> = {
  done: { status: "done", label: "Klar" },
  started: { status: "running", label: "Påbörjad" },
  waiting: { status: "draft", label: "Väntar" },
};

// "2 av 4 klara" — the card's summary of the route.
export function operationsDoneText(operations: Pick<MOOperation, "status">[]): string {
  const done = operations.filter((o) => o.status === "done").length;
  return `${done} av ${operations.length} klara`;
}

// A planned day or span ("2026-12-10", "2026-12-10 – 2026-12-12"); null when unplanned.
export function plannedDaysText(start: string | null | undefined, end: string | null | undefined): string | null {
  if (!start && !end) return null;
  if (!start || !end || start === end) return (start ?? end)!;
  return `${start} – ${end}`;
}

// The material row's coverage (Täcks av on the desktop card) as text lines:
// Lager, a document with its date, Saknas for what nothing covers. The
// coverage is in the component's base unit; the row shows its own unit.
export interface MaterialCoverageLine {
  text: string;
  late: boolean;
  // The covering document in the mobile part (a purchase order or a TO).
  href: string | null;
}

export function materialCoverageLines(
  material: CoverageMaterial | null,
  inRowUnit: (baseQuantity: number) => string,
): MaterialCoverageLine[] {
  if (!material) return [];
  const showQty = material.allocations.length > 1 || material.uncovered > 0;
  const lines: MaterialCoverageLine[] = material.allocations.map((a) => {
    const name = a.kind === "stock" ? "Lager" : (a.documentNumber ?? "–");
    const parts = [name];
    if (a.kind !== "stock") parts.push(a.undated || !a.readyDate ? "saknar datum" : a.readyDate);
    let text = parts.join(" · ");
    if (a.isDraft) text += " (utkast)";
    if (showQty) text += ` · ${inRowUnit(a.quantity)}`;
    if (a.late) text += a.daysLate > 0 ? ` · ${a.daysLate} ${a.daysLate === 1 ? "dag" : "dagar"} för sent` : a.undated ? "" : " · för sent";
    const href =
      a.documentId === null
        ? null
        : a.kind === "purchase_order"
          ? `/mobil/inkopsorder/${a.documentId}`
          : a.kind === "manufacturing_order"
            ? `${MOBILE_MO_ROOT}/${a.documentId}`
            : null;
    return { text, late: a.late, href };
  });
  if (material.uncovered > 0) lines.push({ text: `Saknas ${inRowUnit(material.uncovered)}`, late: true, href: null });
  return lines;
}

// The coverage entry of a material row (rowId "mat:<moMaterialId>").
export function coverageOfMaterial(materials: CoverageMaterial[] | undefined, row: Pick<MOMaterialConsumption, "id">): CoverageMaterial | null {
  return materials?.find((m) => m.rowId === `mat:${row.id}`) ?? null;
}
