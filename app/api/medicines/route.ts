import { BadInput, createMedicine } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { medicineSchema, toCreateInput } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = medicineSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
  }
  const med = await createMedicine(userId, toCreateInput(parsed.data)).catch((e) => {
    if (e instanceof BadInput) return null;
    throw e;
  });
  if (!med) return Response.json({ error: "validation" }, { status: 400 });
  return Response.json({ id: med.id }, { status: 201 });
}
