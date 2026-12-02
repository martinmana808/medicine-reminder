import { actionSchema, applyAction } from "@/lib/actions";
import { apiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const userId = await apiUserId(req);
  const { status, body: out } = await applyAction(parsed.data, userId);
  return Response.json(out, { status });
}
