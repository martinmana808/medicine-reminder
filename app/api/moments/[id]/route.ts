import { z } from "zod";
import { deleteMoment, listMoments, moveMoment, updateMoment } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const patch = z.union([
  z.object({ move: z.enum(["up", "down"]) }),
  z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  z.object({
    label: z.string().trim().min(1).max(60).optional(),
    usualTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  }).refine((p) => p.label || p.usualTime),
]);

/** Move up/down, rename a label or change its rough time, or change a time. Returns the new ordered list. */
export async function PATCH(req: Request, { params }: Ctx) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = Number((await params).id);
  const parsed = patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "validation" }, { status: 400 });
  const p = parsed.data;
  const ok = "move" in p ? await moveMoment(userId, id, p.move === "up" ? -1 : 1) : await updateMoment(userId, id, p);
  if (!ok) return Response.json({ error: "conflict" }, { status: 409 });
  rearmAfterResponse(); // a new time moves every medicine at that time
  return Response.json({ moments: await listMoments(userId) });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const r = await deleteMoment(userId, Number((await params).id));
  if (r.kind === "not_found") return Response.json({ error: "not found" }, { status: 404 });
  if (r.kind === "in_use") return Response.json({ error: "in_use", names: r.names }, { status: 409 });
  rearmAfterResponse();
  return Response.json({ moments: await listMoments(userId) });
}
