import { z } from "zod";
import { removeLink, setNotify } from "@/lib/care";
import { apiUserId } from "@/lib/session";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

const patch = z.object({ patientId: z.string().min(1), notify: z.enum(["all", "missed", "none"]) });
const del = z.union([z.object({ patientId: z.string().min(1) }), z.object({ caregiverId: z.string().min(1) })]);

/** A caregiver picks what they get told about someone. */
export async function PATCH(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400 });
  const ok = await setNotify(userId, parsed.data.patientId, parsed.data.notify);
  if (ok) rearmAfterResponse();
  return Response.json({ ok }, { status: ok ? 200 : 404 });
}

/** Stop looking after someone ({patientId}), or stop someone looking after me ({caregiverId}). */
export async function DELETE(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = del.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400 });
  const ok = await removeLink(userId, parsed.data);
  return Response.json({ ok }, { status: ok ? 200 : 404 });
}
