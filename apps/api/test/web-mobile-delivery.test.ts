import { describe, expect, it } from "vitest";
// The web helper imports only pure web libs, so vitest loads it directly.
import {
  isLateDelivery,
  MOBILE_DELIVERY_LIMIT,
  MOBILE_DELIVERY_VIEWS,
  mobileDeliveryListQuery,
  mobileDeliveryTo,
  mobileDeliveryView,
} from "../../web/lib/mobileDelivery.js";

// Mobildelens Utleverans (/mobil/utleverans): which deliverable orders the
// list Att leverera shows for I dag / Veckan / Alla.
describe("mobile delivery list", () => {
  it("reads ?visa= as a view and falls back to I dag", () => {
    expect(MOBILE_DELIVERY_VIEWS.map((v) => v.label)).toEqual([
      "I dag",
      "Veckan",
      "Alla",
    ]);
    expect(mobileDeliveryView("veckan")).toBe("veckan");
    expect(mobileDeliveryView("alla")).toBe("alla");
    expect(mobileDeliveryView(["alla", "idag"])).toBe("alla");
    expect(mobileDeliveryView(undefined)).toBe("idag");
    expect(mobileDeliveryView("imorgon")).toBe("idag");
  });

  it("limits I dag to today and Veckan to the Sunday of the ISO week", () => {
    // 2026-12-06 is a Sunday, 2026-12-07 a Monday.
    expect(mobileDeliveryTo("idag", "2026-12-06")).toBe("2026-12-06");
    expect(mobileDeliveryTo("veckan", "2026-12-06")).toBe("2026-12-06");
    expect(mobileDeliveryTo("veckan", "2026-12-07")).toBe("2026-12-13");
    expect(mobileDeliveryTo("veckan", "2026-12-09")).toBe("2026-12-13");
    // Across the year's end: Wednesday 2026-12-30 → Sunday 2027-01-03.
    expect(mobileDeliveryTo("veckan", "2026-12-30")).toBe("2027-01-03");
    expect(mobileDeliveryTo("alla", "2026-12-06")).toBeNull();
  });

  it("asks for the deliverable orders, earliest delivery first", () => {
    const base = `status=confirmed,in_production&withOpenRows=true&sort=delivery`;
    expect(mobileDeliveryListQuery("idag", "2026-12-06")).toBe(
      `${base}&deliveryTo=2026-12-06&limit=${MOBILE_DELIVERY_LIMIT}`,
    );
    expect(mobileDeliveryListQuery("veckan", "2026-12-07")).toBe(
      `${base}&deliveryTo=2026-12-13&limit=${MOBILE_DELIVERY_LIMIT}`,
    );
    // Alla has no deliveryTo: undated orders are listed too.
    expect(mobileDeliveryListQuery("alla", "2026-12-06")).toBe(
      `${base}&limit=${MOBILE_DELIVERY_LIMIT}`,
    );
  });

  it("marks an order late only when its next delivery date has passed", () => {
    expect(isLateDelivery("2026-12-05", "2026-12-06")).toBe(true);
    expect(isLateDelivery("2026-12-06", "2026-12-06")).toBe(false);
    expect(isLateDelivery("2026-12-07", "2026-12-06")).toBe(false);
    expect(isLateDelivery(null, "2026-12-06")).toBe(false);
    expect(isLateDelivery(undefined, "2026-12-06")).toBe(false);
  });
});
