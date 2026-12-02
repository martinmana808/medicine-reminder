import { sendToUser } from "@/lib/push";
import { getSettings } from "@/lib/repo";
import { apiUserId } from "@/lib/session";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { language } = await getSettings(userId);
  const result = await sendToUser(userId, {
    title: t(language, "push.testTitle"),
    body: t(language, "push.testBody"),
    url: "/",
  });
  return Response.json({ ok: true, ...result });
}
