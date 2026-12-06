import { describe, expect, it } from "vitest";
import {
  isModifiedClick,
  overviewAccessPath,
  overviewCardHref,
  overviewWindowHref,
  parseOverviewParams,
  parseOverviewTarget,
  sameOverviewTarget,
} from "../../web/lib/overview.js";
import { parseOpenCardMessage, parseOverviewMessage } from "../../web/lib/overviewWindow.js";

// Översiktsfönstret (apps/web/lib/overview.ts, overviewWindow.ts): the
// targets an overview shows, the window's address and the messages between
// Nav's pages and the window — everything off the channel or the address is
// checked before it is used.

const ID = "11111111-1111-4111-8111-111111111111";

describe("overview targets", () => {
  it("links each kind to its card and gates an article on the Artikelöversikt page", () => {
    expect(overviewCardHref({ kind: "article", id: ID })).toBe(`/artiklar/${ID}`);
    expect(overviewCardHref({ kind: "purchase_order", id: ID })).toBe(`/inkop/ordrar/${ID}`);
    expect(overviewCardHref({ kind: "sales_order", id: ID })).toBe(`/forsaljning/ordrar/${ID}`);
    expect(overviewCardHref({ kind: "manufacturing_order", id: ID })).toBe(`/tillverkning/ordrar/${ID}`);
    expect(overviewAccessPath({ kind: "article", id: ID })).toBe("/artiklar/oversikt");
    expect(overviewAccessPath({ kind: "manufacturing_order", id: ID })).toBe(`/tillverkning/ordrar/${ID}`);
  });

  it("round-trips the window's address, with Visa förslag only for an article", () => {
    expect(overviewWindowHref(null)).toBe("/oversikt");
    expect(overviewWindowHref({ kind: "manufacturing_order", id: ID })).toBe(`/oversikt?typ=to&id=${ID}`);
    expect(overviewWindowHref({ kind: "article", id: ID }, true)).toBe(`/oversikt?typ=artikel&id=${ID}&forslag=1`);
    expect(overviewWindowHref({ kind: "sales_order", id: ID }, true)).toBe(`/oversikt?typ=ko&id=${ID}`);
    for (const typ of ["artikel", "io", "ko", "to"]) {
      const target = parseOverviewParams(typ, ID);
      expect(target).not.toBeNull();
      expect(overviewWindowHref(target).startsWith(`/oversikt?typ=${typ}&id=`)).toBe(true);
    }
  });

  it("refuses an unknown typ, a non-uuid id or a missing parameter", () => {
    expect(parseOverviewParams("faktura", ID)).toBeNull();
    expect(parseOverviewParams("to", "123")).toBeNull();
    expect(parseOverviewParams(undefined, ID)).toBeNull();
    expect(parseOverviewTarget({ kind: "invoice", id: ID })).toBeNull();
    expect(parseOverviewTarget({ kind: "article", id: "x" })).toBeNull();
    expect(parseOverviewTarget("article")).toBeNull();
    expect(parseOverviewTarget({ kind: "article", id: ID })).toEqual({ kind: "article", id: ID });
  });

  it("compares targets by kind and id", () => {
    expect(sameOverviewTarget({ kind: "article", id: ID }, { kind: "article", id: ID })).toBe(true);
    expect(sameOverviewTarget({ kind: "article", id: ID }, { kind: "manufacturing_order", id: ID })).toBe(false);
    expect(sameOverviewTarget(null, null)).toBe(true);
    expect(sameOverviewTarget(null, { kind: "article", id: ID })).toBe(false);
  });

  it("leaves a modified click or another button to the browser", () => {
    const plain = { metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 0 };
    expect(isModifiedClick(plain)).toBe(false);
    expect(isModifiedClick({ ...plain, metaKey: true })).toBe(true);
    expect(isModifiedClick({ ...plain, ctrlKey: true })).toBe(true);
    expect(isModifiedClick({ ...plain, button: 1 })).toBe(true);
  });
});

describe("the window's messages", () => {
  it("accepts the four message types and checks a show's target", () => {
    expect(parseOverviewMessage({ type: "ping" })).toEqual({ type: "ping" });
    expect(parseOverviewMessage({ type: "here", extra: 1 })).toEqual({ type: "here" });
    expect(parseOverviewMessage({ type: "gone" })).toEqual({ type: "gone" });
    expect(parseOverviewMessage({ type: "show", target: { kind: "purchase_order", id: ID } })).toEqual({
      type: "show",
      target: { kind: "purchase_order", id: ID },
    });
    expect(parseOverviewMessage({ type: "show", target: { kind: "article", id: ID }, planned: true })).toEqual({
      type: "show",
      target: { kind: "article", id: ID },
      planned: true,
    });
    expect(parseOverviewMessage({ type: "show", target: { kind: "article", id: "nope" } })).toBeNull();
    expect(parseOverviewMessage({ type: "navigate" })).toBeNull();
    expect(parseOverviewMessage(null)).toBeNull();
  });

  it("opens only an app path from the window's Öppna kortet", () => {
    expect(parseOpenCardMessage({ type: "nav-overview-open-card", href: `/tillverkning/ordrar/${ID}` })).toEqual({
      type: "nav-overview-open-card",
      href: `/tillverkning/ordrar/${ID}`,
    });
    expect(parseOpenCardMessage({ type: "nav-overview-open-card", href: "https://example.com/" })).toBeNull();
    expect(parseOpenCardMessage({ type: "nav-overview-open-card", href: "//example.com/x" })).toBeNull();
    expect(parseOpenCardMessage({ type: "nav-overview-open-card", href: "javascript:alert(1)" })).toBeNull();
    expect(parseOpenCardMessage({ type: "nav-tab-go", href: "/x" })).toBeNull();
  });
});
