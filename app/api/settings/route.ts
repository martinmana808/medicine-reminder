import { updateSettings } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { isLang } from "@/lib/i18n";
import { rearmAfterResponse } from "@/lib/wake";

export const dynamic = "force-dynamic";

function validTz(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (body.language !== undefined && !isLang(body.language))
    return Response.json({ error: "invalid language" }, { status: 400 });
  if (body.timezone !== undefined && !validTz(body.timezone))
    return Response.json({ error: "invalid timezone" }, { status: 400 });
  if (body.onboarded !== undefined && typeof body.onboarded !== "boolean")
    return Response.json({ error: "invalid onboarded" }, { status: 400 });
  await updateSettings(userId, {
    language: body.language,
    timezone: body.timezone,
    onboarded: body.onboarded,
  });
  if (body.timezone !== undefined) rearmAfterResponse();
  return Response.json({ ok: true });
}
