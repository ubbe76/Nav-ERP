import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPEN_DEPTH,
  buildMoOverview,
  expandableOrderIds,
  goesToTarget,
  materialQuantities,
  operationPlan,
  operationStatus,
  orderExpandable,
  plannedFact,
  subOrderText,
  supplyText,
} from "../../web/lib/moOverviewTree.js";
import type { StructureNode, StructureOperation, StructureOrderMaterial } from "../../web/lib/types.js";

// Tillverkningsorderöversikten: the pure parts (apps/web/lib/moOverviewTree.ts)
// — the flat structure response as a tree of TOs with all their material
// rows, and the texts. The tree itself is the API's (structure.route.test.ts).

const TODAY = "2026-11-26";

type OrderNode = Extract<StructureNode, { kind: "order" }>;

function op(partial: Partial<StructureOperation> = {}): StructureOperation {
  return {
    moOperationId: "op1",
    sequenceNo: 10,
    description: "Skär",
    workCenterId: "wc1",
    workCenterCode: "110",
    workCenterName: "Laser",
    status: "pending",
    subcontract: false,
    subcontractDays: null,
    started: false,
    remainingHours: 2.5,
    planLocked: false,
    plannedStartDate: null,
    plannedEndDate: null,
    days: [],
    ...partial,
  };
}

function order(id: string, partial: Partial<OrderNode> = {}): OrderNode {
  return {
    kind: "order",
    id,
    parentId: null,
    level: 0,
    manufacturingOrderId: `mo-${id}`,
    orderNumber: `TO-${id}`,
    orderStatus: "released",
    articleId: "a1",
    articleNumber: "1001",
    articleName: "Bänk",
    remainingQuantity: 4,
    dueDate: "2026-12-03",
    plannedStartDate: "2026-12-01",
    plannedEndDate: "2026-12-03",
    plannedFinish: "2026-12-03",
    late: false,
    componentLate: false,
    link: null,
    repeatOf: null,
    lockedOperations: 0,
    operations: [op()],
    materials: [],
    ...partial,
  };
}

function material(rowId: string, partial: Partial<StructureOrderMaterial> = {}): StructureOrderMaterial {
  return {
    materialRowId: rowId,
    articleId: `art-${rowId}`,
    articleNumber: `20${rowId}`,
    articleName: "Plåt",
    articleType: "purchased",
    moOperationId: null,
    sequenceNo: null,
    quantityPlanned: 8,
    quantityConsumed: 2,
    remaining: 6,
    unit: "st",
    displayUnit: "st",
    unitFactor: null,
    ...partial,
  };
}

const need = (id: string, parentId: string, rowId: string): StructureNode => ({
  kind: "material",
  id,
  parentId,
  level: 1,
  materialRowId: rowId,
  articleId: `art-${rowId}`,
  articleNumber: `20${rowId}`,
  articleName: "Plåt",
  articleType: "purchased",
  needDate: "2026-12-01",
  quantity: 6,
  uncovered: 0,
  fromStockOnly: false,
});

const link = { quantity: 4, needDate: "2026-12-01", late: false, undated: false, daysLate: 0, exclusive: true };

// TO-r: row A (stock + IO + missing), row B (sub-TO s1 → row D → sub-TO s2;
// and s1 again as a repeat under row C), row E fully withdrawn.
const nodes: StructureNode[] = [
  order("r", { materials: [material("A"), material("B", { articleType: "manufactured" }), material("C", { articleType: "manufactured" }), material("E", { quantityConsumed: 8, remaining: 0 })] }),
  need("mat:A", "r", "A"),
  { kind: "supply", id: "sA1", parentId: "mat:A", level: 2, supply: "stock", documentId: null, documentNumber: null, quantity: 2, readyDate: null, late: false, undated: false, daysLate: 0, isDraft: false },
  { kind: "supply", id: "sA2", parentId: "mat:A", level: 2, supply: "purchase_order", documentId: "po1", documentNumber: "IO-88", quantity: 3, readyDate: "2026-12-02", late: true, undated: false, daysLate: 1, isDraft: false, documentStatus: "confirmed", partner: "Plåt AB" },
  { kind: "missing", id: "mA", parentId: "mat:A", level: 2, quantity: 1, manufacturable: false },
  need("mat:B", "r", "B"),
  order("s1", { parentId: "mat:B", level: 2, link, materials: [material("D", { articleType: "manufactured" })] }),
  need("mat:D", "s1", "D"),
  order("s2", { parentId: "mat:D", level: 4, link, materials: [] }),
  need("mat:C", "r", "C"),
  order("s1b", { parentId: "mat:C", level: 2, link, repeatOf: "s1", operations: [], materials: undefined }),
];

