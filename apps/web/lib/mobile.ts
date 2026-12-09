// Mobildelen (2026-12-06, the user's choice): a phone gets Nav's own mobile
// part under /mobil instead of the desktop Nav squeezed onto a small screen.
// The user's three decisions:
//   1. No närvaro (attendance stamping) on a phone — the stamp terminal is
//      never opened there, whatever the account may do elsewhere. Work is
//      stamped on a phone in the mobile part's own Stämpla (/mobil/stampla,
//      2026-12-06), only by an employee already present
//      (lib/mobileStamp.ts).
//   2. A phone always opens the mobile part.
//   3. Whether the rest of Nav may be opened on a phone is a per-account
//      setting, "Får öppna hela Nav på telefonen" (users.full_nav_on_phone).
// Surfplattan (the same day, the user's three answers): a tablet opens the
// mobile part too, in a larger format (Mobile.module.css, MobileSplit);
// "Får öppna hela Nav på surfplattan" (users.full_nav_on_tablet — ticked for
// the accounts that existed, migration 0246) lets the account open the rest;
// and the stamp terminal always opens on a tablet, närvaro and all — a
// terminal account (no office menus) lands straight in it.
// The rules are pure and live here once: the proxy (by user agent, before
// the page renders), AppShell's guard and the stamp terminal (by screen size
// after load — Safari's Begär datorwebbplats, the iPad's default, sends a
// desktop user agent) all ask the same functions. They are a convenience
// and a frame, not a security boundary: the API's rules are the same on
// every device.
// No imports, so the API test suite loads it directly (test/web-mobile.test.ts).

export const MOBILE_ROOT = "/mobil";

// Set by /mobil/hela ("Öppna hela Nav") and cleared by /mobil/tillbaka
// (Mobilvyn). A session cookie: a new start of the browser or app opens the
// mobile part again. It is only a choice — the proxy also requires the
// account's setting.
export const FULL_NAV_COOKIE = "nav-hela-nav";

// A phone by its user agent: iPhone/iPod, Android with "Mobile" (Android
// tablets leave it out), and the old phone platforms. An iPad reports itself
// as a Mac and is not a phone.
export function isPhoneUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  if (/iPhone|iPod/.test(userAgent)) return true;
  if (/Android/.test(userAgent) && /Mobile/.test(userAgent)) return true;
  return /Windows Phone|IEMobile|BlackBerry|BB10|Opera Mini/.test(userAgent);
}

// A tablet by its user agent: "iPad" (older iPadOS, or Safari asked for
// the mobile site), Android without "Mobile", and the tablet platforms. An
// iPad's Safari asks for the desktop site by default and reports a Mac — the
// server can't tell it from a computer; the screen check after load does.
export function isTabletUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent || isPhoneUserAgent(userAgent)) return false;
  if (/iPad|Android/.test(userAgent)) return true;
  return /Tablet|Silk|Kindle|PlayBook/.test(userAgent);
}

export type Device = "phone" | "tablet" | "desktop";

export function deviceOfUserAgent(userAgent: string | null | undefined): Device {
  if (isPhoneUserAgent(userAgent)) return "phone";
  if (isTabletUserAgent(userAgent)) return "tablet";
  return "desktop";
}

// The shorter side of a phone's screen in CSS px is 320–430; small tablets
// start around 600.
export const PHONE_MAX_SHORT_SIDE = 600;

// A phone by its screen (after load): a touch screen whose shorter side is
// under 600 CSS px. screen.width/height stay the device's even when Safari
// asks for the desktop site, unlike the user agent.
export function isPhoneScreen(screen: { width: number; height: number }, coarsePointer: boolean): boolean {
  return coarsePointer && Math.min(screen.width, screen.height) < PHONE_MAX_SHORT_SIDE;
}

// The device by its screen: a touch screen as the main pointer is a phone
// (shorter side under 600) or a tablet; anything with a mouse or trackpad as
// the main pointer is a computer — an iPad with a trackpad attached too.
export function deviceOfScreen(screen: { width: number; height: number }, coarsePointer: boolean): Device {
  if (!coarsePointer) return "desktop";
  return isPhoneScreen(screen, coarsePointer) ? "phone" : "tablet";
}

