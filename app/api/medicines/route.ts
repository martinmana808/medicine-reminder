import { BadInput, createMedicine } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { ownerFor } from "@/lib/care";
import { medicineSchema, toCreateInput } from "@/lib/validation";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

/** Add a medicine: your own, or (with `owner`) for someone you look after. */
export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const raw = await req.json().catch(() => null);
  const owner = await ownerFor(userId, raw?.owner);
  if (!owner) return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = medicineSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
  }
  const med = await createMedicine(owner, toCreateInput(parsed.data)).catch((e) => {
    if (e instanceof BadInput) return null;
    throw e;
  });
  if (!med) return Response.json({ error: "validation" }, { status: 400 });
  rearmAfterResponse();
  return Response.json({ id: med.id }, { status: 201 });
}
