import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MOBILE_MO_ROOT,
  OPEN_MO_STATUSES,
  coverageOfMaterial,
  hasWorkableOperation,
  materialCoverageLines,
  mobileMoListAddress,
  mobileMoListPath,
  mobileReportHref,
  mobileStampHref,
  operationState,
  operationsDoneText,
  plannedDaysText,
} from "../../web/lib/mobileManufacturingOrder";
import type { CoverageAllocation, CoverageMaterial } from "../../web/lib/types";
import { listManufacturingOrdersQuerySchema } from "@navet/shared";

// Tillverkningsorder in the mobile part (the user 2026-12-09: "Man får ingen
// bra översikt som det är nu") — an overview with Rapportera, and a scanned
// TO opens the card. The list's query, the card's words, its buttons.

const UUID = "11111111-1111-4111-8111-111111111111";
const OP = "22222222-2222-4222-8222-222222222222";

describe("the list", () => {
  it("Öppna asks for the open statuses, earliest Färdigdatum first; Alla for everything", () => {
    const open = new URL(mobileMoListPath("open", "", 0), "http://x");
    expect(open.pathname).toBe("/api/v1/manufacturing-orders");
    expect(open.searchParams.get("status")).toBe("planned,released,in_progress");
    expect(open.searchParams.get("sort")).toBe("dueDate");
    const all = new URL(mobileMoListPath("all", "TO-12", 40), "http://x");
    expect(all.searchParams.get("status")).toBeNull();
    expect(all.searchParams.get("sort")).toBeNull();
    expect(all.searchParams.get("search")).toBe("TO-12");
    expect(all.searchParams.get("offset")).toBe("40");
  });

  it("the query is one the API accepts", () => {
    for (const view of ["open", "all"] as const) {
      const query = Object.fromEntries(new URL(mobileMoListPath(view, "svets", 20), "http://x").searchParams);
      expect(listManufacturingOrdersQuerySchema.safeParse(query).success).toBe(true);
    }
  });

  it("Öppna is everything the desktop list counts as not finished", () => {
    expect([...OPEN_MO_STATUSES].sort()).toEqual(["in_progress", "planned", "released"]);
  });

  it("the address keeps the view and the search", () => {
    expect(mobileMoListAddress("open", "")).toBe(MOBILE_MO_ROOT);
    expect(mobileMoListAddress("all", "TO-1")).toBe(`${MOBILE_MO_ROOT}?visa=alla&search=TO-1`);
  });
});

describe("the card", () => {
  it("Rapportera and Stämpla only for a released or started order with an operation to work on", () => {
    const pending = { status: "pending" as const, workCenterType: "machine" as const };
    const lego = { status: "pending" as const, workCenterType: "subcontract" as const };
    const done = { status: "done" as const, workCenterType: "machine" as const };
    expect(hasWorkableOperation("released", [done, pending])).toBe(true);
    expect(hasWorkableOperation("in_progress", [pending])).toBe(true);
    // Lego is bought via IO, never stamped or reported here.
    expect(hasWorkableOperation("in_progress", [done, lego])).toBe(false);
    for (const status of ["planned", "done", "closed", "cancelled"] as const) {
      expect(hasWorkableOperation(status, [pending])).toBe(false);
    }
  });

  it("the buttons go to the mobile routines on this order", () => {
    expect(mobileReportHref(UUID)).toBe(`/mobil/rapportera?to=${UUID}`);
    expect(mobileReportHref(UUID, OP)).toBe(`/mobil/rapportera?to=${UUID}&op=${OP}`);
    expect(mobileStampHref(UUID)).toBe(`/mobil/stampla?starta=1&to=${UUID}`);
  });

  it("an operation is Klar, Påbörjad when anything is reported, otherwise Väntar", () => {
    const base = { status: "pending" as const, quantityCompleted: null, quantityScrapped: "0", actualTime: null };
    expect(operationState(base)).toBe("waiting");
    expect(operationState({ ...base, quantityCompleted: "3" })).toBe("started");
    expect(operationState({ ...base, quantityScrapped: "1" })).toBe("started");
    expect(operationState({ ...base, actualTime: "45" })).toBe("started");
    expect(operationState({ ...base, status: "done" })).toBe("done");
    expect(operationsDoneText([{ status: "done" }, { status: "pending" }, { status: "done" }])).toBe("2 av 3 klara");
  });

  it("planned days read as one day or a span", () => {
    expect(plannedDaysText(null, null)).toBeNull();
    expect(plannedDaysText("2026-12-10", "2026-12-10")).toBe("2026-12-10");
    expect(plannedDaysText("2026-12-10", "2026-12-12")).toBe("2026-12-10 – 2026-12-12");
    expect(plannedDaysText("2026-12-10", null)).toBe("2026-12-10");
  });
});

