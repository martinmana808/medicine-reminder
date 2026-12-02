import { cronAuthorized, runClock } from "@/lib/reminders";

export const dynamic = "force-dynamic";

/** Primary reminder clock: Upstash QStash, every 5 minutes. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json({ ok: true, ...(await runClock("qstash")) });
}
