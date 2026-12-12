// The application's navigation structure, in one place (TODO2 #14).
//
// The sidebar carries one entry per module and nothing more — every function
// inside a module is reached from that module's own page, rendered as a grid
// of grouped cards (HubSections). This file is what those grids are built
// from, and it is deliberately the ONLY place the structure is written down.
//
// Why one file: the sidebar submenu and the module hub pages used to be
// maintained separately, and they had already drifted — /tillverkning's hub
// was missing Behovsberäkning and Beläggning long after both shipped, because
// only the sidebar was updated. With the submenu gone the hub is the sole way
// in, so a missed entry is no longer cosmetic: the page becomes unreachable.
//
// `roles` mirrors the guard the page itself enforces server-side, exactly as
// the page's own role guard — a link the role can't open was never
// anything but a dead end. Omitted means "same audience as an unguarded page".
// Modules that are admin-only end to end (Ekonomi, Rapporter, System) carry no
// per-item roles; their whole page is gated instead.

import { canOpen } from "./pageAccess";
import type { Permission } from "./permissions";

export type NavRole = "admin" | "supervisor";

export interface ModuleNavItem {
  href: string;
  title: string;
  description: string;
  roles?: NavRole[];
}

export interface ModuleNavSection {
  title: string;
  items: ModuleNavItem[];
}

// Drops the items a user can't open — the page-access table (pageAccess.ts)
// decides, plus the item's own `roles` (mirrors the role guard some pages
// still enforce on top, e.g. Attestering) — then any section left empty.
export function sectionsForUser(
  sections: ModuleNavSection[],
  user: { role: string; permissions: readonly Permission[] }
): ModuleNavSection[] {
  const role = user.role as "admin" | "supervisor" | "user";
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          (!item.roles || role === "admin" || item.roles.includes(role as NavRole)) &&
          canOpen({ role, permissions: user.permissions }, item.href)
      ),
    }))
    .filter((section) => section.items.length > 0);
}

export const ARTIKLAR_SECTIONS: ModuleNavSection[] = [
  {
    title: "Artiklar",
    items: [
      {
        href: "/artiklar/register",
        title: "Artikelregister",
        description:
          "Alla artiklar med typ, grundenhet och status — artikelkortet bär struktur, inköp, försäljning, lager, kalkyl och ritningar.",
      },
      {
        href: "/artiklar/oversikt",
        title: "Artikelöversikt",
        description:
          "Alla öppna behov och inkommande för en artikel, rad för rad i datumordning med löpande disponibelt antal.",
      },
      {
        href: "/artiklar/forkalkylera",
        title: "Förkalkylera flera",
        description:
          "Förkalkylera Kopierat eller ett filtrerat urval i ett svep, jämför mot förra förkalkylen och spara — med möjlighet att sätta standardpris och försäljningspris.",
      },
      {
        href: "/artiklar/kopierat",
        title: "Kopierat",
        description: "Din egen arbetslista med artiklar — se vad som ligger i den, lägg till och ta bort artiklar, töm den eller förkalkylera den.",
      },
      {
        href: "/artiklar/import",
        title: "Importera artiklar",
        description: "Läs in artiklar, strukturer, operationer och priser från CSV- eller Excel-filer.",
        roles: ["admin"],
      },
    ],
  },
  {
    title: "Grunddata",
    items: [
      {
        href: "/varugrupper",
        title: "Varugrupper",
        description: "Grupper som styr artikelns kontering och moms — 1–4-siffrig kod per grupp.",
      },
      {
        href: "/artiklar/material",
        title: "Material",
        description: "Materialregistret med fysisk densitet och handelsdensitet — hämta Navs materiallista eller lägg till egna, med leverantörens egen handelsdensitet.",
      },
      {
        href: "/grunddata",
        title: "Grunddata",
        description: "Enheter med omräkningsfaktor, artikelkoder, kollityper, leverans- och betalningsvillkor samt speditörer.",
      },
    ],
  },
];

