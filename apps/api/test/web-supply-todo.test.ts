import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// The web's own files (the web cannot import @navet/shared).
import { SUPPLY_TODO_EMPTY, supplyTodo } from "../../web/lib/supplyTodo.js";
import { purchaseDetail } from "../../web/lib/structureTree.js";
import type { OutlookRow, StructureNode, StructureResult } from "../../web/lib/types.js";

// Försörjning (KO → TO → inköp etapp 6): the kundorder's Att göra, read off
// the Strukturvy's answer — every flag is the API's, the list collects them
// per document — and where the card and the view offer it.

const source = (path: string) => readFileSync(fileURLToPath(new URL(`../../web/${path}`, import.meta.url)), "utf8");
const TODAY = "2026-12-02";

type OrderNode = Extract<StructureNode, { kind: "order" }>;
type SupplyNode = Extract<StructureNode, { kind: "supply" }>;

const salesRow = (id: string, articleNumber: string): StructureNode => ({
  kind: "sales_row",
  id: `row:${id}`,
  parentId: null,
  level: 0,
  row: { salesOrderRowId: id, articleNumber, articleName: "Diskbänk" } as OutlookRow,
  orderNumber: "KO-1234",
  customerName: "Kund AB",
});
const order = (id: string, parentId: string, level: number, over: Partial<OrderNode> = {}): OrderNode => ({
  kind: "order",
  id: `mo:${id}`,
  parentId,
  level,
  manufacturingOrderId: id,
  orderNumber: `TO-${id}`,
  orderStatus: "released",
  articleId: `a-${id}`,
  articleNumber: `ART-${id}`,
  articleName: `Artikel ${id}`,
  remainingQuantity: 4,
  dueDate: "2026-12-04",
  plannedStartDate: "2026-12-01",
  plannedEndDate: "2026-12-03",
  plannedFinish: "2026-12-03",
  late: false,
  componentLate: false,
  link: null,
  repeatOf: null,
  lockedOperations: 0,
  operations: [],
  ...over,
});
const material = (id: string, parentId: string, level: number, articleNumber: string): StructureNode => ({
  kind: "material",
  id,
  parentId,
  level,
  materialRowId: id,
  articleId: `a-${id}`,
  articleNumber,
  articleName: `Material ${articleNumber}`,
  articleType: "purchased",
  needDate: "2026-12-01",
  quantity: 6,
  uncovered: 0,
  fromStockOnly: false,
});
const purchase = (parentId: string, index: number, over: Partial<SupplyNode> = {}): SupplyNode => ({
  kind: "supply",
  id: `${parentId}/po:${index}`,
  parentId,
  level: 0,
  supply: "purchase_order",
  documentId: "io88",
  documentNumber: "IO-88",
  quantity: 6,
  readyDate: "2026-12-05",
  late: false,
  undated: false,
  daysLate: 0,
  isDraft: false,
  documentStatus: "confirmed",
  partner: "Plåtgrossisten AB",
  ...over,
});
const missing = (parentId: string, quantity: number): StructureNode => ({ kind: "missing", id: `${parentId}/missing`, parentId, level: 0, quantity, manufacturable: false });

function result(nodes: StructureNode[]): StructureResult {
  return {
    today: TODAY,
    root: { kind: "sales_order", salesOrderId: "ko", orderNumber: "KO-1234", customerName: "Kund AB", outlook: {} as never },
    nodes,
    goesTo: [],
    axis: { from: TODAY, to: TODAY, days: [] },
    truncated: { depth: false, nodes: false, cycle: [] },
    totals: { orders: 0, lateOrders: 0, componentLate: 0, lockedOperations: 0, missing: 0 },
  } as StructureResult;
}

