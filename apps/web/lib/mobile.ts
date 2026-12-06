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
// The rules are pure and live here once: the proxy (by user agent, before
// the page renders), AppShell's guard and the stamp terminal (by screen size
// after load — Safari's Begär datorwebbplats sends a desktop user agent) all
// ask the same functions. They are a convenience and a frame, not a security
// boundary: the API's rules are the same on every device.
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

// The shorter side of a phone's screen in CSS px is 320–430; small tablets
// start around 600.
export const PHONE_MAX_SHORT_SIDE = 600;

// A phone by its screen (after load): a touch screen whose shorter side is
// under 600 CSS px. screen.width/height stay the device's even when Safari
// asks for the desktop site, unlike the user agent.
export function isPhoneScreen(screen: { width: number; height: number }, coarsePointer: boolean): boolean {
  return coarsePointer && Math.min(screen.width, screen.height) < PHONE_MAX_SHORT_SIDE;
}

function underPath(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

// Never on a phone (decision 1): the stamp terminal stamps närvaro. Its
// address goes to Stämpla (mobilePathFor).
const PHONE_BLOCKED = ["/tillverkning/terminal"];

// Always open on a phone: the mobile part, signing in, Hjälp (the manual),
// the account's own settings (Byt lösenord) and the refusal page — without
// it a refused page would send the phone round in a loop.
const PHONE_OPEN = [MOBILE_ROOT, "/login", "/register", "/hjalp", "/mina-installningar", "/ingen-behorighet"];

export function isPhoneBlockedPath(path: string): boolean {
  return PHONE_BLOCKED.some((p) => underPath(path, p));
}

// May a phone open this page? The rest of Nav only for an account with the
// setting that has chosen Öppna hela Nav in this session.
export function phoneMayOpen(path: string, account: { fullNavOnPhone: boolean; fullNavChosen: boolean }): boolean {
  if (isPhoneBlockedPath(path)) return false;
  if (PHONE_OPEN.some((p) => underPath(path, p))) return true;
  return account.fullNavOnPhone && account.fullNavChosen;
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
  [new RegExp(`^/artiklar/(?:register/)?(${UUID})(/.*)?$`, "i"), (m) => `${MOBILE_ROOT}/artikel/${m[1]}`],
  [/^\/lager\/flytta\/?$/, () => `${MOBILE_ROOT}/flytta`],
  [/^\/tillverkning\/rapportera\/?$/, () => `${MOBILE_ROOT}/rapportera`],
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
// or serienummer opens its article; a manufacturing order opens Rapportera
// for it. null = nothing to open (the start lists the match instead).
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
      return `${MOBILE_ROOT}/rapportera?to=${match.id}`;
    case "batch":
      return match.articleId ? `${MOBILE_ROOT}/artikel/${match.articleId}` : null;
  }
}