export const INKOP_SECTIONS: ModuleNavSection[] = [
  {
    title: "Inköp",
    items: [
      {
        href: "/inkop/inkopsforslag",
        title: "Inköpsförslag",
        description: "Vad som behöver köpas och när, ur tillverkning, kundordrar och lagernivåer — skapar inköpsordrar och legoförfrågningar.",
      },
      {
        href: "/inkop/ordrar",
        title: "Inköpsorder",
        description: "Registrera, skicka och följ inköpsordrar från utkast till mottagen.",
      },
      {
        href: "/inkop/forfragningar",
        title: "Förfrågningar",
        description: "Prisförfrågan till leverantör som konverteras till inköpsorder när svaret kommer.",
      },
      {
        href: "/inkop/ordererkannanden",
        title: "Ordererkännanden",
        description: "Leverantörernas ordererkännanden som PDF eller foto — tolkas till ett förslag som bekräftar inköpsordern.",
      },
      {
        href: "/inkop/inleverans",
        title: "Inleverans",
        description: "Rapportera mottaget gods på en hel inköpsorder — restantal förifylls per rad.",
      },
      {
        href: "/inkop/avsandning",
        title: "Avsändning lego",
        description: "Rapportera gods som skickats till legoleverantör — Skickat per rad, kolli och pallkort.",
      },
    ],
  },
  {
    title: "Leverantörsfakturor",
    items: [
      {
        href: "/inkop/leverantorsfakturor",
        title: "Leverantörsfakturor",
        description: "Registrera, godkänn och betala leverantörsfakturor — flikarna Att godkänna, Att betala och Väntar på banken.",
      },
      {
        href: "/inkop/fakturainkorg",
        title: "Fakturainkorg",
        description: "Inkomna leverantörsfakturor som PDF, foto eller e-post — tolkas till ett förslag som du granskar innan fakturan skapas.",
      },
      {
        href: "/inkop/fakturaunderlag",
        title: "Fakturaunderlag",
        description: "Inlevererade inköpsordrar som väntar på leverantörsfaktura.",
      },
    ],
  },
  {
    title: "Reskontra",
    items: [
      {
        href: "/inkop/reskontra",
        title: "Öppna poster",
        description: "Obetalda leverantörsfakturor med förfallodatum och återstående belopp.",
      },
      {
        href: "/inkop/betalningar",
        title: "Betalningar",
        description: "Registrera utbetalningar mot öppna poster — bokförs automatiskt i serie U.",
      },
      {
        href: "/inkop/betalfiler",
        title: "Betalfiler",
        description: "Betalningsomgångar till banken (pain.001) — skapas från Öppna poster och bokförs när banken bekräftat.",
      },
      {
        href: "/inkop/bankfiler",
        title: "Bankfiler",
        description: "Läs in bankens debiteringsavier (camt.054) och bokför utförda betalningar.",
      },
    ],
  },
  {
    title: "Register",
    items: [
      {
        href: "/leverantorer",
        title: "Leverantörer",
        description: "Leverantörsregistret med villkor, frakt, kontakter och vårt kundnummer hos leverantören.",
      },
      {
        href: "/grunddata",
        title: "Grunddata",
        description: "Leveransvillkor, betalningsvillkor och speditörer som delas med försäljningssidan.",
      },
    ],
  },
];

