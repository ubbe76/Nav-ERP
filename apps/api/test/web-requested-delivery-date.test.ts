import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { promisedFollowsRequested, rowPromisedFollowsRequested } from "@navet/shared";
import {
  deliveryDateFollowsRequested,
  deliveryDateQuestion,
  deliveryTouchedAfter,
  followedDeliveryDate,
  rowFollowedDeliveryDate,
} from "../../web/lib/requestedDeliveryDate.js";

// Önskat leveransdatum (leveranstid mot kundens datum, etapp 3, the user's
// choice 2026-12-12): Leveransdatum follows the customer's wish until another
// date is chosen — the server's rule for new orders and rows, and the web's
// for its forms (a PATCH never follows by itself).

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("promisedFollowsRequested (server, new orders and rows)", () => {
  it("a missing Leveransdatum takes the wish", () => {
    expect(promisedFollowsRequested({ requestedDeliveryDate: "2027-01-15" })).toEqual({
      requestedDeliveryDate: "2027-01-15",
      expectedDeliveryDate: "2027-01-15",
    });
    expect(promisedFollowsRequested({ expectedDeliveryDate: null, requestedDeliveryDate: "2027-01-15" }).expectedDeliveryDate).toBe("2027-01-15");
  });
  it("a given Leveransdatum, or no wish, is left alone", () => {
    const both = { expectedDeliveryDate: "2027-01-20", requestedDeliveryDate: "2027-01-15" };
    expect(promisedFollowsRequested(both)).toBe(both);
    const none = { expectedDeliveryDate: null, requestedDeliveryDate: null };
    expect(promisedFollowsRequested(none)).toBe(none);
  });
});

describe("rowPromisedFollowsRequested (server, a new row)", () => {
  const row = (requested: string): { expectedDeliveryDate?: string | null; requestedDeliveryDate: string } => ({ requestedDeliveryDate: requested });
  it("a row's own wish moves its Leveransdatum; the order's wish repeated does not", () => {
    expect(rowPromisedFollowsRequested(row("2027-01-20"), "2027-01-15").expectedDeliveryDate).toBe("2027-01-20");
    // An API client sending the order's wish on every row: the row follows
    // the order's Leveransdatum (null), never overrides it.
    expect(rowPromisedFollowsRequested(row("2027-01-15"), "2027-01-15").expectedDeliveryDate).toBeUndefined();
    expect(rowPromisedFollowsRequested(row("2027-01-15"), null).expectedDeliveryDate).toBe("2027-01-15");
  });
});

describe("the web's forms", () => {
  it("a row follows its own wish, not the order's repeated", () => {
    expect(rowFollowedDeliveryDate("2027-01-20", "2027-01-15")).toBe("2027-01-20");
    expect(rowFollowedDeliveryDate("2027-01-15", "2027-01-15")).toBe("");
    expect(rowFollowedDeliveryDate("2027-01-15", null)).toBe("2027-01-15");
    expect(rowFollowedDeliveryDate("", "2027-01-15")).toBe("");
  });
  it("emptying Leveransdatum while there is a wish makes it follow again; without a wish it stays empty", () => {
    expect(deliveryTouchedAfter("", "2027-01-15")).toBe(false);
    expect(deliveryTouchedAfter("", "")).toBe(true);
    expect(deliveryTouchedAfter("2027-01-18", "2027-01-15")).toBe(true);
  });
  it("an untouched Leveransdatum shows the wish, else the customer's suggestion", () => {
    expect(followedDeliveryDate("2027-01-15", "2026-12-18")).toBe("2027-01-15");
    expect(followedDeliveryDate("", "2026-12-18")).toBe("2026-12-18");
    expect(followedDeliveryDate("", null)).toBe("");
    expect(followedDeliveryDate("", undefined)).toBe("");
  });
  it("a saved Leveransdatum follows the wish while equal to it or empty", () => {
    expect(deliveryDateFollowsRequested({ expectedDeliveryDate: "2027-01-15", requestedDeliveryDate: "2027-01-15" })).toBe(true);
    expect(deliveryDateFollowsRequested({ expectedDeliveryDate: null, requestedDeliveryDate: "2027-01-15" })).toBe(true);
    expect(deliveryDateFollowsRequested({ expectedDeliveryDate: null, requestedDeliveryDate: null })).toBe(true);
    // Använd 18 jan chose another date: no longer following.
    expect(deliveryDateFollowsRequested({ expectedDeliveryDate: "2027-01-18", requestedDeliveryDate: "2027-01-15" })).toBe(false);
    // An order from before 0250: a Leveransdatum and no wish.
    expect(deliveryDateFollowsRequested({ expectedDeliveryDate: "2027-01-18", requestedDeliveryDate: null })).toBe(false);
  });
  it("the card's question names both dates and what Avbryt does", () => {
    expect(deliveryDateQuestion("2026-12-23", "2027-01-08")).toBe(
      "Orderns leveransdatum är 2026-12-23. Ska det också ändras till 2027-01-08? Avbryt behåller 2026-12-23."
    );
  });
  it("the card and the forms use the rules", () => {
    const card = read("../../web/components/sales/SalesOrderDetail.tsx");
    expect(card).toContain("deliveryDateFollowsRequested(order) ||");
    expect(card).toContain("deliveryDateQuestion(order.expectedDeliveryDate!, requestedDate)");
    expect(card).toContain("...(wishChanged ? { requestedDeliveryDate: requestedDate || null } : {}),");
    expect(card).toContain("...(moveDeliveryDate ? { expectedDeliveryDate: requestedDate } : {}),");
    // The row editor: Leveransdatum follows while the saved row followed.
    expect(card).toContain("setEditDeliveryFollows(deliveryDateFollowsRequested(row));");
    expect(card).toContain("rowFollowedDeliveryDate(value, order.requestedDeliveryDate)");
    // Leveransdatum is no editor state: in the editor's key it remounted the
    // header (losing unsaved fields) whenever Använd datumet set it.
    const signature = card.slice(card.indexOf("function headerSignature"), card.indexOf("// --- Add row ---"));
    expect(signature).toContain("order.requestedDeliveryDate");
    expect(signature).not.toContain("expectedDeliveryDate");
    const form = read("../../web/components/sales/NewQuoteForm.tsx");
    expect(form).toContain("setExpectedDeliveryDate(followedDeliveryDate(requestedDeliveryDate, suggestion?.date));");
    expect(form).toContain('<Field label="Önskat leveransdatum (valfritt)" htmlFor="requestedDeliveryDate">');
    expect(form).toContain("const touched = deliveryTouchedAfter(value, requestedDeliveryDate);");
    expect(form).toContain("rowFollowedDeliveryDate(value, orderRequestedDate)");
  });
});