describe("buildMoOverview", () => {
  const root = buildMoOverview(nodes)!;

  it("keeps every material row in the card's order and pairs the open needs", () => {
    expect(root.node.orderNumber).toBe("TO-r");
    expect(root.materials.map((m) => m.row.materialRowId)).toEqual(["A", "B", "C", "E"]);
    expect(root.materials.map((m) => m.need?.id ?? null)).toEqual(["mat:A", "mat:B", "mat:C", null]);
    expect(root.materials[3]!.covers).toEqual([]);
  });

  it("lists what covers a row: stock, inköpsorder, missing, a sub-TO", () => {
    expect(root.materials[0]!.covers.map((c) => c.kind)).toEqual(["supply", "supply", "missing"]);
    const sub = root.materials[1]!.covers[0]!;
    expect(sub.kind).toBe("order");
    if (sub.kind !== "order") return;
    expect(sub.order.depth).toBe(1);
    expect(sub.order.materials[0]!.covers.map((c) => (c.kind === "order" ? [c.order.node.id, c.order.depth] : null))).toEqual([["s2", 2]]);
  });

  it("a repeatOf TO is a leaf that cannot be unfolded", () => {
    const repeat = root.materials[2]!.covers[0]!;
    expect(repeat.kind === "order" && repeat.order.materials).toEqual([]);
    expect(repeat.kind === "order" && orderExpandable(repeat.order)).toBe(false);
    expect(repeat.kind === "order" && subOrderText(repeat.order.node, "st", TODAY).parts).toEqual(["4 st", "visas ovan"]);
  });

  it("unfolds the first level by default and everything with Fäll ut alla", () => {
    expect(orderExpandable(root)).toBe(false);
    expect(expandableOrderIds(root, DEFAULT_OPEN_DEPTH)).toEqual(["s1"]);
    expect(expandableOrderIds(root)).toEqual(["s1", "s2"]);
  });

  it("returns null without a TO at the top and survives a closed TO without needs", () => {
    expect(buildMoOverview([])).toBeNull();
    const closed = buildMoOverview([order("c", { orderStatus: "closed", materials: [material("A")] })])!;
    expect(closed.materials).toHaveLength(1);
    expect(closed.materials[0]!.need).toBeNull();
    expect(expandableOrderIds(closed)).toEqual([]);
  });
});

describe("texts", () => {
  it("shows a material row in the card's unit", () => {
    expect(materialQuantities(material("A"))).toEqual({ planned: "8", consumed: "2", remaining: "6", unit: "st", done: false });
    const kg = materialQuantities(material("K", { quantityPlanned: 4, quantityConsumed: 4, remaining: 0, unit: "st", displayUnit: "kg", unitFactor: 0.5 }));
    expect(kg.unit).toBe("kg");
    expect(kg.done).toBe(true);
    expect(kg.planned).not.toBe("4");
    expect(materialQuantities(material("N", { unit: "st", displayUnit: null })).unit).toBe("st");
  });

  it("names an operation's status", () => {
    expect(operationStatus(op({ status: "done" }))).toEqual({ text: "Klar", tone: "done" });
    expect(operationStatus(op({ started: true }))).toEqual({ text: "Pågår", tone: "running" });
    expect(operationStatus(op())).toEqual({ text: "Väntar", tone: "waiting" });
    expect(operationStatus(op({ subcontract: true, subcontractDays: 5 })).text).toBe("Lego · 5 dagar");
    expect(operationStatus(op({ subcontract: true, subcontractDays: 1 })).text).toBe("Lego · 1 dag");
    expect(operationStatus(op({ subcontract: true })).text).toBe("Lego");
  });

  it("says the time left and the planned days of an operation", () => {
    expect(operationPlan(op({ status: "done" }), TODAY, true)).toEqual([]);
    expect(operationPlan(op({ plannedStartDate: "2026-12-01", plannedEndDate: "2026-12-03" }), TODAY, true)).toEqual(["2,5 h kvar", "1–3 dec"]);
    expect(operationPlan(op(), TODAY, true)).toEqual(["2,5 h kvar", "ej planerad"]);
    // A TO that is not in the plan has no days to miss.
    expect(operationPlan(op(), TODAY, false)).toEqual(["2,5 h kvar"]);
    expect(operationPlan(op({ subcontract: true }), TODAY, true)).toEqual([]);
  });

  it("describes stock, an inköpsorder and what is missing", () => {
    const root = buildMoOverview(nodes)!;
    const texts = root.materials[0]!.covers.map((c) => (c.kind === "order" ? null : supplyText(c.node, "st", TODAY)));
    expect(texts).toEqual([
      { label: "Lager", parts: ["2 st"], late: null },
      { label: "IO-88", parts: ["3 st", "Plåt AB", "Bekräftad", "inleverans 2 dec"], late: "1 dag för sent" },
      { label: "Saknas", parts: ["1 st"], late: null },
    ]);
  });

  it("describes a halvfabrikat-TO and the header's Planerad", () => {
    const node = order("x", { link: { ...link, late: true, daysLate: 2 }, plannedFinish: "2026-12-07" });
    expect(subOrderText(node, "st", TODAY)).toEqual({ label: "TO-x", parts: ["4 st", "planerad 1–3 dec", "klar 7 dec", "färdigt 3 dec"], late: "2 dagar för sent" });
    expect(plannedFact(node, TODAY)).toBe("1–3 dec · klar 7 dec");
    expect(plannedFact(order("y", { plannedStartDate: null, plannedEndDate: null, plannedFinish: null }), TODAY)).toBe("Ej planerad");
    expect(plannedFact(order("z", { orderStatus: "done" }), TODAY)).toBe("—");
    expect(subOrderText(order("z", { orderStatus: "done", link }), null, TODAY).parts).toEqual(["4", "klar", "färdigt 3 dec"]);
  });

  it("leads Går till to the kundorder's or the parent TO's overview", () => {
    expect(goesToTarget({ kind: "sales_order", documentId: "so1" })).toEqual({ kind: "sales_order", id: "so1" });
    expect(goesToTarget({ kind: "mo_material", documentId: "mo1" })).toEqual({ kind: "manufacturing_order", id: "mo1" });
    expect(goesToTarget({ kind: "stock", documentId: null })).toBeNull();
  });
});
