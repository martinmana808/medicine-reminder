import { beat, getSettings, lastBeat, sweep, userIdByEmail } from "./repo";
import { sendToUser } from "./push";
import { pruneCare, sendCareAlerts } from "./care";
import { makeActionToken } from "./tokens";
import { fmtTime } from "./format";
import { t } from "./i18n";

const PRIMARY_STALE_MS = 30 * 60_000;
const ALERT_EVERY_MS = 24 * 60 * 60_000;

export type Clock = "qstash" | "vercel";

/**
 * One tick of a reminder clock. Both clocks (QStash every 5 min, Vercel
 * Schedules every 15 min as backup) call this; the sweep is idempotent, so
 * running both never double-sends.
 */
export async function runClock(clock: Clock, now = new Date()) {
  await beat(clock, now);
  const reminders = await sweep(now);

  // One notification per person per dose time: "Your 9:00 medicines: Clopidep, Nidib".
  const groups = new Map<string, typeof reminders>();
  for (const r of reminders) {
    const key = `${r.userId}|${r.scheduledAt.getTime()}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  let sent = 0;
  for (const group of groups.values()) {
    const first = group[0];
    const lang = first.language;
    const { timezone } = await getSettings(first.userId);
    const time = fmtTime(first.scheduledAt, timezone, lang);
    const names = [...new Set(group.map((r) => r.medicineName))];
    const many = group.length > 1;
    let title = many ? t(lang, "push.groupTitle", { time }) : t(lang, "push.title", { name: first.medicineName });
    if (group.some((r) => r.repeat)) title = t(lang, "push.repeatTitle", { title });
    const res = await sendToUser(first.userId, {
      title,
      body: many ? names.join(", ") : t(lang, "push.body", { time }),
      url: "/",
      tag: `slot-${first.scheduledAt.getTime()}`,
      doseId: first.doseId,
      token: makeActionToken({
        u: first.userId,
        m: first.medicineId,
        d: first.doseId,
        ds: group.map((r) => r.doseId),
      }),
      takenLabel: t(lang, many ? "push.tookAll" : "push.taken"),
      snoozeLabel: t(lang, "push.snooze"),
    });
    sent += res.sent;
  }

  // Caregivers: medicines two hours late (sent once per caregiver and item).
  const care = await sendCareAlerts(now).catch((err) => {
    console.error("care alerts failed", err);
    return 0;
  });

  let alerted = false;
  if (clock === "vercel") {
    alerted = await alertIfPrimaryStopped(now);
    await pruneCare(now).catch(() => {});
  }

  return { clock, reminders: reminders.length, sent, care, alerted };
}

/** The backup clock tells the admin once a day if the primary clock went quiet. */
async function alertIfPrimaryStopped(now: Date): Promise<boolean> {
  const admin = process.env.ADMIN_EMAIL;
  if (!admin) return false;
  const primary = await lastBeat("qstash");
  if (primary && now.getTime() - primary.getTime() < PRIMARY_STALE_MS) return false;
  const lastAlert = await lastBeat("alert");
  if (lastAlert && now.getTime() - lastAlert.getTime() < ALERT_EVERY_MS) return false;
  const adminId = await userIdByEmail(admin);
  if (!adminId) return false;
  const { language } = await getSettings(adminId);
  await sendToUser(adminId, {
    title: t(language, "push.clockTitle"),
    body: t(language, "push.clockBody"),
    url: "/",
  });
  await beat("alert", now);
  return true;
}

/** Accepts the cron secret as a header (QStash forward), Bearer (Vercel), or query. */
export function cronAuthorized(req: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const url = new URL(req.url);
  const provided =
    req.headers.get("x-cron-secret") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    url.searchParams.get("secret");
  return provided === expected;
}
