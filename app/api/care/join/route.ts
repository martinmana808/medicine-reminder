import { z } from "zod";
import { joinCare } from "@/lib/care";
import { apiUserId } from "@/lib/session";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

const body = z.union([
  z.object({ token: z.string().min(16).max(80) }),
  z.object({ code: z.string().regex(/^\d{3}\s?\d{3}$/) }),
]);

/** I scanned or typed someone's code: start looking after them. */
export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid" }, { status: 400 });
  const r = await joinCare(userId, parsed.data);
  if (r.kind === "limited") return Response.json({ error: "limited" }, { status: 429 });
  if (r.kind === "invalid") return Response.json({ error: "invalid" }, { status: 404 });
  if (r.kind === "self") return Response.json({ error: "self" }, { status: 409 });
  rearmAfterResponse(); // the new caregiver may have to hear "not taken"
  return Response.json({ patient: r.patient, already: r.kind === "already" });
}