export const FORSALJNING_SECTIONS: ModuleNavSection[] = [
  {
    title: "Order",
    items: [
      {
        href: "/forsaljning/offerter",
        title: "Offerter",
        description:
          "Offerter med giltighetstid, uppföljning och förlorade affärer — bekräftad offert blir kundorder med eget KO-nummer.",
      },
      {
        href: "/forsaljning/ordrar",
        title: "Kundorder",
        description: "Kundorder och orderbekräftelse — från bekräftad order till levererad och fakturerad.",
      },
      {
        href: "/forsaljning/utleverans",
        title: "Utleverans",
        description: "Rapportera levererat gods på en hel kundorder och skapa följesedel.",
      },
      {
        href: "/forsaljning/leveranstidskontroll",
        title: "Leveranstidskontroll",
        description: "Tidigaste avsändnings- och leveransdag för valfria artiklar och antal — lager, inköp och kapacitet.",
      },
      {
        href: "/forsaljning/forsandelser",
        title: "Försändelser",
        description: "Transportbokning via Sendify, nShift eller Shipmondo och eget fraktsätt — priser, bokning, fraktsedel och avbokning.",
      },
    ],
  },
  {
    title: "Fakturering",
    items: [
      {
        href: "/forsaljning/fakturor",
        title: "Fakturor",
        description: "Kundfakturor med delfakturering, samlingsfaktura och kreditfaktura.",
      },
      {
        href: "/forsaljning/samlingsfakturering",
        title: "Samlingsfakturering",
        description: "En faktura per kund för alla levererade, ofakturerade order hos kunder med Samlingsfaktura.",
      },
      {
        href: "/forsaljning/rantefakturering",
        title: "Räntefakturering",
        description: "Dröjsmålsränta och förseningsersättning på förfallna och sent betalda fakturor — en räntefaktura per kund.",
      },
      {
        href: "/forsaljning/prislistor",
        title: "Prislistor",
        description: "Prislistor med staffelpriser som kunder kopplas till — grunden i priskedjan.",
      },
    ],
  },
  {
    title: "Reskontra",
    items: [
      {
        href: "/forsaljning/reskontra",
        title: "Öppna poster",
        description: "Obetalda kundfakturor med förfallodatum, påminnelser och återstående belopp.",
      },
      {
        href: "/forsaljning/betalningar",
        title: "Betalningar",
        description: "Registrera inbetalningar med OCR-uppslag, tolerans och kvittning.",
      },
      {
        href: "/forsaljning/bankfiler",
        title: "Bankfiler",
        description: "Läs in inbetalningar (camt.054) — matchas på OCR och bokförs i serie K.",
      },
    ],
  },
  {
    title: "Register",
    items: [
      {
        href: "/kunder",
        title: "Kunder",
        description: "Kundregistret med villkor, adresser, kontakter och kundspecifika priser.",
      },
      {
        href: "/grunddata",
        title: "Grunddata",
        description: "Leveransvillkor, betalningsvillkor och speditörer som delas med inköpssidan.",
      },
    ],
  },
];

export const TILLVERKNING_SECTIONS: ModuleNavSection[] = [
  {
    title: "Ordrar",
    items: [
      {
        href: "/tillverkning/ordrar",
        title: "Tillverkningsordrar",
        description: "Planera, frisläpp och färdigrapportera tillverkningsordrar med material och operationer.",
      },
      {
        href: "/tillverkning/efterkalkylera",
        title: "Efterkalkylera flera",
        description: "Efterkalkylera ett urval tillverkningsordrar i ett svep, jämför mot kalkylerat och spara de markerade.",
      },
    ],
  },
  {
    title: "Verkstad",
    items: [
      {
        href: "/tillverkning/terminal",
        title: "Stämpelterminal",
        description: "Helskärmsvy för verkstaden: personal stämplar in och ut på order, närvaro och ATF.",
      },
      {
        href: "/tillverkning/rapportera",
        title: "Rapportera",
        description: "Rapportera tid och antal på en operation i taget utan att stämpla, t.ex. från en arbetslapp.",
      },
      {
        href: "/tillverkning/pagaende",
        title: "Pågående arbete",
        description: "Vem som är instämplad på vilken order just nu, och vem som är på plats utan arbete.",
      },
      {
        href: "/tillverkning/tidrapporter",
        title: "Tidrapporter",
        description: "Rapportera och följ upp arbetad tid per operation.",
      },
      {
        href: "/tillverkning/rapporteringslogg",
        title: "Rapporteringslogg",
        description: "Allt som rapporterats på tillverkningsordrarna — utstämplingar, slutförda operationer, materialuttag och inleveranser — per datum, resurs och anställd.",
      },
    ],
  },
  {
    title: "Planering",
    items: [
      {
        href: "/tillverkning/tillverkningsforslag",
        title: "Tillverkningsförslag",
        description: "Vad som behöver tillverkas och när, ur kundordrar, material och lagernivåer — skapar tillverkningsordrar.",
      },
      {
        href: "/tillverkning/belaggning",
        title: "Beläggning",
        description: "Last per resurs och vecka mot schemalagd kapacitet.",
      },
      {
        href: "/tillverkning/dagplan",
        title: "Dagplan",
        description: "Dagens arbeten per resurs i körordning — för avstämning med verkstaden.",
      },
      {
        href: "/tillverkning/korplan",
        title: "Körplan",
        description: "Kommande arbeten på en resurs, dag för dag — utskrivbar.",
      },
      {
        href: "/tillverkning/scheman",
        title: "Scheman",
        description: "Dagsscheman, veckoscheman och helgdagar — grunden för kalendrar och löneunderlag.",
      },
    ],
  },
  {
    title: "Resurser",
    items: [
      {
        href: "/tillverkning/resurser",
        title: "Resurser",
        description: "Maskiner och personal med timkostnad och omkostnadspåslag, används i operationer och kalkyl.",
      },
      {
        href: "/tillverkning/grupper",
        title: "Produktionsgrupper",
        description: "Grupper av resurser för planering och tidrapportering.",
      },
      {
        href: "/tillverkning/legoresurser",
        title: "Legoresurser",
        description: "Externa leverantörer som utför operationer — ställ- och styckpris per operation, inköp via Inköpsförslag.",
      },
    ],
  },
];

