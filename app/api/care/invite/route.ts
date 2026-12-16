import { createInvite } from "@/lib/care";
import { apiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The code my phone shows so someone can look after me (same one for 24 hours). */
export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const invite = await createInvite(userId);
  const url = new URL(`/care?t=${invite.token}`, req.url).toString();
  return Response.json({ code: invite.code, token: invite.token, url, expiresAt: invite.expiresAt.toISOString() });
}
