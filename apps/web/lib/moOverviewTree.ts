// Tillverkningsorderöversikten — the pure parts: the flat structure response
// (GET /planning/structure?manufacturingOrderId=…&withMaterials=true) as a
// tree of TOs with ALL their material rows, and the texts of a row
// (web-mo-overview-tree.test.ts). Nothing is decided here: the tree, the
// late flags and the planned days are the API's, and the wording is the
// Strukturvy's (structureTree.ts) wherever the two say the same thing.
import { outlookDate } from "./deliveryOutlook";
import { formatQuantity } from "./format";
import type { OverviewTarget } from "./overview";
import { dateRange, daysLateText, orderStatusNote, type StructureOrderNode } from "./structureTree";
import { PURCHASE_ORDER_STATUS_PILL, type CoverageGoesTo, type StructureNode, type StructureOperation, type StructureOrderMaterial } from "./types";
import { toUnitQuantity } from "./units";

export type StructureMaterialNode = Extract<StructureNode, { kind: "material" }>;
export type StructureSupplyNode = Extract<StructureNode, { kind: "supply" }>;
export type StructureMissingNode = Extract<StructureNode, { kind: "missing" }>;

// What covers the rest of a material row: stock, an inköpsorder, a
// halvfabrikat-TO (a new level) or nothing.
export type MoOverviewCover =
  | { kind: "supply"; node: StructureSupplyNode }
  | { kind: "missing"; node: StructureMissingNode }
  | { kind: "order"; order: MoOverviewOrder };

export interface MoOverviewMaterial {
  row: StructureOrderMaterial;
  // The open need (pegging); null for a row with nothing left, a service
  // row and every row of a TO that is not open.
  need: StructureMaterialNode | null;
  covers: MoOverviewCover[];
}

export interface MoOverviewOrder {
  node: StructureOrderNode;
  // 0 = the overview's own TO.
  depth: number;
  materials: MoOverviewMaterial[];
}

// The TO at the top with its branch, or null when the response has none.
// A `repeatOf` node (the TO is drawn elsewhere) stays a leaf.
export function buildMoOverview(nodes: readonly StructureNode[]): MoOverviewOrder | null {
  const children = new Map<string, StructureNode[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const list = children.get(node.parentId);
    if (list) list.push(node);
    else children.set(node.parentId, [node]);
  }
  const root = nodes.find((n): n is StructureOrderNode => n.kind === "order" && n.parentId === null);
  if (!root) return null;

  // `path` guards against a response that would loop (the API never sends one).
  const build = (node: StructureOrderNode, depth: number, path: ReadonlySet<string>): MoOverviewOrder => {
    const needs = new Map<string, StructureMaterialNode>();
    for (const child of children.get(node.id) ?? []) if (child.kind === "material") needs.set(child.materialRowId, child);
    const inside = new Set(path).add(node.id);
    const materials = (node.materials ?? []).map((row): MoOverviewMaterial => {
      const need = needs.get(row.materialRowId) ?? null;
      const covers: MoOverviewCover[] = [];
      for (const child of need ? (children.get(need.id) ?? []) : []) {
        if (child.kind === "supply") covers.push({ kind: "supply", node: child });
        else if (child.kind === "missing") covers.push({ kind: "missing", node: child });
        else if (child.kind === "order" && !inside.has(child.id)) covers.push({ kind: "order", order: build(child, depth + 1, inside) });
      }
      return { row, need, covers };
    });
    return { node, depth, materials };
  };
  return build(root, 0, new Set());
}

// A TO below the top that has something to unfold (never a `repeatOf`).
export const orderExpandable = (order: MoOverviewOrder): boolean =>
  order.depth > 0 && order.node.repeatOf === null && (order.node.operations.length > 0 || order.materials.length > 0);

function walk(order: MoOverviewOrder, visit: (order: MoOverviewOrder) => void): void {
  visit(order);
  for (const material of order.materials) for (const cover of material.covers) if (cover.kind === "order") walk(cover.order, visit);
}

// The node ids of the TOs that can be unfolded, down to `maxDepth` levels
// below the top (default: all of them — Fäll ut alla).
export function expandableOrderIds(root: MoOverviewOrder, maxDepth = Infinity): string[] {
  const out: string[] = [];
  walk(root, (order) => {
    if (orderExpandable(order) && order.depth <= maxDepth) out.push(order.node.id);
  });
  return out;
}

// Unfolded when the overview opens: the first level below the top.
export const DEFAULT_OPEN_DEPTH = 1;

// --- Texts ------------------------------------------------------------------

const hours = (value: number) => value.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
const withUnit = (value: number, unit: string | null) => `${formatQuantity(value)}${unit ? ` ${unit}` : ""}`;

// The row's numbers as the TO card shows them (the row's own unit).
export function materialQuantities(row: StructureOrderMaterial): { planned: string; consumed: string; remaining: string; unit: string; done: boolean } {
  const shown = (base: number) => formatQuantity(toUnitQuantity(base, row.unitFactor));
  return {
    planned: shown(row.quantityPlanned),
    consumed: shown(row.quantityConsumed),
    remaining: shown(row.remaining),
    unit: row.displayUnit ?? row.unit ?? "",
    done: row.remaining <= 0,
  };
}

