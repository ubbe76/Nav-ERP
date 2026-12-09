import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// The web helper has no imports, so vitest loads it directly.
import {
  FULL_NAV_COOKIE,
  MOBILE_ROOT,
  deviceLandingFor,
  deviceMayOpen,
  deviceOfScreen,
  deviceOfUserAgent,
  fullNavAllowedOn,
  fullNavChosenIn,
  isPhoneBlockedPath,
  isPhoneScreen,
  isPhoneUserAgent,
  isTabletUserAgent,
  mobileManualHtml,
  mobilePathFor,
  mobileScanHref,
  type DeviceAccount,
} from "../../web/lib/mobile";
import { canOpen, isTerminalAccount } from "../../web/lib/pageAccess";

// Mobildelen (2026-12-06): the user's three decisions — no närvaro on a
// phone, a phone always opens /mobil, the rest of Nav per account. And for
// the tablet (the same day): the mobile part too, in a larger format; its
// own Får öppna hela Nav på surfplattan; the stamp terminal always opens,
// and a terminal account lands in it.

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const UUID = "11111111-1111-4111-8111-111111111111";

describe("isPhoneUserAgent", () => {
  it("knows phones from tablets and computers", () => {
    expect(isPhoneUserAgent(IPHONE)).toBe(true);
    expect(isPhoneUserAgent(ANDROID_PHONE)).toBe(true);
    expect(isPhoneUserAgent(ANDROID_FIREFOX)).toBe(true);
    // An iPad reports itself as a Mac, an Android tablet leaves out "Mobile".
    expect(isPhoneUserAgent(IPAD)).toBe(false);
    expect(isPhoneUserAgent(ANDROID_TABLET)).toBe(false);
    expect(isPhoneUserAgent(DESKTOP)).toBe(false);
    expect(isPhoneUserAgent(null)).toBe(false);
    expect(isPhoneUserAgent("")).toBe(false);
  });
});

describe("isPhoneScreen", () => {
  it("is a touch screen whose shorter side is under 600 CSS px", () => {
    expect(isPhoneScreen({ width: 390, height: 844 }, true)).toBe(true);
    // Landscape: the shorter side counts.
    expect(isPhoneScreen({ width: 844, height: 390 }, true)).toBe(true);
    expect(isPhoneScreen({ width: 820, height: 1180 }, true)).toBe(false);
    // A small window on a computer is no phone: no coarse pointer, and the
    // screen (not the window) is measured.
    expect(isPhoneScreen({ width: 390, height: 844 }, false)).toBe(false);
  });
});

describe("the tablet", () => {
  const IPAD_MOBILE_SITE = "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  it("is known by its user agent where it says so — an iPad asking for the desktop site reports a Mac", () => {
    expect(isTabletUserAgent(ANDROID_TABLET)).toBe(true);
    expect(isTabletUserAgent(IPAD_MOBILE_SITE)).toBe(true);
    expect(isTabletUserAgent(IPAD)).toBe(false);
    expect(isTabletUserAgent(ANDROID_PHONE)).toBe(false);
    expect(isTabletUserAgent(DESKTOP)).toBe(false);
    expect([IPHONE, ANDROID_TABLET, IPAD, DESKTOP].map(deviceOfUserAgent)).toEqual(["phone", "tablet", "desktop", "desktop"]);
  });

  it("is known by its screen after load: a touch screen with a shorter side of 600 or more", () => {
    expect(deviceOfScreen({ width: 820, height: 1180 }, true)).toBe("tablet");
    expect(deviceOfScreen({ width: 1366, height: 1024 }, true)).toBe("tablet");
    expect(deviceOfScreen({ width: 390, height: 844 }, true)).toBe("phone");
    // A mouse or trackpad as the main pointer is a computer — an iPad with a trackpad too.
    expect(deviceOfScreen({ width: 820, height: 1180 }, false)).toBe("desktop");
  });
});