function underPath(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export const STAMP_TERMINAL = "/tillverkning/terminal";

// Never on a phone (decision 1): the stamp terminal stamps närvaro. Its
// address goes to Stämpla (mobilePathFor). On a tablet it always opens.
const PHONE_BLOCKED = [STAMP_TERMINAL];

// Always open on a phone and a tablet: the mobile part, signing in and the
// refusal page — without it a refused page would send the device round in a
// loop. Hjälp and Mina inställningar have their own screens in the mobile
// part (mobilePathFor); the desktop pages opened Nav's whole frame on the
// phone, menus and all, as if it were all of Nav (the user, 2026-12-06).
const ALWAYS_OPEN = [MOBILE_ROOT, "/login", "/register", "/ingen-behorighet"];

export function isPhoneBlockedPath(path: string): boolean {
  return PHONE_BLOCKED.some((p) => underPath(path, p));
}

export interface DeviceAccount {
  fullNavOnPhone: boolean;
  fullNavOnTablet: boolean;
  // Öppna hela Nav chosen in this browser session (FULL_NAV_COOKIE).
  fullNavChosen: boolean;
}

// The account's setting for the device: Får öppna hela Nav på telefonen /
// på surfplattan (a computer always opens everything).
export function fullNavAllowedOn(device: Device, account: Pick<DeviceAccount, "fullNavOnPhone" | "fullNavOnTablet">): boolean {
  if (device === "desktop") return true;
  return device === "phone" ? account.fullNavOnPhone : account.fullNavOnTablet;
}

// May the device open this page? A computer everything; a phone never the
// stamp terminal; a tablet always it; and the rest of Nav only for an
// account with the device's setting that chose Öppna hela Nav this session.
export function deviceMayOpen(device: Device, path: string, account: DeviceAccount): boolean {
  if (device === "desktop") return true;
  if (device === "phone" && isPhoneBlockedPath(path)) return false;
  if (ALWAYS_OPEN.some((p) => underPath(path, p))) return true;
  if (device === "tablet" && underPath(path, STAMP_TERMINAL)) return true;
  return fullNavAllowedOn(device, account) && account.fullNavChosen;
}

// Where a phone or tablet goes instead of a page it may not open: a terminal
// account (no office menus, may open the stamp terminal — lib/pageAccess.ts
// isTerminalAccount) on a tablet straight into the terminal; otherwise the
// address's mobile screen. The caller still checks the page rules (canOpen)
// and falls back to MOBILE_ROOT.
export function deviceLandingFor(device: Device, path: string, opts: { terminalAccount: boolean }): string {
  if (device === "tablet" && opts.terminalAccount) return STAMP_TERMINAL;
  return mobilePathFor(path);
}

// Whether the Öppna hela Nav choice is in a Cookie header / document.cookie.
export function fullNavChosenIn(cookies: string | null | undefined): boolean {
  if (!cookies) return false;
  return cookies.split(/;\s*/).includes(`${FULL_NAV_COOKIE}=1`);
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

// Where a desktop address goes on a phone — a link in an e-mail or an old
// bookmark lands on the same order or article in the mobile part; anything
// without a mobile screen goes to the start. The caller still checks the
// page rules (canOpen) and falls back to MOBILE_ROOT.
const MOBILE_EQUIVALENTS: readonly [RegExp, (m: RegExpMatchArray) => string][] = [
  [new RegExp(`^/inkop/ordrar/(${UUID})(/.*)?$`, "i"), (m) => `${MOBILE_ROOT}/inkopsorder/${m[1]}`],
  [/^\/inkop\/ordrar\/?$/, () => `${MOBILE_ROOT}/inkopsorder`],
  [/^\/inkop\/inleverans\/?$/, () => `${MOBILE_ROOT}/inleverans`],
  [new RegExp(`^/forsaljning/ordrar/(${UUID})(/.*)?$`, "i"), (m) => `${MOBILE_ROOT}/kundorder/${m[1]}`],
  [/^\/forsaljning\/ordrar\/?$/, () => `${MOBILE_ROOT}/kundorder`],
  [/^\/forsaljning\/utleverans\/?$/, () => `${MOBILE_ROOT}/utleverans`],
  [new RegExp(`^/tillverkning/ordrar/(${UUID})(/.*)?$`, "i"), (m) => `${MOBILE_ROOT}/tillverkningsorder/${m[1]}`],
  [/^\/tillverkning\/ordrar\/?$/, () => `${MOBILE_ROOT}/tillverkningsorder`],
  [new RegExp(`^/artiklar/(?:register/)?(${UUID})(/.*)?$`, "i"), (m) => `${MOBILE_ROOT}/artikel/${m[1]}`],
  [/^\/lager\/flytta\/?$/, () => `${MOBILE_ROOT}/flytta`],
  [/^\/tillverkning\/rapportera\/?$/, () => `${MOBILE_ROOT}/rapportera`],
  [/^\/mina-installningar\/?$/, () => `${MOBILE_ROOT}/installningar`],
  [/^\/hjalp\/([a-z0-9-]+)\/?$/, (m) => `${MOBILE_ROOT}/hjalp/${m[1]}`],
  [/^\/hjalp\/?$/, () => `${MOBILE_ROOT}/hjalp`],
  // A phone's way to the stamp terminal (a tablet opens the terminal itself).
  [/^\/tillverkning\/terminal\/?$/, () => `${MOBILE_ROOT}/stampla`],
];

export function mobilePathFor(path: string): string {
  for (const [pattern, to] of MOBILE_EQUIVALENTS) {
    const m = path.match(pattern);
    if (m) return to(m);
  }
  return MOBILE_ROOT;
}

// What a scan opens in the mobile part (GET /scan's match, narrowed). A batch
// or serienummer opens its article; a manufacturing order opens its card,
// with Rapportera one tap away (the user's choice 2026-12-09 — it opened
// Rapportera before). null = nothing to open (the start lists the match
// instead).
export type MobileScanMatch =
  | { kind: "location"; id: string }
  | { kind: "article"; id: string }
  | { kind: "purchaseOrder"; id: string }
  | { kind: "salesOrder"; id: string }
  | { kind: "manufacturingOrder"; id: string }
  | { kind: "batch"; id: string; articleId?: string | null };

export function mobileScanHref(match: MobileScanMatch): string | null {
  switch (match.kind) {
    case "location":
      return `${MOBILE_ROOT}/lagerplats/${match.id}`;
    case "article":
      return `${MOBILE_ROOT}/artikel/${match.id}`;
    case "purchaseOrder":
      return `${MOBILE_ROOT}/inkopsorder/${match.id}`;
    case "salesOrder":
      return `${MOBILE_ROOT}/kundorder/${match.id}`;
    case "manufacturingOrder":
      return `${MOBILE_ROOT}/tillverkningsorder/${match.id}`;
    case "batch":
      return match.articleId ? `${MOBILE_ROOT}/artikel/${match.articleId}` : null;
  }
}

// A manual chapter shown in the mobile part: its links to other chapters
// (/hjalp/<chapter>#…) stay inside the mobile part. The HTML is the manual's
// own rendering (lib/manual.ts) — only the link targets change.
export function mobileManualHtml(html: string): string {
  return html.replace(/href="\/hjalp(?=[/"#?])/g, `href="${MOBILE_ROOT}/hjalp`);
}
