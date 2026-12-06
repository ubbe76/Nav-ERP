import { NextResponse, type NextRequest } from "next/server";
import { FULL_NAV_COOKIE } from "../../../lib/mobile";

// Öppna hela Nav (mobile part): remembers the choice for this browser
// session and opens Nav's start. The proxy lets a phone through only when
// the account also has Får öppna hela Nav på telefonen — without it the
// phone lands on /mobil again, so the cookie alone opens nothing.
export function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/", req.url));
  // A session cookie (no maxAge): a new start opens the mobile part again.
  // Not httpOnly — AppShell's phone guard reads it (lib/mobile.ts).
  res.cookies.set(FULL_NAV_COOKIE, "1", { path: "/", sameSite: "lax" });
  return res;
}
