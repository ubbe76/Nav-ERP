import { satisfiesRule, type AccessToken, type Permission } from "./permissions";

// Behörighetsgrupper — which pages a user may open. The SINGLE source for the
// proxy's page guard, the sidebar and the module hubs, so a visible link can
// never lead to a refused page. Ordered most specific first; `exact` rules
// match only the path itself, the rest match the path and everything below
// it. "any" = every logged-in user. An unmatched path has no rule (null) and
// is admin-only — page-access.test.ts asserts every real page has a rule.
export type PageRule = readonly (AccessToken | "any")[];
type Entry = { path: string; exact?: boolean; rule: PageRule };

// Kvalitet reads the base-data registers too: Kvalitetsorsaker is a Grunddata
// tab (its writes are the Kvalitet permission's).
const SHARED_REGISTERS: PageRule = ["artiklar", "inkop", "forsaljning", "kvalitet"];

const ENTRIES: readonly Entry[] = [
  { path: "/", exact: true, rule: ["office"] },
  { path: "/aviseringar", rule: ["office"] },
  // Meddelanden: the inbox of every office user (the messages module's
  // rule). A terminal account reads its anslagstavla on the stamp terminal.
  { path: "/meddelanden", rule: ["office"] },
  { path: "/tillagg", rule: ["office"] },
  { path: "/hjalp", rule: ["any"] },
  // Översiktsfönstret: every user who can open one of the overviews — office
  // (Artikelöversikt, the order cards) or a workshop profile with
  // Artikelöversikt or TO (läsläge). Each overview is gated by its own page
  // inside (OverviewBody).
  { path: "/oversikt", rule: ["office", "artikeloversikt", "tillverkningsorder_las"] },
  // Mobildelen (lib/mobile.ts): each screen follows its desktop routine's
  // rule (the API's rules are the same); the start is open to every account,
  // shows only what the account can open, and is where a phone always lands
  // — it must never refuse, or a refused phone would loop.
  { path: "/mobil/inleverans", rule: ["inkop"] },
  { path: "/mobil/inkopsorder", rule: ["inkop"] },
  { path: "/mobil/kundorder", rule: ["forsaljning"] },
  { path: "/mobil/tillverkningsorder", rule: ["tillverkningsorder_las"] },
  { path: "/mobil/utleverans", rule: ["forsaljning"] },
  { path: "/mobil/flytta", rule: ["lager"] },
  { path: "/mobil/rapportera", rule: ["tillverkning"] },
  // Stämpla: the stamp terminal's work on a phone — the terminal's rule.
  { path: "/mobil/stampla", rule: ["terminal"] },
  // Artikel och saldo and a lagerplats's contents read the articles and the
  // stock (office), like Lager → Skanna's lookup.
  { path: "/mobil/artikel", rule: ["office"] },
  { path: "/mobil/lagerplats", rule: ["office"] },
  { path: "/mobil", rule: ["any"] },
  // Mina inställningar: the account's own settings (lösenord, e-postmallar,
  // utseende) — every logged-in user, like the user menu.
  { path: "/mina-installningar", rule: ["any"] },
  { path: "/ingen-behorighet", rule: ["any"] },
  { path: "/system", rule: ["admin"] },
  // Referensränta follows the customer invoices' API rule (read office, write
  // forsaljning) — the Räntefakturering routine sends its user there.
  { path: "/ekonomi/referensranta", rule: ["ekonomi", "forsaljning"] },
  { path: "/ekonomi", rule: ["ekonomi"] },
  // Produkter i arbete is cost data per order: admin-only like Lagervärdering
  // (the API route requires the admin role).
  { path: "/rapporter/produkter-i-arbete", rule: ["admin"] },
  { path: "/rapporter", rule: ["rapporter"] },
  { path: "/artiklar", exact: true, rule: ["artiklar", "artikeloversikt"] },
  { path: "/artiklar/oversikt", rule: ["artikeloversikt"] },
  // Förkalkylera flera follows the card's pre-calculation routes (Artiklar or
  // Tillverkning), so a Tillverkning-only user reaches it too.
  { path: "/artiklar/forkalkylera", rule: ["artiklar", "tillverkning"] },
  // Kopierat is the user's own list, open to every menu like its API routes
  // (COPIED_ARTICLES = office) — a Tillverkning-only user fills it from the
  // need calculation and empties it here.
  { path: "/artiklar/kopierat", rule: ["office"] },
  // Material: the register is read by any office user (GET /materials).
  { path: "/artiklar/material", rule: ["office"] },
  { path: "/artiklar", rule: ["artiklar"] },
  { path: "/varugrupper", rule: ["artiklar"] },
  { path: "/grunddata", rule: SHARED_REGISTERS },
  // Inköpsförslag (2026-12-12): Tillverkning lays the material orders too —
  // drafts Inköp then reviews (the old Behovsberäkning's deliberate choice).
  { path: "/inkop/inkopsforslag", rule: ["inkop", "tillverkning"] },
  { path: "/inkop", rule: ["inkop"] },
  { path: "/leverantorer", rule: ["inkop"] },
  { path: "/forsaljning/leveranstidskontroll", rule: ["forsaljning", "tillverkning"] },
  { path: "/forsaljning", rule: ["forsaljning"] },
  { path: "/kunder", rule: ["forsaljning"] },
  // ABC-analys reads the planning module (office), like Behovsberäkning.
  { path: "/lager/abc-analys", rule: ["office"] },
  { path: "/lager", rule: ["lager"] },
  { path: "/personal", rule: ["personal"] },
  { path: "/kvalitet", rule: ["kvalitet"] },
  { path: "/tillverkning", exact: true, rule: ["tillverkning", "terminal", "tillverkningsorder_las"] },
  { path: "/tillverkning/terminal", rule: ["terminal"] },
  { path: "/tillverkning/ordrar", rule: ["tillverkningsorder_las"] },
  // Rapporteringslogg: the TO card's Rapporteringar across orders — read
  // like a TO (the API's MO_LOG_READ).
  { path: "/tillverkning/rapporteringslogg", rule: ["tillverkningsorder_las"] },
  // Körplan reads like the TO list (office, terminal and TO read-only profiles).
  { path: "/tillverkning/korplan", rule: ["office", "terminal", "tillverkningsorder_las"] },
  // Dagplan (and its Mötesläge under /mote) reads like Körplan.
  { path: "/tillverkning/dagplan", rule: ["office", "terminal", "tillverkningsorder_las"] },
  // Struktur (one order's tree) is read like a TO — the same profiles as Körplan.
  { path: "/tillverkning/struktur", rule: ["office", "terminal", "tillverkningsorder_las"] },
  // Efterkalkylera flera needs Tillverkning (costing routes), unlike the read-only order list.
  { path: "/tillverkning/efterkalkylera", rule: ["tillverkning"] },
  { path: "/tillverkning", rule: ["tillverkning"] },
];

