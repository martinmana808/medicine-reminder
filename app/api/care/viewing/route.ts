import { cookies } from "next/headers";
import { z } from "zod";
import { isCaregiverOf } from "@/lib/care";
import { apiUserId } from "@/lib/session";
import { VIEWING_COOKIE, viewingCookieOptions } from "@/lib/view";

export const dynamic = "force-dynamic";

const body = z.object({ id: z.string().min(1) });

/** The switch at the top of Today and History: whose day to show ("me" or someone I look after). */
export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400 });
  const { id } = parsed.data;
  if (id !== "me" && !(await isCaregiverOf(userId, id))) return Response.json({ error: "not found" }, { status: 404 });
  (await cookies()).set(VIEWING_COOKIE, id, viewingCookieOptions);
  return Response.json({ ok: true });
}
