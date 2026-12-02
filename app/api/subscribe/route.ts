import { deleteSubscription, saveSubscription } from "@/lib/repo";
import { apiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const sub = await req.json().catch(() => null);
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    return Response.json({ error: "invalid subscription" }, { status: 400 });
  }
  await saveSubscription(userId, { endpoint, p256dh, auth });
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (typeof body?.endpoint === "string") await deleteSubscription(userId, body.endpoint);
  return Response.json({ ok: true });
}