export type OperationTone = "done" | "running" | "waiting";

// Klar / Lego · N dagar / Pågår / Väntar.
export function operationStatus(op: Pick<StructureOperation, "status" | "started" | "subcontract" | "subcontractDays">): { text: string; tone: OperationTone } {
  if (op.status === "done") return { text: "Klar", tone: "done" };
  const tone: OperationTone = op.started ? "running" : "waiting";
  if (op.subcontract) return { text: op.subcontractDays === null ? "Lego" : `Lego · ${op.subcontractDays} ${op.subcontractDays === 1 ? "dag" : "dagar"}`, tone };
  return op.started ? { text: "Pågår", tone } : { text: "Väntar", tone };
}

// Tid kvar and the planned day(s) of an operation that is not done. `open`:
// the TO is in the plan (Frisläppt/Pågår) — only then is a missing day said.
export function operationPlan(op: StructureOperation, today: string, open: boolean): string[] {
  if (op.status === "done") return [];
  const out: string[] = [];
  if (!op.subcontract) out.push(`${hours(op.remainingHours)} h kvar`);
  if (op.plannedStartDate) out.push(dateRange(op.plannedStartDate, op.plannedEndDate, today));
  else if (open && !op.subcontract) out.push("ej planerad");
  return out;
}

export interface CoverText {
  label: string;
  parts: string[];
  // "2 dagar för sent" — said in the warning colour.
  late: string | null;
}

// "Lager · 8 st", "IO-88 · 8 st · Plåtgrossisten AB · Bekräftad · inleverans
// 2 dec", "Saknas · 4 st". `unit` is the material's base unit.
export function supplyText(node: StructureSupplyNode | StructureMissingNode, unit: string | null, today: string): CoverText {
  if (node.kind === "missing") return { label: "Saknas", parts: [withUnit(node.quantity, unit)], late: null };
  if (node.supply === "stock") return { label: "Lager", parts: [withUnit(node.quantity, unit)], late: null };
  const status = node.documentStatus ? (PURCHASE_ORDER_STATUS_PILL as Record<string, { label: string } | undefined>)[node.documentStatus]?.label : undefined;
  const parts = [withUnit(node.quantity, unit)];
  if (node.partner) parts.push(node.partner);
  if (status) parts.push(status);
  else if (node.isDraft) parts.push("Utkast");
  parts.push(node.undated || node.readyDate === null ? "saknar datum" : `inleverans ${outlookDate(node.readyDate, today)}`);
  return { label: node.documentNumber ?? "–", parts, late: node.late ? daysLateText(node.daysLate) : null };
}

// A halvfabrikat-TO's line under the material it covers: "4 st · planerad
// 1–3 dec · klar 4 dec · färdigt 3 dec" (the Strukturvy's words).
export function subOrderText(node: StructureOrderNode, unit: string | null, today: string): CoverText {
  const parts = [withUnit(node.link?.quantity ?? node.remainingQuantity, unit)];
  const late = node.link?.late ? daysLateText(node.link.daysLate) : node.link?.undated ? "saknar färdigdatum" : null;
  if (node.repeatOf !== null) return { label: node.orderNumber, parts: [...parts, "visas ovan"], late };
  parts.push(...orderPlanParts(node, today));
  if (node.dueDate) parts.push(`färdigt ${outlookDate(node.dueDate, today)}`);
  else if (!node.link?.undated) parts.push("saknar färdigdatum");
  return { label: node.orderNumber, parts, late };
}

// "planerad 1–3 dec" (+ "klar 4 dec" when a lego ends later) / "ej planerad"
// / the status of a TO that is not in the plan ("klar", "planerad" …).
function orderPlanParts(node: StructureOrderNode, today: string): string[] {
  const status = orderStatusNote(node.orderStatus);
  if (status) return [status];
  if (!node.plannedStartDate) return ["ej planerad"];
  const out = [`planerad ${dateRange(node.plannedStartDate, node.plannedEndDate, today)}`];
  const lastDay = node.plannedEndDate ?? node.plannedStartDate;
  if (node.plannedFinish && node.plannedFinish !== lastDay) out.push(`klar ${outlookDate(node.plannedFinish, today)}`);
  return out;
}

// The header's Planerad: "1–3 dec · klar 4 dec", "Ej planerad", or "—" for a
// TO that is not in the plan (its status pill says why).
export function plannedFact(node: StructureOrderNode, today: string): string {
  if (orderStatusNote(node.orderStatus)) return "—";
  if (!node.plannedStartDate) return "Ej planerad";
  return orderPlanParts(node, today).join(" · ").replace(/^planerad /, "");
}

// Går till: the overview a row leads to — the kundorder's or the parent
// TO's; a negative stock balance has none.
export function goesToTarget(g: Pick<CoverageGoesTo, "kind" | "documentId">): OverviewTarget | null {
  if (g.documentId === null || g.kind === "stock") return null;
  return { kind: g.kind === "sales_order" ? "sales_order" : "manufacturing_order", id: g.documentId };
}