function matches(entry: Entry, pathname: string): boolean {
  if (entry.exact) return pathname === entry.path;
  return pathname === entry.path || pathname.startsWith(`${entry.path}/`);
}

export function pageAccessFor(pathname: string): PageRule | null {
  return ENTRIES.find((e) => matches(e, pathname))?.rule ?? null;
}

type PageUser = { role: "admin" | "supervisor" | "user"; permissions?: readonly Permission[] };

export function canOpen(user: PageUser, pathname: string): boolean {
  const rule = pageAccessFor(pathname.split("?")[0]!);
  if (rule === null) return user.role === "admin";
  if (rule.includes("any")) return true;
  return satisfiesRule(user, rule.filter((t): t is AccessToken => t !== "any"));
}

// A terminal account: the stamp terminal and no office menu (the shop
// floor's shared login — the same line as canSeePrices and the terminal
// code's guard). On a tablet it lands straight in the terminal (lib/mobile.ts).
export function isTerminalAccount(user: PageUser): boolean {
  return canOpen(user, "/tillverkning/terminal") && !satisfiesRule(user, ["office"]);
}

// Where "/" sends someone who can't open the dashboard.
export function landingFor(user: PageUser): "/" | "/tillverkning" | "/artiklar" | "/ingen-behorighet" {
  if (canOpen(user, "/")) return "/";
  if (canOpen(user, "/tillverkning")) return "/tillverkning";
  if (canOpen(user, "/artiklar")) return "/artiklar";
  return "/ingen-behorighet";
}
