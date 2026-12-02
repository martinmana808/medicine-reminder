import { beat, getSettings, lastBeat, sweep, userIdByEmail } from "./repo";
import { sendToUser } from "./push";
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

  let sent = 0;
  for (const r of reminders) {
    const { timezone } = await getSettings(r.userId);
    const res = await sendToUser(r.userId, {
      title: t(r.language, "push.title", { name: r.medicineName }),
      body: t(r.language, "push.body", { time: fmtTime(r.scheduledAt, timezone, r.language) }),
      url: "/",
      doseId: r.doseId,
      token: makeActionToken({ u: r.userId, m: r.medicineId, d: r.doseId }),
      takenLabel: t(r.language, "push.taken"),
      snoozeLabel: t(r.language, "push.snooze"),
    });
    sent += res.sent;
  }

  let alerted = false;
  if (clock === "vercel") alerted = await alertIfPrimaryStopped(now);

  return { clock, reminders: reminders.length, sent, alerted };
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
