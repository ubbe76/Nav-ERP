import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { LIST_SORT_PATTERN as SHARED_PATTERN } from "@navet/shared";
import { effectiveSort, isSortValue, LIST_SORT_PATTERN, nextSort, sortDirection, STANDARD_SORT } from "../../web/lib/listSort";
import { appendRows, rowWindowOf, withRowWindow } from "../../web/lib/listTable";
import { mergePageStatus, pageStatusTexts, sumCells } from "../../web/lib/pageStatus";
import { isSaveAfterSubmit } from "../../web/lib/saveNotice";

// Nav som program 2, förslag 3–4: the web's pure rules for sorting a list on
// a column, reading it window by window as it scrolls, and what the status
// bar says about the page in view.

describe("Sortering", () => {
  it("mirrors the shared pattern", () => {
    expect(LIST_SORT_PATTERN.source).toBe(SHARED_PATTERN.source);
  });

  it("goes ascending → descending → the list's own order, and a new column starts ascending", () => {
    expect(nextSort(null, "date")).toBe("date");
    expect(nextSort("date", "date")).toBe("-date");
    expect(nextSort("-date", "date")).toBeNull();
    expect(nextSort("-date", "supplierName")).toBe("supplierName");
    expect(sortDirection("date", "date")).toBe("asc");
    expect(sortDirection("-date", "date")).toBe("desc");
    expect(sortDirection("-date", "dat")).toBeNull();
  });

  it("takes the address's sort over the saved one, and standard = the own order chosen", () => {
    expect(effectiveSort(null, "-date")).toBe("-date");
    expect(effectiveSort("supplierName", "-date")).toBe("supplierName");
    expect(effectiveSort(STANDARD_SORT, "-date")).toBeNull();
    expect(effectiveSort("supplier name", "-date")).toBe("-date");
    expect(effectiveSort(undefined, "bad key")).toBeNull();
    expect(isSortValue(STANDARD_SORT)).toBe(false);
    expect(isSortValue("-orderNumber")).toBe(true);
  });
});

