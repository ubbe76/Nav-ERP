import { describe, expect, it } from "vitest";
import { MAX_OPEN_TABS, MAX_LIST_FILTER_LENGTH, openTabsSchema } from "@navet/shared";
import { MAX_TABS, mergeSavedTabs, toSavedTabs, type AppTab } from "../../web/lib/documentTabs";
import { filterPart, restoredQuery } from "../../web/lib/listFilterMemory";

// Arbetsytan sparas (Nav som program 2, förslag 6): the web's pure rules for
// opening the saved tabs again and for a list's remembered filter.

const ORIGIN = "https://nav.example";
const tab = (id: string, href: string, fn: string, own = false): AppTab => ({ id, href, title: id, fn, own, lastUsed: 0 });

describe("Flikarna sparas", () => {
  it("matches the API's limit", () => {
    expect(MAX_TABS).toBe(MAX_OPEN_TABS);
  });

  it("saves the tabs as the API takes them, the shown one by index", () => {
    const saved = toSavedTabs([tab("t1", "/forsaljning/ordrar", "/forsaljning/ordrar"), tab("t2", "/inkop/ordrar/x", "/inkop/ordrar", true)], "t2");
    expect(saved).toEqual({
      tabs: [
        { href: "/forsaljning/ordrar", title: "t1" },
        { href: "/inkop/ordrar/x", title: "t2", own: true },
      ],
      active: 1,
    });
    expect(openTabsSchema.safeParse(saved).success).toBe(true);
    expect(toSavedTabs([], null)).toEqual({ tabs: [], active: null });
  });

  it("opens the saved tabs beside the page Nav was opened on, never twice for one function", () => {
    let n = 0;
    const newId = () => `new-${++n}`;
    const current = [tab("here", "/inkop/ordrar?status=draft", "/inkop/ordrar")];
    const { tabs, added } = mergeSavedTabs(
      current,
      {
        tabs: [
          { href: "/forsaljning/ordrar", title: "Kundorder" },
          { href: "/inkop/ordrar/0f9c2a1e-6b1d-4c4f-9a43-1d2b3c4d5e6f", title: "Inköpsorder IO-1" }, // the function's tab is open
          { href: "/inkop/ordrar/0f9c2a1e-6b1d-4c4f-9a43-1d2b3c4d5e6f", title: "IO-1", own: true }, // a tab of its own
          { href: "https://elsewhere.example/x", title: "Utanför" }, // never outside Nav
          { href: "/api/v1/sales-orders", title: "API" },
        ],
        active: 0,
      },
      { origin: ORIGIN, now: 1, newId }
    );
    expect(tabs.map((t) => [t.id, t.href, t.own])).toEqual([
      ["new-1", "/forsaljning/ordrar", false],
      ["here", "/inkop/ordrar?status=draft", false],
      ["new-2", "/inkop/ordrar/0f9c2a1e-6b1d-4c4f-9a43-1d2b3c4d5e6f", true],
    ]);
    expect(added).toEqual(["new-1", "new-2"]);
  });

  it("keeps the page Nav was opened on when the saved tabs fill the strip", () => {
    let n = 0;
    const saved = {
      tabs: Array.from({ length: MAX_TABS }, (_, i) => ({ href: `/modul-${i}`, title: `M${i}` })),
      active: null,
    };
    const { tabs, added } = mergeSavedTabs([tab("here", "/kunder", "/kunder")], saved, { origin: ORIGIN, now: 1, newId: () => `new-${++n}` });
    expect(tabs).toHaveLength(MAX_TABS);
    expect(tabs[tabs.length - 1]!.id).toBe("here");
    expect(added).toHaveLength(MAX_TABS - 1);
  });
});

describe("Listan minns sitt filter", () => {
  it("saves the filter part of the address — never the page, sort, view, + Ny or the search", () => {
    const params = new URLSearchParams("status=released%2Cstarted&page=3&sort=-orderNumber&visa=tabell&ny=1&search=bord&kind=lego&blank=");
    expect(filterPart(params)).toBe("status=released%2Cstarted&kind=lego");
    expect(filterPart(new URLSearchParams("page=2"))).toBe("");
  });

  it("puts the saved filter back on a list opened without one, keeping the rest of the address", () => {
    const keys = ["status", "kind"];
    expect(restoredQuery({}, "status=released&kind=lego", keys)).toBe("status=released&kind=lego");
    expect(restoredQuery({ visa: "tabell", ny: "1" }, "status=released", keys)).toBe("status=released&visa=tabell&ny=1");
    expect(restoredQuery({}, "showFinished=true&status=closed", keys)).toBe("showFinished=true&status=closed");
  });

  it("leaves an address with a filter or a search as it is, and nothing saved changes nothing", () => {
    const keys = ["status", "kind"];
    expect(restoredQuery({ kind: "lego" }, "status=released", keys)).toBeNull();
    expect(restoredQuery({ search: "bord" }, "status=released", keys)).toBeNull();
    expect(restoredQuery({ showFinished: "true" }, "status=released", keys)).toBeNull();
    expect(restoredQuery({}, undefined, keys)).toBeNull();
    expect(restoredQuery({}, "", keys)).toBeNull();
  });

  it("restores only the list's own filter params — an address is never sent round again", () => {
    // A saved param the list does not take (a context link's) is dropped;
    // with nothing left there is no redirect at all.
    expect(restoredQuery({}, "article=abc&status=released", ["status"])).toBe("status=released");
    expect(restoredQuery({}, "article=abc", ["status"])).toBeNull();
  });

  it("fits the saved filter the API stores", () => {
    expect(MAX_LIST_FILTER_LENGTH).toBe(1000);
  });
});