describe("Att göra", () => {
  const nodes: StructureNode[] = [
    salesRow("r1", "1001"),
    order("P", "row:r1", 1, { link: { quantity: 4, needDate: "2026-12-01", late: true, undated: false, daysLate: 2, exclusive: true } }),
    material("mat:pl", "mo:P", 2, "50-2003"),
    purchase("mat:pl", 0, { late: true, daysLate: 3, readyDate: "2026-12-07" }),
    material("mat:g", "mo:P", 2, "70-500"),
    missing("mat:g", 40),
    material("mat:h", "mo:P", 2, "2210"),
    order("H", "mat:h", 3, { late: true, plannedFinish: "2026-12-06", dueDate: "2026-12-04" }),
    material("mat:sk", "mo:H", 4, "80-1"),
    purchase("mat:sk", 0, { documentId: "io90", documentNumber: "IO-90", isDraft: true, documentStatus: "draft", partner: "Skruv AB", readyDate: null, undated: true }),
    salesRow("r2", "60-110"),
    missing("row:r2", 3),
    purchase("row:r2", 1, { documentId: "io88" }),
  ];

  it("collects the flags worst first: rows not covered, a TO's missing material, late TOs, late and undated IOs, Utkast", () => {
    expect(supplyTodo(result(nodes)).map((t) => [t.key, t.tone, t.text])).toEqual([
      ["rows", "delayed", "Saknar täckning: 60-110 (3 st)"],
      ["mo-missing:P", "delayed", "TO-P (ART-P) saknar material: 70-500 (40 st)"],
      ["mo-late:P", "delayed", "TO-P (ART-P) blir klar 2 dagar för sent för behovet"],
      ["mo-late:H", "delayed", "TO-H (ART-H) planerad klar 6 dec efter färdigdatumet 4 dec"],
      ["po-late:io88", "delayed", "IO-88 (Plåtgrossisten AB) kommer 7 dec — 3 dagar för sent för behovet (50-2003)"],
      ["po-undated:io90", "attention", "IO-90 (Skruv AB) saknar leveransdatum"],
      ["po-draft:io90", "attention", "IO-90 (Skruv AB) är inte skickad"],
    ]);
  });

  it("each item offers its action; Maila only on the Utkast item", () => {
    const actions = Object.fromEntries(supplyTodo(result(nodes)).map((t) => [t.key, t.action]));
    expect(actions.rows).toEqual({ kind: "supply" });
    expect(actions["mo-missing:P"]).toEqual({ kind: "mo_supply", manufacturingOrderId: "P", orderNumber: "TO-P" });
    expect(actions["mo-late:H"]).toEqual({ kind: "replan", manufacturingOrderId: "H", orderNumber: "TO-H" });
    expect(actions["po-late:io88"]).toEqual({ kind: "purchase", purchaseOrderId: "io88", orderNumber: "IO-88", mail: false });
    expect(actions["po-undated:io90"]).toMatchObject({ mail: false });
    expect(actions["po-draft:io90"]).toMatchObject({ kind: "purchase", mail: true });
  });

  it("a repeated TO, a done TO and a TO root say nothing; an order with everything in time is empty", () => {
    const quiet: StructureNode[] = [
      salesRow("r1", "1001"),
      order("P", "row:r1", 1, { late: true, repeatOf: "mo:P" }),
      order("Q", "row:r1", 1, { late: true, orderStatus: "done" }),
      purchase("row:r1", 0),
    ];
    expect(supplyTodo(result(quiet))).toEqual([]);
    expect(supplyTodo({ ...result(nodes), root: { kind: "manufacturing_order", manufacturingOrderId: "P", orderNumber: "TO-P" } })).toEqual([]);
    expect(SUPPLY_TODO_EMPTY).toBe("Inget att göra — allt är täckt, beställt och i tid.");
  });

  it("an inköpsorder's leaf names the supplier and the status", () => {
    expect(purchaseDetail(purchase("x", 0))).toBe("6 · Plåtgrossisten AB · Bekräftad");
    expect(purchaseDetail(purchase("x", 0, { documentStatus: undefined, partner: undefined, isDraft: true }))).toBe("6 (utkast)");
  });
});

describe("Försörjning — where it is offered", () => {
  it("the kundorder card has the tab for an order that can still be supplied, read only once it is shown", () => {
    const page = source("components/sales/SalesOrderCardPage.tsx");
    expect(page).toContain('...(kind === "order" && (order.status === "confirmed" || order.status === "in_production")');
    expect(page).toContain('[{ key: "forsorjning", label: "Försörjning", node: <SupplyTab salesOrderId={order.id} refreshKey={cardReadAt} /> }]');
    const tab = source("components/sales/SupplyTab.tsx");
    expect(tab).toContain("new IntersectionObserver(");
    expect(tab).toMatch(/\{shown && <StructureView query=\{`salesOrderId=\$\{encodeURIComponent\(salesOrderId\)\}`\} embedded refreshKey=\{refreshKey\} \/>\}/);
  });

  it("the view's actions are the existing dialogs, each behind its permission", () => {
    const view = source("components/planning/StructurePageClient.tsx");
    expect(view).toContain('const canSupply = can(["forsaljning", "tillverkning", "inkop"]);');
    expect(view).toContain('const canMail = can(["inkop"]);');
    expect(view).toMatch(/return canSupply \? \(\s*<Button[^>]*onClick=\{\(\) => setSupplyOpen\(true\)\}/);
    expect(view).toMatch(/return canWrite && node \? \(\s*<Button[^>]*onClick=\{\(\) => openMissing\(node\)\}/);
    expect(view).toMatch(/return canWrite && node && replannable\(node\) \? \(\s*<Button[^>]*onClick=\{\(\) => openReplan\(node\)\}/);
    expect(view).toContain("{a.mail && canMail && (");
  });

  it("Maila is one dialog for the supply result and Att göra", () => {
    expect(source("components/supply/SupplySections.tsx")).toContain("<PurchaseOrderMailModal");
    expect(source("components/planning/StructurePageClient.tsx")).toContain("<PurchaseOrderMailModal");
  });
});