describe("the material's coverage", () => {
  const allocation = (a: Partial<CoverageAllocation>): CoverageAllocation => ({
    kind: "stock",
    documentId: null,
    documentNumber: null,
    quantity: 0,
    readyDate: null,
    late: false,
    undated: false,
    daysLate: 0,
    isDraft: false,
    ...a,
  });
  const material = (allocations: CoverageAllocation[], uncovered = 0): CoverageMaterial => ({
    rowId: `mat:${UUID}`,
    kind: "mo_material",
    articleId: UUID,
    articleNumber: "100",
    articleName: "Plåt",
    articleType: "purchased",
    needDate: "2026-12-10",
    quantity: 10,
    allocations,
    uncovered,
  });
  const kg = (q: number) => `${q} kg`;

  it("finds the row's entry", () => {
    const m = material([]);
    expect(coverageOfMaterial([m], { id: UUID })).toBe(m);
    expect(coverageOfMaterial([m], { id: OP })).toBeNull();
    expect(coverageOfMaterial(undefined, { id: UUID })).toBeNull();
  });

  it("one source without its quantity; several with theirs, Saknas last and late", () => {
    expect(materialCoverageLines(material([allocation({ quantity: 10 })]), kg)).toEqual([{ text: "Lager", late: false, href: null }]);
    const lines = materialCoverageLines(
      material(
        [
          allocation({ quantity: 4 }),
          allocation({ kind: "purchase_order", documentId: OP, documentNumber: "IO-1001", quantity: 3, readyDate: "2026-12-12", late: true, daysLate: 2 }),
        ],
        3,
      ),
      kg,
    );
    expect(lines).toEqual([
      { text: "Lager · 4 kg", late: false, href: null },
      { text: "IO-1001 · 2026-12-12 · 3 kg · 2 dagar för sent", late: true, href: `/mobil/inkopsorder/${OP}` },
      { text: "Saknas 3 kg", late: true, href: null },
    ]);
  });

  it("an undated or draft source says so, and a TO links to its mobile card", () => {
    const [line] = materialCoverageLines(
      material([allocation({ kind: "manufacturing_order", documentId: OP, documentNumber: "TO-2001", undated: true, late: true, isDraft: true })]),
      kg,
    );
    expect(line).toEqual({ text: "TO-2001 · saknar datum (utkast)", late: true, href: `${MOBILE_MO_ROOT}/${OP}` });
  });
});

describe("the screens", () => {
  const web = (path: string) => readFileSync(new URL(`../../web/${path}`, import.meta.url), "utf8");

  it("the start has the tile, and the kundorder and the article link to the TO", () => {
    expect(web("components/mobile/MobileStart.tsx")).toMatch(/href: "\/mobil\/tillverkningsorder", label: "Tillverkningsorder"/);
    expect(web("components/mobile/salesorder/MobileSalesOrderCard.tsx")).toMatch(/href=\{`\/mobil\/tillverkningsorder\/\$\{mo\.id\}`\}/);
    expect(web("components/mobile/article/MobileArticleCard.tsx")).toMatch(/"manufacturing_order"\) return `\/mobil\/tillverkningsorder\//);
  });

  // The overview only (the user's choice): no status actions or writes from
  // the card — it reads, and its buttons go to Rapportera and Stämpla.
  it("the card never writes", () => {
    const card = web("components/mobile/manufacturing/MobileManufacturingOrderCard.tsx");
    expect(card).not.toMatch(/apiFetch|method:/);
  });

  it("Stämpla takes the order from the address and shows only its operations", () => {
    expect(web("app/mobil/stampla/page.tsx")).toMatch(/kind: "start" as const, to: searchParams\.to \?\? null/);
    expect(web("components/mobile/stamp/MobileStamp.tsx")).toMatch(/rows\.filter\(\(r\) => r\.manufacturingOrderId === onlyOrder\)/);
  });
});
