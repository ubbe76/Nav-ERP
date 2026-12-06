import { NextResponse, type NextRequest } from "next/server";
import { FULL_NAV_COOKIE, MOBILE_ROOT } from "../../../lib/mobile";

// Mobilvyn (the user menu on a phone): forgets Öppna hela Nav and opens the
// mobile part.
export function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL(MOBILE_ROOT, req.url));
  res.cookies.delete(FULL_NAV_COOKIE);
  return res;
}
