import { NextResponse } from "next/server";
import { FULL_NAV_COOKIE } from "../../../lib/mobile";

// Öppna hela Nav (mobile part): remembers the choice for this browser
// session and opens Nav's start. The proxy lets a phone or tablet through
// only when the account also has the device's Får öppna hela Nav — without
// it the device lands on /mobil again, so the cookie alone opens nothing.
// A relative Location: behind the proxy (Nginx Proxy Manager, Caddy) the
// request's own URL is the server's, http(s)://localhost:3000 — an absolute
// redirect built from it sent the phone there (the user, 2026-12-06).
export function GET() {
  const res = new NextResponse(null, { status: 307, headers: { Location: "/" } });
  // A session cookie (no maxAge): a new start opens the mobile part again.
  // Not httpOnly — AppShell's DeviceGuard reads it (lib/mobile.ts).
  res.cookies.set(FULL_NAV_COOKIE, "1", { path: "/", sameSite: "lax" });
  return res;
}