export const PERSONAL_SECTIONS: ModuleNavSection[] = [
  {
    title: "Personal",
    items: [
      {
        href: "/personal/anstallda",
        title: "Anställda",
        description: "Anställda med kontakt- och anställningsuppgifter, scheman, frånvaro och ATF.",
        roles: ["admin", "supervisor"],
      },
    ],
  },
  {
    title: "Löneperiod",
    items: [
      {
        href: "/personal/stamplingar",
        title: "Stämplingar",
        description: "Rätta en anställds närvaro, frånvaro och arbetsstämplingar dag för dag — ändra, lägg till och ta bort.",
        roles: ["admin", "supervisor"],
      },
      {
        href: "/personal/attestering",
        title: "Attestering",
        description: "Gå igenom och attestera personalens närvaro, frånvaro och tid per löneperiod.",
        roles: ["admin", "supervisor"],
      },
      {
        href: "/personal/loneunderlag",
        title: "Löneunderlag",
        description: "Periodens löneunderlag per anställd med lönekoder och PAXml-export.",
        roles: ["admin", "supervisor"],
      },
    ],
  },
  {
    title: "Inställningar",
    items: [
      {
        href: "/personal/lonekoder",
        title: "Lönekoder",
        description: "Frånvarokoder, OB-tillägg och avvikelseorsaker för löneunderlaget och stämpelterminalen.",
        roles: ["admin"],
      },
      {
        href: "/personal/lon-paxml",
        title: "Lön, PAXml & schema",
        description: "Tidkoder för PAXml-exporten, övertidsregler, ATF och anledning vid sen ankomst.",
        roles: ["admin"],
      },
    ],
  },
];

export const KVALITET_SECTIONS: ModuleNavSection[] = [
  {
    title: "Avvikelser",
    items: [
      {
        href: "/kvalitet/avvikelser",
        title: "Avvikelser",
        description:
          "Kundreklamationer, leverantörsavvikelser och interna avvikelser — orsak, utredning, åtgärd, kostnad och kopplade dokument.",
      },
    ],
  },
  {
    title: "Uppföljning",
    items: [
      {
        href: "/rapporter/leveransprecision",
        title: "Leveransprecision",
        description: "Leveransprecision per månad eller per kund och leverantör, med avvikelser och andel felfria leveranser.",
      },
      {
        href: "/rapporter/kassation",
        title: "Kassation",
        description: "Kasserade antal per månad, artikel, resurs och orsak.",
      },
    ],
  },
  {
    title: "Grunddata",
    items: [
      {
        href: "/kvalitet/orsaker",
        title: "Kvalitetsorsaker",
        description: "Orsakerna som avvikelser och kassationer väljer ur — för kund, leverantör, intern och kassation.",
      },
    ],
  },
];

