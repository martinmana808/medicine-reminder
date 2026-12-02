import { cronAuthorized, runClock } from "@/lib/reminders";

export const dynamic = "force-dynamic";

/**
 * Backup reminder clock: Vercel Schedules (vercel.json), every 15 minutes.
 * Vercel sends `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json({ ok: true, ...(await runClock("vercel")) });
}
