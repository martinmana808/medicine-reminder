import { after } from "next/server";
import { actionSchema, applyAction } from "@/lib/actions";
import { notifyTaken } from "@/lib/care";
import { apiUserId } from "@/lib/session";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const userId = await apiUserId(req);
  const { status, body: out, userId: owner, taken } = await applyAction(parsed.data, userId);
  // Caregivers who want every take hear about it, after the answer has gone back.
  if (owner && taken?.length) {
    after(() => notifyTaken(owner, taken).catch((err) => console.error("care notify failed", err)));
  }
  // A take, undo or snooze changes when the reminder clock next has to ring.
  if (status < 400) rearmAfterResponse();
  return Response.json(out, { status });
}
