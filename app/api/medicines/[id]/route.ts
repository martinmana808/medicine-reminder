import { BadInput, deleteMedicine, medicineOwner, updateMedicine } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { canManage } from "@/lib/care";
import { medicineSchema, toCreateInput } from "@/lib/validation";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** The medicine's owner, if this person may change it (their own, or someone they look after). */
async function allowed(userId: string, id: number): Promise<string | null> {
  const owner = await medicineOwner(id);
  return owner && (await canManage(userId, owner)) ? owner : null;
}

export async function PUT(req: Request, { params }: Ctx) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = Number((await params).id);
  const owner = await allowed(userId, id);
  if (!owner) return Response.json({ error: "not found" }, { status: 404 });
  const parsed = medicineSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
  }
  let med;
  try {
    med = await updateMedicine(owner, id, toCreateInput(parsed.data));
  } catch (e) {
    if (e instanceof BadInput) return Response.json({ error: "validation" }, { status: 400 });
    throw e;
  }
  if (!med) return Response.json({ error: "not found" }, { status: 404 });
  rearmAfterResponse();
  return Response.json({ id: med.id });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = Number((await params).id);
  const owner = await allowed(userId, id);
  const ok = owner ? await deleteMedicine(owner, id) : false;
  if (ok) rearmAfterResponse();
  return ok ? Response.json({ ok: true }) : Response.json({ error: "not found" }, { status: 404 });
}