describe("deviceMayOpen", () => {
  const plain: DeviceAccount = { fullNavOnPhone: false, fullNavOnTablet: false, fullNavChosen: false };
  const allowedNotChosen: DeviceAccount = { fullNavOnPhone: true, fullNavOnTablet: true, fullNavChosen: false };
  const allowedChosen: DeviceAccount = { fullNavOnPhone: true, fullNavOnTablet: true, fullNavChosen: true };
  const chosenWithoutSetting: DeviceAccount = { fullNavOnPhone: false, fullNavOnTablet: false, fullNavChosen: true };
  const phoneMayOpen = (path: string, account: DeviceAccount) => deviceMayOpen("phone", path, account);

  it("a computer opens everything", () => {
    for (const path of ["/", "/tillverkning/terminal", "/system/anvandare"]) expect(deviceMayOpen("desktop", path, plain)).toBe(true);
  });

  it("each device asks its own setting", () => {
    const phoneOnly: DeviceAccount = { fullNavOnPhone: true, fullNavOnTablet: false, fullNavChosen: true };
    const tabletOnly: DeviceAccount = { fullNavOnPhone: false, fullNavOnTablet: true, fullNavChosen: true };
    expect(deviceMayOpen("phone", "/inkop/ordrar", phoneOnly)).toBe(true);
    expect(deviceMayOpen("tablet", "/inkop/ordrar", phoneOnly)).toBe(false);
    expect(deviceMayOpen("tablet", "/inkop/ordrar", tabletOnly)).toBe(true);
    expect(deviceMayOpen("phone", "/inkop/ordrar", tabletOnly)).toBe(false);
    expect(deviceMayOpen("tablet", "/inkop/ordrar", { ...tabletOnly, fullNavChosen: false })).toBe(false);
    expect([fullNavAllowedOn("desktop", plain), fullNavAllowedOn("phone", tabletOnly), fullNavAllowedOn("tablet", tabletOnly)]).toEqual([true, false, true]);
  });

  it("a tablet always opens the stamp terminal, närvaro and all", () => {
    expect(deviceMayOpen("tablet", "/tillverkning/terminal", plain)).toBe(true);
    expect(deviceMayOpen("tablet", "/mobil/stampla", plain)).toBe(true);
    expect(deviceMayOpen("tablet", "/tillverkning/terminalx", plain)).toBe(false);
  });

  it("a terminal account on a tablet lands in the terminal; everything else on its mobile screen", () => {
    expect(deviceLandingFor("tablet", "/", { terminalAccount: true })).toBe("/tillverkning/terminal");
    expect(deviceLandingFor("tablet", "/tillverkning", { terminalAccount: true })).toBe("/tillverkning/terminal");
    expect(deviceLandingFor("tablet", `/inkop/ordrar/${UUID}`, { terminalAccount: false })).toBe(`${MOBILE_ROOT}/inkopsorder/${UUID}`);
    // A phone never: Stämpla is its way to the work.
    expect(deviceLandingFor("phone", "/", { terminalAccount: true })).toBe(MOBILE_ROOT);
    expect(deviceLandingFor("phone", "/tillverkning/terminal", { terminalAccount: true })).toBe(`${MOBILE_ROOT}/stampla`);
  });

  it("a terminal account is the terminal without an office menu", () => {
    expect(isTerminalAccount({ role: "user", permissions: ["terminal"] })).toBe(true);
    expect(isTerminalAccount({ role: "user", permissions: ["terminal", "artikeloversikt", "tillverkningsorder_las"] })).toBe(true);
    expect(isTerminalAccount({ role: "user", permissions: ["terminal", "tillverkning"] })).toBe(false);
    expect(isTerminalAccount({ role: "admin", permissions: [] })).toBe(false);
    expect(isTerminalAccount({ role: "user", permissions: ["inkop"] })).toBe(false);
  });

  it("always opens the mobile part, signing in, Hjälp, the own settings and the refusal page", () => {
    for (const path of ["/mobil", "/mobil/inleverans", `/mobil/inkopsorder/${UUID}`, "/mobil/hjalp/mobilen", "/mobil/installningar", "/login", "/register", "/ingen-behorighet"]) {
      expect(phoneMayOpen(path, plain)).toBe(true);
    }
    // A prefix is a whole segment.
    expect(phoneMayOpen("/mobilx", plain)).toBe(false);
  });

  it("opens the rest of Nav only with the account's setting AND the session's choice", () => {
    // Hjälp and Mina inställningar too: on the desktop pages Nav's whole
    // frame opened as if it were all of Nav (the user, 2026-12-06).
    for (const path of ["/", "/inkop/ordrar", `/artiklar/${UUID}`, "/system/anvandare", "/hjalp", "/hjalp/mobilen", "/mina-installningar"]) {
      expect(phoneMayOpen(path, plain)).toBe(false);
      expect(phoneMayOpen(path, allowedNotChosen)).toBe(false);
      // The cookie alone opens nothing.
      expect(phoneMayOpen(path, chosenWithoutSetting)).toBe(false);
      expect(phoneMayOpen(path, allowedChosen)).toBe(true);
    }
  });

  it("never opens the stamp terminal (no närvaro on a phone), not even with Hela Nav", () => {
    expect(isPhoneBlockedPath("/tillverkning/terminal")).toBe(true);
    expect(phoneMayOpen("/tillverkning/terminal", allowedChosen)).toBe(false);
    expect(isPhoneBlockedPath("/tillverkning/terminalx")).toBe(false);
  });
});

