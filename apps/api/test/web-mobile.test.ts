import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// The web helper has no imports, so vitest loads it directly.
import {
  FULL_NAV_COOKIE,
  MOBILE_ROOT,
  fullNavChosenIn,
  isPhoneBlockedPath,
  isPhoneScreen,
  isPhoneUserAgent,
  mobilePathFor,
  mobileScanHref,
  phoneMayOpen,
} from "../../web/lib/mobile";
import { canOpen } from "../../web/lib/pageAccess";

// Mobildelen (2026-12-06): the user's three decisions — no närvaro on a
// phone, a phone always opens /mobil, the rest of Nav per account.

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

describe("phoneMayOpen", () => {
  const plain = { fullNavOnPhone: false, fullNavChosen: false };
  const allowedNotChosen = { fullNavOnPhone: true, fullNavChosen: false };
  const allowedChosen = { fullNavOnPhone: true, fullNavChosen: true };
  const chosenWithoutSetting = { fullNavOnPhone: false, fullNavChosen: true };

  it("always opens the mobile part, signing in, Hjälp, the own settings and the refusal page", () => {
    for (const path of ["/mobil", "/mobil/inleverans", `/mobil/inkopsorder/${UUID}`, "/login", "/register", "/hjalp", "/hjalp/mobilen", "/mina-installningar", "/ingen-behorighet"]) {
      expect(phoneMayOpen(path, plain)).toBe(true);
    }
    // A prefix is a whole segment.
    expect(phoneMayOpen("/mobilx", plain)).toBe(false);
  });

  it("opens the rest of Nav only with the account's setting AND the session's choice", () => {
    for (const path of ["/", "/inkop/ordrar", `/artiklar/${UUID}`, "/system/anvandare"]) {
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
    expect(mobilePathFor(`/artiklar/${UUID}`)).toBe(`${MOBILE_ROOT}/artikel/${UUID}`);
    expect(mobilePathFor(`/artiklar/register/${UUID}`)).toBe(`${MOBILE_ROOT}/artikel/${UUID}`);
    expect(mobilePathFor("/lager/flytta")).toBe(`${MOBILE_ROOT}/flytta`);
    expect(mobilePathFor("/tillverkning/rapportera")).toBe(`${MOBILE_ROOT}/rapportera`);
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
    expect(mobileScanHref({ kind: "manufacturingOrder", id: UUID })).toBe(`/mobil/rapportera?to=${UUID}`);
    expect(mobileScanHref({ kind: "article", id: UUID })).toBe(`/mobil/artikel/${UUID}`);
    expect(mobileScanHref({ kind: "location", id: UUID })).toBe(`/mobil/lagerplats/${UUID}`);
    expect(mobileScanHref({ kind: "batch", id: "b", articleId: UUID })).toBe(`/mobil/artikel/${UUID}`);
    expect(mobileScanHref({ kind: "batch", id: "b" })).toBeNull();
  });
});

describe("the frame", () => {
  const web = (path: string) => readFileSync(new URL(`../../web/${path}`, import.meta.url), "utf8");

  it("the proxy, AppShell and the terminal ask the same rules", () => {
    expect(web("proxy.ts")).toMatch(/isPhoneUserAgent\(req\.headers\.get\("user-agent"\)\)/);
    expect(web("proxy.ts")).toMatch(/phoneMayOpen\(path, account\)/);
    expect(web("components/AppShell.tsx")).toMatch(/<PhoneGuard fullNavOnPhone=/);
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

  it("the mobile layout mounts the app's confirmation dialog (never window.confirm on iPhone)", () => {
    expect(web("app/mobil/layout.tsx")).toMatch(/<ConfirmDialogHost \/>/);
  });
});
