import { beat, getSettings, lastBeat, sweep, userIdByEmail } from "./repo";
import { sendToUser, type PushPayload } from "./push";
import { pruneCare, sendCareAlerts } from "./care";
import { armClock, qstashPublish, type Publish } from "./wake";
import { makeActionToken } from "./tokens";
import { fmtTime } from "./format";
import { t } from "./i18n";

/** QStash rings at least every 3 hours (its schedule), plus at every dose. */
const PRIMARY_STALE_MS = 4 * 60 * 60_000;
const ALERT_EVERY_MS = 24 * 60 * 60_000;

export type Clock = "qstash" | "vercel";

type Send = (userId: string, payload: PushPayload) => Promise<{ sent: number }>;

/**
 * One tick of a reminder clock. QStash rings when something is due (each tick
 * arms the next one, see wake.ts) and every 3 hours; Vercel Schedules every 3
 * hours as backup. The sweep is idempotent, so running both never double-sends.
 */
export async function runClock(
  clock: Clock,
  now = new Date(),
  { publish = qstashPublish, send = sendToUser }: { publish?: Publish; send?: Send } = {},
) {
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
    const res = await send(first.userId, {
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
  const care = await sendCareAlerts(now, send).catch((err) => {
    console.error("care alerts failed", err);
    return 0;
  });

  let alerted = false;
  if (clock === "vercel") {
    alerted = await alertIfPrimaryStopped(now, send);
    await pruneCare(now).catch(() => {});
  }

  // Ring again when the next thing is due.
  const wake = await armClock(now, now, publish).catch((err) => {
    console.error("arming the reminder clock failed", err);
    return null;
  });

  return { clock, reminders: reminders.length, sent, care, alerted, wake: wake?.toISOString() ?? null };
}

/** The backup clock tells the admin once a day if the primary clock went quiet. */
async function alertIfPrimaryStopped(now: Date, send: Send): Promise<boolean> {
  const admin = process.env.ADMIN_EMAIL;
  if (!admin) return false;
  const primary = await lastBeat("qstash");
  if (primary && now.getTime() - primary.getTime() < PRIMARY_STALE_MS) return false;
  const lastAlert = await lastBeat("alert");
  if (lastAlert && now.getTime() - lastAlert.getTime() < ALERT_EVERY_MS) return false;
  const adminId = await userIdByEmail(admin);
  if (!adminId) return false;
  const { language } = await getSettings(adminId);
  await send(adminId, {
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
