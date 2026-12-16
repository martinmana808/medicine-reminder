import { z } from "zod";
import { createMoment, listMoments } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { ownerFor } from "@/lib/care";

export const dynamic = "force-dynamic";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const body = z.union([
  z.object({ time: hhmm }),
  // A label moment ("With lunch") and roughly when it happens.
  z.object({ label: z.string().trim().min(1).max(60), usualTime: hhmm.optional() }),
]);

/**
 * Add a moment of the day (a time or a label): your own, or (with `owner`)
 * for someone you look after, while adding them a medicine. Returns it and
 * the new ordered list.
 */
export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const raw = await req.json().catch(() => null);
  const owner = await ownerFor(userId, raw?.owner);
  if (!owner) return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = body.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "validation" }, { status: 400 });
  const moment = await createMoment(owner, parsed.data);
  return Response.json({ moment, moments: await listMoments(owner) }, { status: 201 });
}
