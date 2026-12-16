import { NextResponse } from "next/server";
import { isCaregiverOf } from "@/lib/care";
import { apiUserId } from "@/lib/session";
import { VIEWING_COOKIE, viewingCookieOptions } from "@/lib/view";

export const dynamic = "force-dynamic";

/** Where a caregiver's notification opens: that person's Today. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await apiUserId(req);
  const id = (await params).id;
  const res = NextResponse.redirect(new URL("/", req.url));
  if (userId && (await isCaregiverOf(userId, id))) res.cookies.set(VIEWING_COOKIE, id, viewingCookieOptions);
  return res;
}
