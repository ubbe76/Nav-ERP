import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROPOSAL_PAGES, pendingManufactureText } from "../../web/lib/proposals.js";
import { pageAccessFor } from "../../web/lib/pageAccess.js";
import { ALERT_KIND_CATALOG } from "../src/modules/alerts/service/alert-kinds.js";

// Inköpsförslag och Tillverkningsförslag (2026-12-12, the user: "Håll allt
// lättöverskådligt"): the old Behovsberäkning as two routines on the one
// calculation. The API side is planeringsgranskning.test.ts (8).

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("Inköpsförslag och Tillverkningsförslag", () => {
  it("each routine is in the menu where its user looks, with its page", () => {
    const nav = read("../../web/lib/moduleNav.ts");
    expect(nav).toContain(`href: "${PROPOSAL_PAGES.purchase.href}"`);
    expect(nav).toContain(`href: "${PROPOSAL_PAGES.manufacture.href}"`);
    expect(nav).not.toContain('"/tillverkning/behovsberakning"');
    expect(read(`../../web/app${PROPOSAL_PAGES.purchase.href}/page.tsx`)).toContain('area="purchase"');
    expect(read(`../../web/app${PROPOSAL_PAGES.manufacture.href}/page.tsx`)).toContain('area="manufacture"');
  });

  it("Inköpsförslag opens for Inköp and Tillverkning, Tillverkningsförslag for Tillverkning", () => {
    expect(pageAccessFor(PROPOSAL_PAGES.purchase.href)).toEqual(["inkop", "tillverkning"]);
    expect(pageAccessFor(PROPOSAL_PAGES.manufacture.href)).toEqual(["tillverkning"]);
  });

  it("the old address sends old links, favorites and tabs to Tillverkningsförslag", () => {
    const stub = read("../../web/app/tillverkning/behovsberakning/page.tsx");
    expect(stub).toContain("redirect(`/tillverkning/tillverkningsforslag");
  });

  it("the alerts open the routine of their kind", () => {
    const href = (kind: string) => ALERT_KIND_CATALOG.find((k) => k.kind === kind)!.listHref;
    expect(href("purchase_needed")).toBe(PROPOSAL_PAGES.purchase.href);
    expect(href("manufacture_needed")).toBe(PROPOSAL_PAGES.manufacture.href);
  });

  it("every read of the list carries the routine's area; Skapa förfrågan and Köp / Lego only in Inköpsförslag", () => {
    const client = read("../../web/components/planning/ProposalsPageClient.tsx");
    expect(client).toMatch(/SERVER_FILTER_KEYS = \["area",/);
    expect(client).toContain("const sp = { ...Object.fromEntries(searchParams.entries()), area };");
    expect(client).toContain("/api/v1/planning/requirements/csv?area=${area}");
    expect(client).toContain('{canInkop && area === "purchase" && (');
    expect(client).toMatch(/\{area === "purchase" && \(\s*<ListFilterSelect param="kind"/);
  });

  it("Inköpsförslag says how many tillverkningsförslag wait", () => {
    expect(pendingManufactureText(1)).toBe(
      "1 tillverkningsförslag är inte skapat än. Materialet till det finns redan med här — skapa tillverkningsordern först."
    );
    expect(pendingManufactureText(3)).toBe(
      "3 tillverkningsförslag är inte skapade än. Materialet till dem finns redan med här — skapa tillverkningsordrarna först."
    );
  });

  it("the manual has both sections, under the anchors the pages' help links use", () => {
    expect(read("../../../docs/manual/inkop.md")).toMatch(/^## Inköpsförslag$/m);
    expect(read("../../../docs/manual/tillverkning.md")).toMatch(/^## Tillverkningsförslag$/m);
    expect([PROPOSAL_PAGES.purchase.helpChapter, PROPOSAL_PAGES.purchase.helpAnchor]).toEqual(["inkop", "inkopsforslag"]);
    expect([PROPOSAL_PAGES.manufacture.helpChapter, PROPOSAL_PAGES.manufacture.helpAnchor]).toEqual(["tillverkning", "tillverkningsforslag"]);
  });
});
