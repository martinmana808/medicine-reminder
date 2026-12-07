import { BadInput, deleteMedicine, updateMedicine } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { medicineSchema, toCreateInput } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, { params }: Ctx) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const parsed = medicineSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
  }
  let med;
  try {
    med = await updateMedicine(userId, Number(id), toCreateInput(parsed.data));
  } catch (e) {
    if (e instanceof BadInput) return Response.json({ error: "validation" }, { status: 400 });
    throw e;
  }
  if (!med) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ id: med.id });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const ok = await deleteMedicine(userId, Number(id));
  return ok ? Response.json({ ok: true }) : Response.json({ error: "not found" }, { status: 404 });
}