describe("Listor som fyller fönstret", () => {
  it("asks for the next window with the same query", () => {
    const source = "/api/v1/purchase-orders?status=draft%2Csent&sort=-supplierName&limit=25&offset=0";
    expect(rowWindowOf(source)).toEqual({ offset: 0, limit: 25 });
    expect(withRowWindow(source, 50, 25)).toBe("/api/v1/purchase-orders?status=draft%2Csent&sort=-supplierName&limit=25&offset=50");
    // At most 1000 rows in one go (the API's limit), never a negative offset.
    expect(rowWindowOf(withRowWindow(source, -3, 5000))).toEqual({ offset: 0, limit: 1000 });
    expect(rowWindowOf("/api/v1/customers")).toEqual({ offset: 0, limit: 50 });
  });

  it("never shows a row twice when the list moved under the fetch", () => {
    const shown = [{ id: "a" }, { id: "b" }];
    expect(appendRows(shown, [{ id: "b" }, { id: "c" }]).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

describe("Statusraden", () => {
  it("says how many rows are shown of how many", () => {
    expect(pageStatusTexts({ rows: { shown: 50, total: 1234 } }).map((t) => t.replace(/\u00a0/g, " "))).toEqual(["Visar 50 av 1 234"]);
    expect(pageStatusTexts({ rows: { shown: 78, total: 78 } })).toEqual(["78 rader"]);
    expect(pageStatusTexts({ rows: { shown: 1, total: 1 } })).toEqual(["1 rad"]);
    expect(pageStatusTexts(undefined)).toEqual([]);
  });

  it("adds up the marked rows per column and unit — one total per currency", () => {
    const sums = sumCells([
      { label: "Belopp", unit: "SEK", kind: "money", value: 0.1 },
      { label: "Belopp", unit: "SEK", kind: "money", value: 0.2 },
      { label: "Belopp", unit: "EUR", kind: "money", value: 10 },
      { label: "Saldo", unit: "st", kind: "quantity", value: 2.5 },
      { label: "Saldo", unit: "st", kind: "quantity", value: Number.NaN },
    ]);
    expect(sums).toEqual([
      { label: "Belopp", unit: "SEK", kind: "money", value: 0.3 },
      { label: "Belopp", unit: "EUR", kind: "money", value: 10 },
      { label: "Saldo", unit: "st", kind: "quantity", value: 2.5 },
    ]);
    const text = pageStatusTexts({ marked: { count: 3, sums } })[0]!.replace(/ /g, " ");
    expect(text).toBe("3 markerade · Belopp 0,30 SEK · Belopp 10,00 EUR · Saldo 2,5 st");
    expect(pageStatusTexts({ marked: { count: 1, sums: [] } })).toEqual(["1 markerad"]);
  });

  it("shows Sparad in Stockholm time and keeps what a patch leaves out", () => {
    const status = mergePageStatus({ rows: { shown: 2, total: 2 } }, { savedAt: Date.parse("2026-11-28T13:02:00Z") });
    expect(pageStatusTexts(status)).toEqual(["2 rader", "Sparad 14:02"]);
    expect(pageStatusTexts(mergePageStatus(status, { savedAt: null, rows: null }))).toEqual([]);
  });

  it("counts a write as saved only after a form, never for a read or a check", () => {
    const until = 1_000_000;
    expect(isSaveAfterSubmit("PATCH", "/api/v1/purchase-orders/x", until - 1, until)).toBe(true);
    expect(isSaveAfterSubmit("POST", "/api/v1/sales-orders", until, until)).toBe(true);
    expect(isSaveAfterSubmit("PATCH", "/api/v1/purchase-orders/x", until + 1, until)).toBe(false);
    expect(isSaveAfterSubmit("GET", "/api/v1/purchase-orders", until - 1, until)).toBe(false);
    for (const path of ["/api/v1/auth/login", "/api/v1/plugins/preview", "/api/v1/themes/validate", "/api/v1/articles/labels", "/api/v1/delivery-time-check"]) {
      expect([path, isSaveAfterSubmit("POST", path, until - 1, until)]).toEqual([path, false]);
    }
  });
});

describe("F1 and the window's name", () => {
  it("HelpLink is what F1 clicks", () => {
    const help = readFileSync(new URL("../../web/components/ui/HelpLink.tsx", import.meta.url), "utf8");
    const keys = readFileSync(new URL("../../web/components/KeyboardShortcuts.tsx", import.meta.url), "utf8");
    expect(help).toContain('data-help-link=""');
    expect(keys).toContain('querySelector<HTMLAnchorElement>("main a[data-help-link]")');
    expect(keys).toContain('e.key === "F1"');
  });
});

describe("Listor som fyller fönstret: no page buttons on a computer", () => {
  // Every list renders ListMore (which shows Pagination only below 1025 px);
  // these two keep their page buttons: Inköpsförslag/Tillverkningsförslag
  // fetch and sort by themselves, Meddelanden is no table.
  const ALLOWED = new Set([
    "components/ui/ListControls.tsx",
    "components/ui/ListRows.tsx",
    "components/planning/ProposalsPageClient.tsx",
    "components/messages/MessagesPageClient.tsx",
  ]);
  it("renders <Pagination> nowhere else", () => {
    const root = new URL("../../web/", import.meta.url);
    const offenders: string[] = [];
    function walk(dir: URL) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
        if (entry.isDirectory()) walk(url);
        else if (/\.tsx$/.test(entry.name) && readFileSync(url, "utf8").includes("<Pagination")) {
          const rel = url.pathname.slice(root.pathname.length);
          if (!ALLOWED.has(rel)) offenders.push(rel);
        }
      }
    }
    walk(new URL("app/", root));
    walk(new URL("components/", root));
    expect(offenders).toEqual([]);
  });
});
