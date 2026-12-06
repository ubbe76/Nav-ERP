import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, checkSession } from "./lib/api";
import { canOpen, isTerminalAccount, landingFor } from "./lib/pageAccess";
import { MOBILE_ROOT, deviceLandingFor, deviceMayOpen, deviceOfUserAgent, fullNavChosenIn } from "./lib/mobile";

const PUBLIC_PATHS = ["/login", "/register"];

// Presence-only check for fast redirects — the API is the real authorization
// boundary (it verifies the JWT on every request), this just avoids rendering
// a page that would immediately fail its data fetch.
export async function proxy(req: NextRequest) {
  const hasSession = req.cookies.has(SESSION_COOKIE);
  const isPublicPath = PUBLIC_PATHS.includes(req.nextUrl.pathname);

  if (!hasSession && !isPublicPath) {
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  // Only a session the API still accepts leaves /login. A cookie the API
  // refuses (401 — the account was deactivated or removed, its password
  // changed, JWT_SECRET replaced) is cleared and the page opens; an API that
  // is down or busy (5xx, 429, unreachable) just opens the page and keeps the
  // cookie — a hiccup must not log anyone out.
  if (hasSession && isPublicPath) {
    const session = await checkSession(req.headers.get("cookie") ?? undefined);
    if (session.kind === "user") return NextResponse.redirect(new URL("/", req.url));
    const res = NextResponse.next();
    if (session.kind === "invalid") res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  // A cookie the API refuses goes to /login (and is cleared) here: the pages
  // fetch their data before AppShell could redirect, so a dead session used
  // to end on the error page. Behörighetsgrupper: page guard — the API
  // refuses the data anyway; this turns a refused page into a clear "Ingen
  // behörighet" instead of a crash. An unavailable API falls through.
  if (hasSession && !isPublicPath) {
    const session = await checkSession(req.headers.get("cookie") ?? undefined);
    if (session.kind === "invalid") {
      const res = NextResponse.redirect(new URL("/login", req.url));
      res.cookies.delete(SESSION_COOKIE);
      return res;
    }
    // Mobildelen (lib/mobile.ts, the user's choices 2026-12-06): a phone or
    // a tablet always opens /mobil — a desktop address goes to its mobile
    // screen (an e-mail's link to an order lands on that order), the stamp
    // terminal never opens on a phone and always on a tablet (a terminal
    // account lands there), and the rest of Nav only for an account with
    // the device's Får öppna hela Nav that chose Öppna hela Nav in this
    // session. An iPad reports a Mac here; AppShell's guard catches it.
    const device = session.kind === "user" ? deviceOfUserAgent(req.headers.get("user-agent")) : "desktop";
    if (session.kind === "user" && device !== "desktop") {
      const path = req.nextUrl.pathname;
      const account = {
        fullNavOnPhone: session.user.fullNavOnPhone === true,
        fullNavOnTablet: session.user.fullNavOnTablet === true,
        fullNavChosen: fullNavChosenIn(req.headers.get("cookie")),
      };
      if (!deviceMayOpen(device, path, account)) {
        const target = deviceLandingFor(device, path, { terminalAccount: isTerminalAccount(session.user) });
        return NextResponse.redirect(new URL(canOpen(session.user, target) ? target : MOBILE_ROOT, req.url));
      }
    }
    if (session.kind === "user" && !canOpen(session.user, req.nextUrl.pathname)) {
      const target = req.nextUrl.pathname === "/" ? landingFor(session.user) : "/ingen-behorighet";
      return NextResponse.redirect(new URL(target, req.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  // Also exempt the same-origin API proxy (/api/v1 — rewritten to the API
  // server, which does its own auth; a 307 to /login would break login and
  // register calls), the brand/PWA assets — browsers fetch these on the
  // login page too, and a 307 to /login would break the favicon and manifest
  // — and the Excel import templates (public/importmallar, generated files
  // with nothing sensitive). A path without a row in lib/pageAccess.ts is
  // admin-only, so without the exemption the page guard below would send a
  // non-admin following the manual's Ladda ned mallen link to
  // /ingen-behorighet (and a visitor from the website to /login).
  // robots.txt (app/robots.ts) is exempt so a search engine reads the
  // Disallow instead of being sent to the login page.
  matcher: [
    "/((?!api/v1|_next/static|_next/image|importmallar/|favicon.ico|favicon-16x16.png|favicon-32x32.png|apple-icon.png|manifest.webmanifest|android-chrome-192x192.png|android-chrome-512x512.png|robots.txt).*)",
  ],
};
