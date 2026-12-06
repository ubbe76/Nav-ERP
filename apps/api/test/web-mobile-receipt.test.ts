import { describe, expect, it } from "vitest";
// The web helper has no imports, so vitest loads it directly.
import { deliveryDateKind, rowsLeftLabel } from "../../web/lib/mobileReceiptList.js";

// Mobildelens Inleverans: the receipt list's own texts
// (apps/web/lib/mobileReceiptList.ts). The segments and Sen are Utleverans'
// rules (web-mobile-delivery.test.ts).

describe("the order card's texts", () => {
  it("says whose date the next delivery is", () => {
    expect(deliveryDateKind("confirmed")).toBe("bekräftat");
    expect(deliveryDateKind("none")).toBe("önskat");
    expect(deliveryDateKind("partial")).toBe("delvis bekräftat");
    expect(deliveryDateKind(null)).toBeNull();
  });

  it("counts the rows left", () => {
    expect(rowsLeftLabel(1)).toBe("1 rad kvar");
    expect(rowsLeftLabel(3)).toBe("3 rader kvar");
    expect(rowsLeftLabel(undefined)).toBeNull();
  });
});
