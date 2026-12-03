// Programramen (2026-11-20): which *function* a page belongs to — Kundorder,
// Artikelregister, Beläggning … — so that a function keeps one tab and the
// module panel can mark where the user is. A function is a page in the
// module structure (lib/moduleNav.ts via NAV_MODULES); a document belongs to
// the function whose path its own path starts with (/forsaljning/ordrar/<id>
// is Kundorder). Pure: web-nav-functions.test.ts.
import { NAV_MODULES, type ModuleKey } from "./navModules";

// The pages outside the module structure that the menu opens on their own.
const TOP_PAGES = ["/", "/aviseringar", "/hjalp", "/meddelanden", "/mina-installningar"] as const;

// A document whose list lives elsewhere: an article card belongs to
// Artikelregister, not to the Artiklar hub.
const DOCUMENT_ALIASES: readonly { pattern: RegExp; fn: string }[] = [
  { pattern: /^\/artiklar\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/|$)/i, fn: "/artiklar/register" },
];

function pathOf(href: string): string {
  const path = href.split(/[?#]/)[0] || "/";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

// Every function path, longest first (the first prefix match is the most
// specific). Module hubs are functions too: the module's own Översikt.
const FUNCTION_PATHS: readonly string[] = [
  ...new Set([
    ...TOP_PAGES,
    ...NAV_MODULES.map((m) => m.href),
    ...NAV_MODULES.flatMap((m) => m.sections.flatMap((s) => s.items.map((i) => pathOf(i.href)))),
  ]),
].sort((a, b) => b.length - a.length);

function startsWithSegment(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

// The function a page (path, query ignored) belongs to. A plugin page
// (/tillagg/<plugin>/<page>) is its own function; anything else unknown is
// its first path segment.
export function functionOf(href: string): string {
  const path = pathOf(href);
  if (path === "/") return "/";
  for (const alias of DOCUMENT_ALIASES) if (alias.pattern.test(path)) return alias.fn;
  if (path.startsWith("/tillagg/")) return path.split("/").slice(0, 4).join("/");
  for (const fn of FUNCTION_PATHS) {
    if (fn !== "/" && startsWithSegment(path, fn)) return fn;
  }
  return `/${path.split("/")[1] ?? ""}`;
}

// The module a function belongs to, for its colour (2026-12-03): as the
// menu marks it, the first module in menu order that lists it (Grunddata is
// Artiklar's, Kassation Kvalitet's), else the module whose path it lies
// under; null for Översikt, Hjälp, Meddelanden, a plugin's page …
export function moduleKeyOf(fn: string): ModuleKey | null {
  const path = pathOf(fn);
  const listed = NAV_MODULES.find((m) => m.href === path || m.sections.some((s) => s.items.some((i) => pathOf(i.href) === path)));
  return (listed ?? NAV_MODULES.find((m) => startsWithSegment(path, m.href)))?.key ?? null;
}

const TOP_PAGE_TITLES: Record<string, string> = {
  "/": "Översikt",
  "/aviseringar": "Aviseringar",
  "/hjalp": "Hjälp",
  "/meddelanden": "Meddelanden",
  "/mina-installningar": "Mina inställningar",
};

// A function's name as the menu shows it — a tab's name until its page has
// said its own.
export function functionTitle(fn: string): string | null {
  if (TOP_PAGE_TITLES[fn]) return TOP_PAGE_TITLES[fn];
  for (const m of NAV_MODULES) {
    if (m.href === fn) return m.title;
    for (const s of m.sections) for (const i of s.items) if (pathOf(i.href) === fn) return i.title;
  }
  return null;
}

// The breadcrumb above a card (Programramen steg 3): the module and the
// function the page belongs to — Försäljning › Kundorder — each a link; the
// card adds its own number last. A module's own page gives just the module.
export function crumbsFor(href: string): { label: string; href: string }[] {
  const fn = functionOf(href);
  for (const m of NAV_MODULES) {
    if (m.href === fn) return [{ label: m.title, href: m.href }];
    for (const s of m.sections) {
      const item = s.items.find((i) => pathOf(i.href) === fn);
      if (item) return [{ label: m.title, href: m.href }, { label: item.title, href: pathOf(item.href) }];
    }
  }
  const title = functionTitle(fn);
  return title ? [{ label: title, href: fn }] : [];
}
