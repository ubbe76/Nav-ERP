import { describe, expect, it } from "vitest";
import { mapsHref, orderContact, telHref } from "../../web/components/mobile/salesorder/orderContact";

// The mobile kundorder card: who Ring and E-post reach, and the Kartor link.

const contacts = [
  { name: "Anna Exempel", phone: "08-123 45 67", mobile: "070-111 22 33", email: "anna@exempel.se" },
  { name: "Bo Prov", phone: "08-765 43 21", mobile: null, email: null },
];
const customer = { phone: "08-100 00 00", email: "info@exempel.se" };

describe("Kundorder i mobildelen — kontakten och kartan", () => {
  it("reaches the contact Er referens names, mobile first", () => {
    expect(orderContact("Anna Exempel", contacts, customer)).toEqual({ phone: "070-111 22 33", email: "anna@exempel.se" });
    // Case and spacing do not matter.
    expect(orderContact("  anna   exempel ", contacts, customer)).toEqual({ phone: "070-111 22 33", email: "anna@exempel.se" });
  });

  it("fills what the contact lacks from the customer, and uses the customer without a match", () => {
    expect(orderContact("Bo Prov", contacts, customer)).toEqual({ phone: "08-765 43 21", email: "info@exempel.se" });
    expect(orderContact("Någon annan", contacts, customer)).toEqual({ phone: "08-100 00 00", email: "info@exempel.se" });
    expect(orderContact(null, contacts, customer)).toEqual({ phone: "08-100 00 00", email: "info@exempel.se" });
    expect(orderContact("Anna Exempel", [], null)).toEqual({ phone: null, email: null });
    expect(orderContact(null, [], { phone: " ", email: "" })).toEqual({ phone: null, email: null });
  });

  it("dials the digits and a leading plus", () => {
    expect(telHref("08-123 45 67")).toBe("tel:081234567");
    expect(telHref("+46 70 111 22 33")).toBe("tel:+46701112233");
    expect(telHref("växeln")).toBeNull();
  });

  it("asks Kartor for the address lines that are there", () => {
    expect(mapsHref(["Verkstadsgatan 1", "123 45", "Exempelstad"])).toBe(
      `https://maps.apple.com/?q=${encodeURIComponent("Verkstadsgatan 1, 123 45, Exempelstad")}`,
    );
    expect(mapsHref(["Verkstadsgatan 1", null, ""])).toBe(`https://maps.apple.com/?q=${encodeURIComponent("Verkstadsgatan 1")}`);
    expect(mapsHref([null, " "])).toBeNull();
  });
});
