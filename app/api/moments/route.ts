import { z } from "zod";
import { createMoment, listMoments } from "@/lib/repo";
import { apiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const body = z.union([
  z.object({ time: hhmm }),
  z.object({ label: z.string().trim().min(1).max(60) }),
]);

/** Add a moment of the day (a time or a label). Returns it and the new ordered list. */
export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "validation" }, { status: 400 });
  const moment = await createMoment(userId, parsed.data);
  return Response.json({ moment, moments: await listMoments(userId) }, { status: 201 });
}
