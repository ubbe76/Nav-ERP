// Inköpsförslag och Tillverkningsförslag (2026-12-12, the user: "Håll allt
// lättöverskådligt"): the old Behovsberäkning as two routines on the one
// calculation (GET /planning/requirements?area=). Pure — the API suite
// tests the texts (web-proposals.test.ts).

export const PROPOSAL_PAGES = {
  purchase: {
    href: "/inkop/inkopsforslag",
    title: "Inköpsförslag",
    meta: "Vad som behöver köpas och när — köpta artiklar och lego. Skapa inköpsordrar och förfrågningar.",
    helpChapter: "inkop",
    helpAnchor: "inkopsforslag",
  },
  manufacture: {
    href: "/tillverkning/tillverkningsforslag",
    title: "Tillverkningsförslag",
    meta: "Vad som behöver tillverkas och när — tillverkade artiklar och beställningsvaror. Skapa tillverkningsordrar.",
    helpChapter: "tillverkning",
    helpAnchor: "tillverkningsforslag",
  },
} as const;

// Inköpsförslag: a tillverkningsförslag not created yet already brings its
// material into the purchase proposals (derived demand) — make first, buy
// after.
export function pendingManufactureText(count: number): string {
  return count === 1
    ? "1 tillverkningsförslag är inte skapat än. Materialet till det finns redan med här — skapa tillverkningsordern först."
    : `${count} tillverkningsförslag är inte skapade än. Materialet till dem finns redan med här — skapa tillverkningsordrarna först.`;
}
