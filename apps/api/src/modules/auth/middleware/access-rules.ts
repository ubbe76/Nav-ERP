import { satisfiesRule, type AccessRule, type Permission, type UserRole } from "@navet/shared";

// Named per-route overrides (config.access). Reads always include "office":
// reads are shared between office users, so an override must never take a
// read away from them — it only ADDS the workshop profile.

// Writes under /articles served by another module (leverantörskatalog, rutt,
// förkalkyl) belong to the article card, i.e. the Artiklar menu, as well as
// to their own module.
export const articleCardWrite = (moduleWrite: AccessRule): AccessRule => ["artiklar", ...moduleWrite];

// Stämpelterminalen: reads shared with office users; stamping writes need the
// terminal permission (tillverkning implies it).
export const TERMINAL_READ: AccessRule = ["office", "terminal"];
export const TERMINAL_WRITE: AccessRule = ["terminal"];
// Meddelanden till en anställd (shown after the anställningsnummer at the
// terminal, acknowledged with OK, läst): the read AND the acknowledgement
// need the terminal permission itself. Deliberately not an office read —
// what was written to one employee is not for every office user to fetch by
// employee id; the terminal's trust model (whoever stands there gives the
// number) is the only path. messages.md.
export const EMPLOYEE_MESSAGES: AccessRule = ["terminal"];
// Terminalkod (Kräv kod i stämpelterminalen): choosing and showing the code
// is the terminal's own — whoever may stamp. The status (is a code chosen,
// is it locked) is also the personnel card's, which resets the code.
export const TERMINAL_PIN: AccessRule = ["terminal"];
export const TERMINAL_PIN_STATUS: AccessRule = ["terminal", "personal"];
// Tillverkningsorder i läsläge (and what the terminal needs from an order).
// Also the körplan (GET /planning/run-plan[/pdf], the user's decision
// 2026-11-12: "verkstaden och kontoret") — read like a TO, so the terminal's
// Körplan link works for a terminal-only user. No price data in its answer.
export const MO_READ: AccessRule = ["office", "terminal", "tillverkningsorder_las"];
// Rapporteringslogg (every order's reports): the TO card's Rapporteringar
// read across orders — the verkstadsprofil too, but not the terminal, which
// only ever needs its own order's.
export const MO_LOG_READ: AccessRule = ["office", "tillverkningsorder_las"];
// Artikelöversikten with its drawings, plus the article picker's search.
export const OVERVIEW_READ: AccessRule = ["office", "artikeloversikt"];
// Names/numbers only — the shop floor's view of the personnel register.
export const DIRECTORY_READ: AccessRule = ["office", "terminal", "tillverkningsorder_las"];
// Personal & lön: the personnel register, frånvaro, attestering, the payroll
// period and the supervisor's attendance corrections. Deliberately NOT an
// office read — this is personal data (personnummer, wage, health) and the
// Personal & lön menu is the only legitimate path to it. The routes' own
// requireRole("admin", "supervisor") still runs after the gate.
export const PERSONAL: AccessRule = ["personal"];
// The personnel card's Schema and ATF tabs write registers that stayed under
// Tillverkning (scheman, ATF-saldon): either menu may write them, so moving
// the card to Personal & lön takes nothing away from a Tillverkning group.
export const PERSONNEL_CARD_WRITE: AccessRule = ["personal", "tillverkning"];
// Ta ut ATF: the terminal's withdrawal, also made from the personnel card.
export const ATF_WITHDRAW: AccessRule = [...TERMINAL_WRITE, "personal"];
// Konfigurera på orderraden: sales, planning and the article card all resolve variants.
export const CONFIGURE_ROW_WRITE: AccessRule = ["forsaljning", "tillverkning", "artiklar"];
// Leveranstidskontroll: a POST that only reads — sales and planning both run
// it. Reused by POST /delivery-time-check/apply, which WRITES (the KO's
// Förväntat leveransdatum and the TOs for what is missing): the seller is the
// one promising the date, so Försäljning alone must reach it; the KO status
// guard and the manufacturing service's own rules are the double check.
export const DELIVERY_CHECK: AccessRule = ["forsaljning", "tillverkning"];
// Skapa ordrar (POST /planning/orders): Inköp reaches it from Aviseringarnas
// Behöver beställas (and the TO card's lego operations) — for purchase and
// lego proposals only. A proposal that makes a TO still needs Tillverkning
// (MO_PROPOSAL_WRITE, checked in the route against the body), so an Inköp
// user can never create a TO. Tillverkning keeps creating the draft IOs.
export const PLANNING_ORDERS: AccessRule = ["inkop", "tillverkning"];
// Skapa det som saknas on the kundorder (KO → TO → inköp, etapp 1): the
// seller, the planner and the purchaser read the order's preview; the POST
// is refused per part (a TO needs DELIVERY_CHECK, an IO PLANNING_ORDERS).
export const SUPPLY_READ: AccessRule = ["forsaljning", "tillverkning", "inkop"];
export const MO_PROPOSAL_WRITE: AccessRule = ["tillverkning"];
// Kundorderns ändringar följer med (KO → TO → inköp etapp 5): removing the
// kundorder row or cancelling the order is the seller's (the sales module's
// write). The POST is refused per part like Skapa det som saknas: cancelling
// a TO needs MO_PROPOSAL_WRITE, removing an IO row PLANNING_ORDERS.
export const SALES_FOLLOW_UP_WRITE: AccessRule = ["forsaljning"];
// Etiketter (#4): printing article or lagerplats labels writes nothing, so
// anyone who may read the registers may print them — not only the menu that
// edits them (the warehouse staff print article labels).
export const LABEL_PRINT: AccessRule = ["office"];
// Kopierat (#28): the user's own working list of articles — read AND the
// three writes. Any menu: a Tillverkning-only user copies from the
// behovsberäkning, so the Artiklar menu is not required; the workshop
// profile (terminal only) has no register to copy from and stays out. The
// writes are also readOnlySafe — the list is personal, never business data
// (article.md).
export const COPIED_ARTICLES: AccessRule = ["office"];
// Leverantörens handelsdensitet (material och densitet): the supplier's
// invoice weighs by its own figure, so Inköp sets it as well as Artiklar.
export const MATERIAL_SUPPLIER_DENSITY_WRITE: AccessRule = ["artiklar", "inkop"];

// Prices (standard cost, sales price, lego setup/unit prices) are office data.
// A user without any menu permission — the verkstad profile — reaches a few
// article/MO reads through the overrides above, and gets the price fields
// nulled there (same response shape, so the web and integrations are
// unaffected). Admin and every office user see them as before.
export function canSeePrices(user: { role: UserRole; permissions?: readonly Permission[] }): boolean {
  return satisfiesRule(user, ["office"]);
}

// À-pris and värde in the lagerlogg are cost data: admin and the ekonomi
// permission only (satisfiesRule lets admin through). Everyone else gets the
// same response shape with the fields nulled.
export function canSeeStockCost(user: { role: UserRole; permissions?: readonly Permission[] }): boolean {
  return satisfiesRule(user, ["ekonomi"]);
}