describe("mobileManualHtml", () => {
  it("keeps the manual's chapter links inside the mobile part", () => {
    const html = '<a href="/hjalp/lager#lagerflytt">x</a> <a href="/hjalp">y</a> <a href="/hjalpmedel">z</a> <a href="/system/anvandare">w</a>';
    expect(mobileManualHtml(html)).toBe(
      '<a href="/mobil/hjalp/lager#lagerflytt">x</a> <a href="/mobil/hjalp">y</a> <a href="/hjalpmedel">z</a> <a href="/system/anvandare">w</a>',
    );
  });
});

describe("fullNavChosenIn", () => {
  it("reads the choice from a Cookie header or document.cookie", () => {
    expect(fullNavChosenIn(`session=abc; ${FULL_NAV_COOKIE}=1; other=2`)).toBe(true);
    expect(fullNavChosenIn(`${FULL_NAV_COOKIE}=1`)).toBe(true);
    expect(fullNavChosenIn(`${FULL_NAV_COOKIE}=0`)).toBe(false);
    expect(fullNavChosenIn(`x${FULL_NAV_COOKIE}=1`)).toBe(false);
    expect(fullNavChosenIn(undefined)).toBe(false);
  });
});

describe("mobilePathFor", () => {
  it("sends a desktop address to the same thing in the mobile part", () => {
    expect(mobilePathFor(`/inkop/ordrar/${UUID}`)).toBe(`${MOBILE_ROOT}/inkopsorder/${UUID}`);
    expect(mobilePathFor("/inkop/ordrar")).toBe(`${MOBILE_ROOT}/inkopsorder`);
    expect(mobilePathFor("/inkop/inleverans")).toBe(`${MOBILE_ROOT}/inleverans`);
    expect(mobilePathFor(`/forsaljning/ordrar/${UUID}`)).toBe(`${MOBILE_ROOT}/kundorder/${UUID}`);
    expect(mobilePathFor("/forsaljning/utleverans")).toBe(`${MOBILE_ROOT}/utleverans`);
    expect(mobilePathFor(`/tillverkning/ordrar/${UUID}`)).toBe(`${MOBILE_ROOT}/tillverkningsorder/${UUID}`);
    expect(mobilePathFor("/tillverkning/ordrar")).toBe(`${MOBILE_ROOT}/tillverkningsorder`);
    expect(mobilePathFor(`/artiklar/${UUID}`)).toBe(`${MOBILE_ROOT}/artikel/${UUID}`);
    expect(mobilePathFor(`/artiklar/register/${UUID}`)).toBe(`${MOBILE_ROOT}/artikel/${UUID}`);
    expect(mobilePathFor("/lager/flytta")).toBe(`${MOBILE_ROOT}/flytta`);
    expect(mobilePathFor("/tillverkning/rapportera")).toBe(`${MOBILE_ROOT}/rapportera`);
    // Hjälp and Mina inställningar have their own mobile screens.
    expect(mobilePathFor("/hjalp")).toBe(`${MOBILE_ROOT}/hjalp`);
    expect(mobilePathFor("/hjalp/lager")).toBe(`${MOBILE_ROOT}/hjalp/lager`);
    expect(mobilePathFor("/mina-installningar")).toBe(`${MOBILE_ROOT}/installningar`);
    // The stamp terminal (never on a phone) goes to Stämpla, work only.
    expect(mobilePathFor("/tillverkning/terminal")).toBe(`${MOBILE_ROOT}/stampla`);
  });

  it("sends everything else to the start", () => {
    for (const path of ["/", "/tillverkning/terminalx", "/artiklar/register", "/ekonomi/verifikat", "/inkop/ordrar/not-a-uuid"]) {
      expect(mobilePathFor(path)).toBe(MOBILE_ROOT);
    }
  });

  it("only maps to screens that have a page rule matching the desktop routine's", () => {
    const buyer = { role: "user" as const, permissions: ["inkop"] as const };
    expect(canOpen(buyer, mobilePathFor(`/inkop/ordrar/${UUID}`))).toBe(true);
    expect(canOpen(buyer, mobilePathFor(`/forsaljning/ordrar/${UUID}`))).toBe(false);
    // The TO card follows the TO list's rule (Tillverkningsorder, läsläge).
    expect(canOpen(buyer, mobilePathFor(`/tillverkning/ordrar/${UUID}`))).toBe(false);
    const reader = { role: "user" as const, permissions: ["tillverkningsorder_las"] as const };
    expect(canOpen(reader, mobilePathFor(`/tillverkning/ordrar/${UUID}`))).toBe(true);
    expect(canOpen(reader, mobilePathFor("/tillverkning/ordrar"))).toBe(true);
    // Stämpla follows the stamp terminal's rule.
    const workshop = { role: "user" as const, permissions: ["terminal"] as const };
    expect(canOpen(workshop, mobilePathFor("/tillverkning/terminal"))).toBe(true);
    expect(canOpen(buyer, mobilePathFor("/tillverkning/terminal"))).toBe(false);
    // The start never refuses — a refused phone would loop.
    expect(canOpen({ role: "user", permissions: [] }, MOBILE_ROOT)).toBe(true);
  });
});

