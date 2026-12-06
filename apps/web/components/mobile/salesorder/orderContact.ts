// Pure helpers for the mobile kundorder card (no React or DB imports — the
// API test suite loads this file directly, test/web-mobile-sales-order.test.ts).

export interface ContactSource {
  name: string;
  phone: string | null;
  mobile: string | null;
  email: string | null;
}

// Who Ring and E-post reach on an order: the customer's contact the order's
// Er referens names (by name, case and spacing ignored) — mobile before
// phone — and for what that contact lacks, the customer's own phone and
// e-mail (the switchboard). null = nothing to call or write to.
export function orderContact(
  reference: string | null | undefined,
  contacts: ContactSource[],
  customer: { phone: string | null; email: string | null } | null,
): { phone: string | null; email: string | null } {
  const wanted = normalizeName(reference);
  const contact = wanted ? contacts.find((c) => normalizeName(c.name) === wanted) : undefined;
  const phone = present(contact?.mobile) ?? present(contact?.phone) ?? present(customer?.phone);
  const email = present(contact?.email) ?? present(customer?.email);
  return { phone, email };
}

function normalizeName(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("sv-SE");
}

function present(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

// A tel: link — the digits and a leading + only ("08-123 45 67" dials as
// 081234567); null when no digit is left.
export function telHref(phone: string): string | null {
  const plus = phone.trim().startsWith("+") ? "+" : "";
  const digits = phone.replace(/\D/g, "");
  return digits ? `tel:${plus}${digits}` : null;
}

// Kartor: Apple Maps opens the Kartor app on an iPhone and its web map
// elsewhere. The address lines joined, empty ones left out; null without any.
export function mapsHref(lines: (string | null | undefined)[]): string | null {
  const query = lines
    .map((l) => l?.trim())
    .filter(Boolean)
    .join(", ");
  return query ? `https://maps.apple.com/?q=${encodeURIComponent(query)}` : null;
}
