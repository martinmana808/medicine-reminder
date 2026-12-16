import { z } from "zod";
import { medicineOwner, pauseMedicine, resumeMedicine } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { canManage } from "@/lib/care";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

const body = z.object({ paused: z.boolean() });

/** Pause a medicine ({paused: true}) or turn it back on ({paused: false}). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = Number((await params).id);
  const owner = await medicineOwner(id);
  if (!owner || !(await canManage(userId, owner))) return Response.json({ error: "not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "validation" }, { status: 400 });
  const ok = parsed.data.paused ? await pauseMedicine(owner, id) : await resumeMedicine(owner, id);
  if (ok) rearmAfterResponse();
  return ok ? Response.json({ ok: true }) : Response.json({ error: "not found" }, { status: 404 });
}
