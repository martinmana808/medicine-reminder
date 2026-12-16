import { after } from "next/server";
import { nextReminderAt } from "./repo";
import { nextCareDeadline } from "./care";

/**
 * The reminder clock wakes the database only when something is due.
 *
 * Neon's free plan gives 100 compute-hours a month and puts the database to
 * sleep after 5 idle minutes. A clock every 5 minutes kept it awake all day
 * (~160 hours a month). Instead, every clock tick and every change in the app
 * asks QStash for ONE call of the clock at the next time something is due
 * (a dose, a follow-up, a snooze, a caregiver's "not taken"). A QStash
 * schedule every 3 hours, and the Vercel backup clock, keep the chain going if
 * a wake-up is ever lost.
 */

/** Wake a few seconds after the time, so the sweep surely sees it as due. */
export const WAKE_MARGIN_MS = 5_000;
/** Further away than this, the 3-hourly clock arms it later. */
export const WAKE_HORIZON_MS = 24 * 60 * 60_000;
/** After a change, something may already be due (a new medicine within its grace, a lost wake-up): look back this far. */
export const CHANGE_LOOKBACK_MS = 3 * 60 * 60_000;

export type Publish = (at: Date) => Promise<void>;

/** When to call the clock for `next` (null: nothing to arm). */
export function planWake(now: Date, next: Date | null): Date | null {
  if (!next) return null;
  const at = Math.max(next.getTime(), now.getTime()) + WAKE_MARGIN_MS;
  if (at - now.getTime() > WAKE_HORIZON_MS) return null;
  return new Date(at);
}

/** The next time, after `since`, that the clock has something to do. */
export async function nextWakeAt(since: Date): Promise<Date | null> {
  const [reminder, care] = await Promise.all([nextReminderAt(since), nextCareDeadline(since)]);
  if (!reminder) return care;
  if (!care) return reminder;
  return reminder < care ? reminder : care;
}

/** Arms the clock for the next thing due after `since`. Returns when it will ring. */
export async function armClock(now: Date, since: Date, publish: Publish = qstashPublish): Promise<Date | null> {
  const at = planWake(now, await nextWakeAt(since));
  if (at) await publish(at);
  return at;
}

/** After a change in the app (a take, a new medicine, a snooze, a moment moved, a caregiver joined). */
export function armAfterChange(now = new Date(), publish: Publish = qstashPublish): Promise<Date | null> {
  return armClock(now, new Date(now.getTime() - CHANGE_LOOKBACK_MS), publish);
}

/** For API routes that change medicines, doses, moments or caregivers: re-arm once the answer has gone back. */
export function rearmAfterResponse(): void {
  after(() => armAfterChange().then(
    () => undefined,
    (err) => console.error("arming the reminder clock failed", err),
  ));
}

/** Reads QSTASH_TOKEN, QSTASH_URL, CRON_SECRET and BETTER_AUTH_URL (the app's public address). */
type Env = Record<string, string | undefined>;

/** The QStash request for one GET of /api/cron at `at` (null when it can't or mustn't be sent). */
export function qstashRequest(at: Date, env: Env = process.env): { url: string; init: RequestInit } | null {
  const token = env.QSTASH_TOKEN;
  const secret = env.CRON_SECRET;
  const app = env.BETTER_AUTH_URL?.replace(/\/+$/, "");
  if (!token || !secret || !app) return null;
  const { protocol, hostname } = new URL(app);
  if (protocol !== "https:" || hostname === "localhost" || hostname === "127.0.0.1") return null;
  const base = (env.QSTASH_URL ?? "https://qstash.upstash.io").replace(/\/+$/, "");
  const secs = String(Math.ceil(at.getTime() / 1000));
  return {
    url: `${base}/v2/publish/${app}/api/cron`,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Upstash-Method": "GET",
        "Upstash-Not-Before": secs,
        // The clock and a change can arm the same time at once: one call is enough.
        "Upstash-Deduplication-Id": `wake-${secs}`,
        "Upstash-Forward-X-Cron-Secret": secret,
      },
    },
  };
}

/** Asks QStash for the wake-up (tries twice). Does nothing on this computer. */
export async function qstashPublish(at: Date): Promise<void> {
  const req = qstashRequest(at);
  if (!req) return;
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(req.url, req.init).catch((err: unknown) => err as Error);
    if (res instanceof Response && res.ok) return;
    last = res instanceof Response ? `${res.status} ${await res.text().catch(() => "")}` : String(res);
  }
  throw new Error(`QStash wake-up not armed: ${last}`);
}