export const LAGER_SECTIONS: ModuleNavSection[] = [
  {
    title: "Saldon & rörelser",
    items: [
      {
        href: "/lager/saldon",
        title: "Saldon",
        description: "Saldo per artikel och lagerplats, härlett ur transaktionsloggen.",
      },
      {
        href: "/lager/abc-analys",
        title: "ABC-analys",
        description: "Artiklarna klassade A, B och C på förbrukningsvärde — underlag för beställningspunkt och säkerhetslager.",
      },
      {
        href: "/lager/transaktioner",
        title: "Transaktioner",
        description: "Hela lagerloggen — varje in- och utflöde med typ, antal, plats och referens.",
      },
      {
        href: "/lager/sparbarhet",
        title: "Spårbarhet",
        description: "Sök en batch och följ den bakåt till inleverans och tillverkning och framåt till tillverkningsordrar, utleveranser och kunder.",
      },
      {
        href: "/lager/skanna",
        title: "Skanna",
        description: "Skanna en artikel, en lagerplats eller en order och se vad det är — med kamera eller handskanner.",
      },
    ],
  },
  {
    title: "Lagerstruktur",
    items: [
      {
        href: "/lager/platser",
        title: "Lagerplatser",
        description: "Lager och lagerplatser med sök, spärrade platser och saldo per plats.",
      },
      {
        href: "/lager/flytta",
        title: "Lagerflytt",
        description: "Flytta saldo mellan lagerplatser — bokförs som två transaktioner med gemensam referens.",
      },
    ],
  },
  {
    title: "Avstämning",
    items: [
      {
        href: "/lager/inventering",
        title: "Inventering",
        description: "Inventeringssessioner per lagerplats med blind räknelista och valfri spärr under räkning.",
        roles: ["admin"],
      },
      {
        href: "/lager/justering",
        title: "Justering",
        description: "Enstaka lagerjustering av en artikel med orsak och lagerplats.",
      },
      {
        href: "/rapporter/marginal",
        title: "Marginal",
        description: "Täckningsbidrag på fakturerad omsättning per månad, kund eller artikel.",
      },
      {
        href: "/rapporter/projektrapport",
        title: "Projektrapport",
        description: "Intäkter, kostnader och resultat per projekt ur bokföringen, med månadsfördelning, konton och länkade kundordrar.",
      },
      {
        href: "/lager/vardering",
        title: "Lagervärdering",
        description: "Lagervärde per valfritt datum — standardpris, senaste inköp, vägt snitt eller FIFO.",
        roles: ["admin"],
      },
      {
        href: "/rapporter/produkter-i-arbete",
        title: "Produkter i arbete",
        description: "Upparbetat minus avräknat per öppen tillverkningsorder, per valfritt datum.",
        roles: ["admin"],
      },
    ],
  },
];

