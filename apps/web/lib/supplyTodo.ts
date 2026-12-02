// Försörjning (KO → TO → inköp etapp 6): the kundorder's to-do list, read
// off the Strukturvy's answer for the order (GET /planning/structure
// ?salesOrderId=). Nothing is decided here — every flag is the API's (the
// pegging's late/undated/uncovered, the plan's Sen, the IO's status); the
// list only collects them per document and says what to do
// (web-supply-todo.test.ts).
import { outlookDate } from "./deliveryOutlook";
import { formatQuantity } from "./format";
import type { StructureNode, StructureResult } from "./types";

export type SupplyTodoAction =
  // Skapa det som saknas on the kundorder (its dialog).
  | { kind: "supply" }
  // Skapa det som saknas on a TO (the TO card's dialog).
  | { kind: "mo_supply"; manufacturingOrderId: string; orderNumber: string }
  // Planera om strukturen on a TO.
  | { kind: "replan"; manufacturingOrderId: string; orderNumber: string }
  // The inköpsorder — mail = still Utkast, Maila is the thing to do.
  | { kind: "purchase"; purchaseOrderId: string; orderNumber: string; mail: boolean };

export interface SupplyTodoItem {
  key: string;
  tone: "delayed" | "attention";
  text: string;
  action: SupplyTodoAction;
}

type Node = StructureNode;
type OrderNode = Extract<Node, { kind: "order" }>;
type SupplyNode = Extract<Node, { kind: "supply" }>;

const REPLAN_STATUSES = new Set(["released", "in_progress"]);
const quantity = (q: number) => `${formatQuantity(q)} st`;
const days = (n: number) => (n > 0 ? `${n} ${n === 1 ? "dag" : "dagar"} för sent` : "för sent");

// The order a node sits under (its material row's TO), or the kundorder row.
function ownerOf(byId: ReadonlyMap<string, Node>, node: Node): Node | null {
  let parent = node.parentId ? (byId.get(node.parentId) ?? null) : null;
  while (parent && parent.kind === "material") parent = parent.parentId ? (byId.get(parent.parentId) ?? null) : null;
  return parent;
}

function articleOf(byId: ReadonlyMap<string, Node>, node: Node): string {
  const parent = node.parentId ? byId.get(node.parentId) : undefined;
  if (parent?.kind === "material") return parent.articleNumber;
  if (parent?.kind === "sales_row") return parent.row.articleNumber;
  return "";
}

// What the order still needs done, worst first: what nothing covers (the
// kundorder's rows, then a TO's material), TOs that are late, inköpsordrar
// that come too late or carry no date, and Utkast not yet sent.
export function supplyTodo(result: StructureResult): SupplyTodoItem[] {
  if (result.root.kind !== "sales_order") return [];
  const { nodes, today } = result;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const items: SupplyTodoItem[] = [];

  // Nothing covers part of a kundorder row: Skapa det som saknas.
  const rowMissing = nodes.filter((n) => n.kind === "missing" && ownerOf(byId, n)?.kind === "sales_row");
  if (rowMissing.length > 0) {
    items.push({
      key: "rows",
      tone: "delayed",
      text: `Saknar täckning: ${rowMissing.map((n) => `${articleOf(byId, n)} (${quantity(n.kind === "missing" ? n.quantity : 0)})`).join(", ")}`,
      action: { kind: "supply" },
    });
  }

  // A TO's material nothing covers, per TO.
  const missingByOrder = new Map<string, { order: OrderNode; parts: string[] }>();
  for (const n of nodes) {
    if (n.kind !== "missing") continue;
    const owner = ownerOf(byId, n);
    if (owner?.kind !== "order") continue;
    const entry = missingByOrder.get(owner.manufacturingOrderId) ?? { order: owner, parts: [] };
    entry.parts.push(`${articleOf(byId, n)} (${quantity(n.quantity)})`);
    missingByOrder.set(owner.manufacturingOrderId, entry);
  }
  for (const { order, parts } of missingByOrder.values()) {
    items.push({
      key: `mo-missing:${order.manufacturingOrderId}`,
      tone: "delayed",
      text: `${order.orderNumber} (${order.articleNumber}) saknar material: ${parts.join(", ")}`,
      action: { kind: "mo_supply", manufacturingOrderId: order.manufacturingOrderId, orderNumber: order.orderNumber },
    });
  }

  // A TO that is late for what it covers, or planned past its färdigdatum.
  for (const n of nodes) {
    if (n.kind !== "order" || n.repeatOf !== null || !REPLAN_STATUSES.has(n.orderStatus)) continue;
    const forNeed = n.link?.late ? `blir klar ${days(n.link.daysLate)} för behovet` : null;
    const ownLate = n.late ? `planerad klar${n.plannedFinish ? ` ${outlookDate(n.plannedFinish, today)}` : ""} efter färdigdatumet${n.dueDate ? ` ${outlookDate(n.dueDate, today)}` : ""}` : null;
    const why = forNeed ?? ownLate;
    if (!why) continue;
    items.push({
      key: `mo-late:${n.manufacturingOrderId}`,
      tone: "delayed",
      text: `${n.orderNumber} (${n.articleNumber}) ${why}`,
      action: { kind: "replan", manufacturingOrderId: n.manufacturingOrderId, orderNumber: n.orderNumber },
    });
  }

  // The inköpsordrar, once each: late (the latest arrival, the most days),
  // without a date, still Utkast.
  const purchases = new Map<string, SupplyNode[]>();
  for (const n of nodes) {
    if (n.kind !== "supply" || n.supply !== "purchase_order" || n.documentId === null) continue;
    purchases.set(n.documentId, [...(purchases.get(n.documentId) ?? []), n]);
  }
  const named = (n: SupplyNode) => `${n.documentNumber ?? "–"}${n.partner ? ` (${n.partner})` : ""}`;
  const late: SupplyTodoItem[] = [];
  const undated: SupplyTodoItem[] = [];
  const drafts: SupplyTodoItem[] = [];
  for (const [id, list] of purchases) {
    const first = list[0]!;
    const action = (mail: boolean): SupplyTodoAction => ({ kind: "purchase", purchaseOrderId: id, orderNumber: first.documentNumber ?? "", mail });
    const isDraft = list.some((n) => n.isDraft || n.documentStatus === "draft");
    const lateOnes = list.filter((n) => n.late);
    if (lateOnes.length > 0) {
      const worst = lateOnes.reduce((a, b) => (b.daysLate > a.daysLate ? b : a));
      const what = [...new Set(lateOnes.map((n) => articleOf(byId, n)).filter(Boolean))].join(", ");
      late.push({
        key: `po-late:${id}`,
        tone: "delayed",
        text: `${named(first)} kommer${worst.readyDate ? ` ${outlookDate(worst.readyDate, today)}` : ""} — ${days(worst.daysLate)} för behovet${what ? ` (${what})` : ""}`,
        action: action(false),
      });
    } else if (list.some((n) => n.undated)) {
      undated.push({ key: `po-undated:${id}`, tone: "attention", text: `${named(first)} saknar leveransdatum`, action: action(false) });
    }
    if (isDraft) drafts.push({ key: `po-draft:${id}`, tone: "attention", text: `${named(first)} är inte skickad`, action: action(true) });
  }
  return [...items, ...late, ...undated, ...drafts];
}

export const SUPPLY_TODO_EMPTY = "Inget att göra — allt är täckt, beställt och i tid.";