describe("mobileScanHref", () => {
  it("opens a scanned code's screen", () => {
    expect(mobileScanHref({ kind: "purchaseOrder", id: UUID })).toBe(`/mobil/inkopsorder/${UUID}`);
    expect(mobileScanHref({ kind: "salesOrder", id: UUID })).toBe(`/mobil/kundorder/${UUID}`);
    // A scanned TO opens its card, Rapportera one tap away (the user's choice 2026-12-09).
    expect(mobileScanHref({ kind: "manufacturingOrder", id: UUID })).toBe(`/mobil/tillverkningsorder/${UUID}`);
    expect(mobileScanHref({ kind: "article", id: UUID })).toBe(`/mobil/artikel/${UUID}`);
    expect(mobileScanHref({ kind: "location", id: UUID })).toBe(`/mobil/lagerplats/${UUID}`);
    expect(mobileScanHref({ kind: "batch", id: "b", articleId: UUID })).toBe(`/mobil/artikel/${UUID}`);
    expect(mobileScanHref({ kind: "batch", id: "b" })).toBeNull();
  });
});

describe("the frame", () => {
  const web = (path: string) => readFileSync(new URL(`../../web/${path}`, import.meta.url), "utf8");

  it("the proxy, AppShell and the terminal ask the same rules", () => {
    expect(web("proxy.ts")).toMatch(/deviceOfUserAgent\(req\.headers\.get\("user-agent"\)\)/);
    expect(web("proxy.ts")).toMatch(/deviceMayOpen\(device, path, account\)/);
    expect(web("components/AppShell.tsx")).toMatch(/<DeviceGuard\s+fullNavOnPhone=/);
    expect(web("app/tillverkning/terminal/page.tsx")).toMatch(/<PhoneTerminalBlock>/);
  });

  // Stämpla never clocks anyone in: every stamp-in it sends asks the server
  // to refuse an employee who is not present (stampIn's requireAttendance).
  it("Stämpla sends requireAttendance with every stamp-in, and no närvaro request", () => {
    const source = web("components/mobile/stamp/MobileStamp.tsx");
    const stampIns = source.match(/employeeFetch\("\/api\/v1\/stamp-sessions", \{[\s\S]*?\}\),\s*\}\)/g) ?? [];
    expect(stampIns).toHaveLength(2);
    for (const call of stampIns) expect(call).toMatch(/requireAttendance: true/);
    expect(source).not.toMatch(/attendance-sessions"|attendance-sessions\/[^?]|\/atf/);
  });

  // Surfplattan's larger format: the list stays beside what it opened. Each
  // such section renders its list once, in its layout; its own page is only
  // the right side's text — never the list again.
  it("the list sections keep their list in the layout (MobileSplit)", () => {
    for (const [section, list] of [
      ["inleverans", "MobileReceiptList"],
      ["utleverans", "MobileDeliveryList"],
      ["inkopsorder", "MobilePurchaseOrders"],
      ["kundorder", "MobileSalesOrderList"],
      ["tillverkningsorder", "MobileManufacturingOrderList"],
      ["artikel", "MobileArticleFind"],
    ] as const) {
      const layout = web(`app/mobil/${section}/layout.tsx`);
      expect(layout).toMatch(new RegExp(`<MobileSplit\\s+root="/mobil/${section}"`));
      expect(layout).toMatch(new RegExp(`<${list} />`));
      const page = web(`app/mobil/${section}/page.tsx`);
      expect(page).toMatch(/<MobileSplitEmpty>/);
      expect(page).not.toMatch(new RegExp(list));
    }
  });

  // Behind the proxy the request's URL is the server's (localhost:3000): the
  // two route handlers redirect with a relative Location, never req.url.
  it("Öppna hela Nav and Mobilvyn redirect relative to the address the device used", () => {
    for (const route of ["app/mobil/hela/route.ts", "app/mobil/tillbaka/route.ts"]) {
      const source = web(route);
      expect(source).toMatch(/headers: \{ Location: /);
      expect(source).not.toMatch(/req\.url|NextResponse\.redirect/);
    }
  });

  it("the mobile layout mounts the app's confirmation dialog (never window.confirm on iPhone)", () => {
    expect(web("app/mobil/layout.tsx")).toMatch(/<ConfirmDialogHost \/>/);
  });
});