export const EKONOMI_SECTIONS: ModuleNavSection[] = [
  {
    title: "Bokföring",
    items: [
      {
        href: "/ekonomi/verifikat",
        title: "Verifikat",
        description: "Grundboken — manuella verifikat och alla automatkonterade verifikat per serie.",
      },
      {
        href: "/ekonomi/verifikatmallar",
        title: "Verifikatmallar",
        description: "Färdiga uppsättningar rader för verifikat du bokför ofta — används av Ny från mall och återkommande verifikat.",
      },
      {
        href: "/ekonomi/aterkommande-verifikat",
        title: "Återkommande verifikat",
        description: "Verifikat som skapas varje månad ur en mall, och kostnader eller intäkter som fördelas över flera perioder.",
      },
      {
        href: "/ekonomi/huvudbok",
        title: "Huvudbok",
        description: "Bokförda transaktioner per konto med ingående och utgående balans.",
      },
      {
        href: "/ekonomi/bankavstamning",
        title: "Bankavstämning",
        description: "Importera kontoutdrag från banken, matcha posterna mot bokföringen, bokför det som saknas och markera kontot som avstämt.",
      },
      {
        href: "/ekonomi/anlaggningar",
        title: "Anläggningsregister",
        description: "Anläggningstillgångar med planenlig avskrivning i serie AV.",
      },
      {
        href: "/ekonomi/bokslut",
        title: "Bokslut",
        description: "Årsbokslut steg för steg — lager, avskrivningar, periodiseringar, valutaomvärdering, resultatöverföring och stängning av räkenskapsåret.",
      },
    ],
  },
  {
    title: "Rapporter",
    items: [
      {
        href: "/ekonomi/balansrakning",
        title: "Balansräkning",
        description: "Tillgångar, eget kapital och skulder per valfritt datum, i BAS-uppställning.",
      },
      {
        href: "/ekonomi/resultatrakning",
        title: "Resultaträkning",
        description: "Intäkter och kostnader för en vald period, i BAS-uppställning.",
      },
      {
        href: "/ekonomi/momsrapport",
        title: "Momsrapport",
        description: "Momsdeklarationens alla rutor per månad, kvartal eller helår — med fil till Skatteverket, momsomföring i serie M och importmoms.",
      },
      {
        href: "/ekonomi/budget",
        title: "Budget",
        description: "Planerade intäkter och kostnader per konto och månad, med kostnadsställen — jämförs mot utfallet i resultaträkningen.",
      },
      {
        href: "/ekonomi/periodisk-sammanstallning",
        title: "Periodisk sammanställning",
        description: "EU-försäljning per köparens momsnummer för månad eller kvartal, avstämd mot momsrapporten, med fil till Skatteverket.",
      },
      {
        href: "/ekonomi/avskrivningsplan",
        title: "Avskrivningsplan",
        description: "Anskaffningsvärden, årets avskrivningar och bokfört värde per grupp, med avstämning mot huvudboken.",
      },
    ],
  },
  {
    title: "Grunddata",
    items: [
      {
        href: "/ekonomi/kontoplan",
        title: "Kontoplan",
        description: "Konton med BAS-urval — namn, typ och om kontot är aktivt.",
      },
      {
        href: "/ekonomi/rakenskapsar",
        title: "Räkenskapsår",
        description: "Räkenskapsår med månadsperioder som låses när perioden är klar.",
      },
      {
        href: "/ekonomi/konteringsregler",
        title: "Konteringsregler",
        description: "Styr vilket konto en rad hamnar på, per varugrupp och momskod.",
      },
      {
        href: "/ekonomi/momskoder",
        title: "Momskoder",
        description: "Hur en rad beskattas — svensk moms, EU-handel, export, omvänd moms och import — med konton, momsrutor och fakturatext.",
      },
      {
        href: "/ekonomi/bankkonton",
        title: "Bankkonton",
        description: "Företagets bankkonton med IBAN eller kontonummer, huvudbokskonto och sparad CSV-mappning.",
      },
      {
        href: "/ekonomi/bankregler",
        title: "Bankregler",
        description: "Känner igen återkommande poster på kontoutdraget — avgifter, ränta, skattekonto — och föreslår konto och momskod.",
      },
      {
        href: "/ekonomi/valutakurser",
        title: "Valutakurser",
        description: "Dagskurser från Riksbanken och egna kurser för fakturor och utbetalningar i utländsk valuta.",
      },
      {
        href: "/ekonomi/referensranta",
        title: "Referensränta",
        description: "Riksbankens referensränta per halvår — grunden för dröjsmålsräntan på räntefakturorna.",
      },
      {
        href: "/ekonomi/anlaggningsgrupper",
        title: "Anläggningsgrupper",
        description: "Tillgångsgrupper med konton och förvald nyttjandetid.",
      },
      {
        href: "/ekonomi/kostnadsstallen",
        title: "Kostnadsställen",
        description: "Avdelningar att följa resultatet per — väljs på verifikatrader, fakturor och orderhuvuden.",
      },
      {
        href: "/ekonomi/projekt",
        title: "Projekt",
        description: "Projekt med kund, start och slut, som öppna eller stängda — resultatet följs i resultaträkningen och Projektrapporten.",
      },
      {
        href: "/ekonomi/sie",
        title: "SIE-filer",
        description: "Exportera räkenskapsåret som SIE 4 eller importera ingående balanser och verifikat, till exempel lönejournalen.",
      },
    ],
  },
];

export const RAPPORTER_SECTIONS: ModuleNavSection[] = [
  {
    title: "Rapporter",
    items: [
      {
        href: "/rapporter/orderforteckning-kundorder",
        title: "Orderförteckning kundorder",
        description: "Kundordrar med ordervärde och restvärde, per order eller med rader — urval på datum, kund, status och artikel.",
      },
      {
        href: "/rapporter/orderforteckning-inkop",
        title: "Orderförteckning inköp",
        description: "Inköpsordrar med ordervärde och restvärde, per order eller med rader — urval på datum, leverantör, status och artikel.",
      },
      {
        href: "/rapporter/offertuppfoljning",
        title: "Offertuppföljning",
        description: "Hur stor andel av offerterna som blir order — hit rate per kund, månad och förlustorsak.",
      },
      {
        href: "/rapporter/leveransprecision",
        title: "Leveransprecision",
        description: "Hur väl lovade leveransdatum hålls, för kundordrar och inköpsordrar var för sig.",
      },
      {
        href: "/rapporter/forsaljningsstatistik",
        title: "Försäljningsstatistik",
        description: "Fakturerad nettoomsättning ur kundfakturorna, per månad, kund eller artikel.",
      },
      {
        href: "/rapporter/inkopsstatistik",
        title: "Inköpsstatistik",
        description: "Leverantörsfakturorna summerade per månad, leverantör eller artikel.",
      },
      {
        href: "/rapporter/kassation",
        title: "Kassationsstatistik",
        description: "Kassationer från tillverkningens avrapporteringar, per månad, artikel, resurs eller orsak.",
      },
      {
        href: "/rapporter/kalkylutfall",
        title: "Kalkylutfall",
        description: "Förkalkyl mot efterkalkyl per tillverkningsorder — styck-TVK och avvikelse.",
      },
      {
        href: "/rapporter/marginal",
        title: "Marginal",
        description: "Täckningsbidrag på fakturerad omsättning per månad, kund eller artikel.",
      },
      {
        href: "/lager/vardering",
        title: "Lagervärdering",
        description: "Lagervärde per valfritt datum — standardpris, senaste inköp, vägt snitt eller FIFO.",
        roles: ["admin"],
      },
      {
        href: "/rapporter/produkter-i-arbete",
        title: "Produkter i arbete",
        description: "Upparbetat minus avräknat per öppen tillverkningsorder, per valfritt datum.",
        roles: ["admin"],
      },
    ],
  },
];

