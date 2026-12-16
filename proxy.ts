import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic check only: no session cookie → go to sign-in. Pages still do the
 * real check (requireUser) and every API route checks the session itself.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/history", "/medicines", "/settings", "/add", "/edit/:path*", "/welcome"],
};