export const SYSTEM_SECTIONS: ModuleNavSection[] = [
  {
    title: "Användare & åtkomst",
    items: [
      {
        href: "/system/anvandare",
        title: "Användare",
        description: "Skapa och redigera användarkonton, roller och åtkomst.",
      },
      {
        href: "/system/behorighetsgrupper",
        title: "Behörighetsgrupper",
        description: "Vilka menyer varje grupp får använda, och verkstadsprofilen.",
      },
      {
        href: "/system/integrationer",
        title: "Integrationer",
        description: "API-klienter för externa system, t.ex. produktkonfiguratorn.",
      },
      {
        href: "/system/frakt",
        title: "Frakt",
        description: "Förmedlarna Sendify, nShift och Shipmondo, avsändare, påslag, upphämtningstider och fraktprodukter.",
      },
      {
        href: "/system/e-faktura",
        title: "E-faktura",
        description: "B2Brouter-koppling för Peppol — nyckel, miljö, testa anslutningen och se vilka företagsuppgifter som skickas.",
      },
      {
        href: "/system/fakturaskanning",
        title: "Fakturaskanning",
        description: "Tolkning av inkomna leverantörsfakturor — AI-nyckel, matchning mot inköpsorder och e-postlådan som läses.",
      },
      {
        href: "/system/tillagg",
        title: "Tillägg",
        description: "Installera externa program som läser Nav via API:t, tar emot händelser och visar egna sidor och flikar.",
      },
    ],
  },
  {
    title: "Företagsdata",
    items: [
      {
        href: "/system/kom-igang",
        title: "Kom igång",
        description: "Checklistan för en ny installation — företag, användare, register, grunddata, ekonomi och e-post.",
      },
      {
        href: "/system/foretagsinfo",
        title: "Företagsinformation",
        description: "Företagsuppgifter och logotyp för dokument som inköpsorder och ordererkännande.",
      },
      {
        href: "/system/bank",
        title: "Bank",
        description: "Bank, avtals-ID och debiteringskonto för betalfiler och bankavier (ISO 20022).",
      },
      {
        href: "/system/nummerserier",
        title: "Nummerserier",
        description: "Prefix, nästa nummer och antal siffror för inköps-, kund- och tillverkningsorder.",
      },
    ],
  },
  {
    title: "Beteende",
    items: [
      {
        href: "/system/installningar",
        title: "Inställningar",
        description: "Systembeteenden, t.ex. parallella stämplingar och e-post (SMTP).",
      },
      {
        href: "/system/teman",
        title: "Teman",
        description: "Förvalt tema, lås och egna färgteman — ladda upp en temafil eller skapa ett tema i redigeraren.",
      },
      {
        href: "/system/kalkyler",
        title: "Kalkyler",
        description: "Var materialkostnaden hämtas och påslagen som ger försäljningspriset i för- och efterkalkylen.",
      },
      {
        href: "/system/e-postlogg",
        title: "E-postlogg",
        description: "Alla utgående mejl med status — skicka om misslyckade utskick.",
      },
      {
        href: "/system/sakerhetskopiering",
        title: "Säkerhetskopiering",
        description: "Se hur mycket utrymme de uppladdade filerna tar och ladda ner en säkerhetskopia av databasen.",
      },
      {
        href: "/system/handelselogg",
        title: "Händelselogg",
        description: "Vem gjorde vad och när — statusövergångar och radändringar i hela systemet.",
      },
    ],
  },
];
