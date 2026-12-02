import { DateTime } from "luxon";

/**
 * Pure scheduling logic for medicine doses. No database, no clock: every
 * function takes `now` (and the user's timezone) explicitly, so it is fully
 * deterministic and testable.
 *
 * Two kinds of medicine:
 *  - "interval": every `intervalHours` hours.
 *  - "daily":    one or more fixed clock times a day, in the user's timezone.
 *
 * Rule C (every-X-hours medicines):
 *  - a plain "Taken" keeps the plan (the plan counts from the scheduled slot);
 *  - "Taken at…" with a time entered moves the plan (it counts from that time);
 *  - a dose never marked keeps the plan (counts from its scheduled slot).
 * Fixed-time medicines never move.
 */
export interface ScheduleSpec {
  type: "interval" | "daily";
  intervalHours: number | null;
  dailyTimes: string[] | null; // e.g. ["08:00", "20:00"]
}

export type DoseStatus = "due" | "taken" | "missed";

export interface DoseLike {
  scheduledAt: Date;
  status: DoseStatus;
  takenAt: Date | null;
  /** True when the person entered the time ("Taken at…"), false for a plain tap. */
  timeEntered: boolean;
}

const HOUR_MS = 3_600_000;

/** A slot this recently in the past still counts as "now" when a medicine is added. */
export const START_GRACE_MS = 30 * 60_000;

function intervalMs(spec: ScheduleSpec): number {
  return spec.intervalHours! * HOUR_MS;
}

/** The soonest instant strictly after `after` whose local time matches one of `times`. */
export function nextDailyOccurrence(after: Date, times: string[], tz: string): Date {
  const sorted = [...times].sort();
  const base = DateTime.fromJSDate(after, { zone: tz });
  for (let offset = 0; offset <= 2; offset++) {
    const day = base.plus({ days: offset });
    for (const t of sorted) {
      const [hh, mm] = t.split(":").map(Number);
      const cand = day.set({ hour: hh, minute: mm, second: 0, millisecond: 0 });
      if (cand.toMillis() > after.getTime()) return cand.toUTC().toJSDate();
    }
  }
  throw new Error("nextDailyOccurrence: no occurrence found");
}

/** What the plan counts from after this dose (see rule C above). */
export function planAnchor(spec: ScheduleSpec, d: DoseLike): Date {
  if (spec.type === "interval" && d.status === "taken" && d.timeEntered && d.takenAt) {
    return d.takenAt;
  }
  return d.scheduledAt;
}

/** The next slot on the plan after `anchor`. */
export function slotAfter(spec: ScheduleSpec, anchor: Date, tz: string): Date {
  if (spec.type === "interval") return new Date(anchor.getTime() + intervalMs(spec));
  return nextDailyOccurrence(anchor, spec.dailyTimes!, tz);
}

/**
 * First reminder for a new or edited medicine: the earliest slot on its plan
 * that is at or after the start and no more than START_GRACE_MS in the past.
 * A start date in the past is never back-filled.
 */
export function firstSlot(spec: ScheduleSpec, startAt: Date, now: Date, tz: string): Date {
  const floor = Math.max(startAt.getTime(), now.getTime() - START_GRACE_MS);
  if (spec.type === "interval") {
    const step = intervalMs(spec);
    if (startAt.getTime() >= floor) return startAt;
    const k = Math.ceil((floor - startAt.getTime()) / step);
    return new Date(startAt.getTime() + k * step);
  }
  return nextDailyOccurrence(new Date(floor - 1), spec.dailyTimes!, tz);
}

/**
 * The single source of truth for a medicine's next dose, derived from the most
 * recent dose slot (whatever its status). Never returns a time at or before
 * that slot, so the plan always moves forward.
 */
export function nextDue(
  spec: ScheduleSpec,
  startAt: Date,
  latest: DoseLike | null,
  now: Date,
  tz: string,
): Date {
  if (!latest) return firstSlot(spec, startAt, now, tz);
  const cand = slotAfter(spec, planAnchor(spec, latest), tz);
  if (cand.getTime() > latest.scheduledAt.getTime()) return cand;
  return slotAfter(spec, latest.scheduledAt, tz);
}

/**
 * When the reminder clock finds a dose that is due (`due` <= now), it reminds
 * for the most recent slot on the plan at or before now, skipping any slots
 * that passed while no clock was running.
 */
export function catchUpSlot(spec: ScheduleSpec, due: Date, now: Date, tz: string): Date {
  if (due.getTime() >= now.getTime()) return due;
  if (spec.type === "interval") {
    const step = intervalMs(spec);
    const k = Math.floor((now.getTime() - due.getTime()) / step);
    return new Date(due.getTime() + k * step);
  }
  // Daily: jump close to now by whole days first, then walk the clock times.
  let s = due;
  const daysBehind = Math.floor((now.getTime() - due.getTime()) / (24 * HOUR_MS)) - 1;
  if (daysBehind > 0) {
    s = DateTime.fromJSDate(due, { zone: tz }).plus({ days: daysBehind }).toUTC().toJSDate();
  }
  for (let i = 0; i < 1000; i++) {
    const n = nextDailyOccurrence(s, spec.dailyTimes!, tz);
    if (n.getTime() > now.getTime()) break;
    s = n;
  }
  return s;
}

/**
 * Which dose a "Taken" at time `at` counts for: the one whose time is closest.
 * `prev` is the most recent dose slot, `next` the upcoming one. A tie goes to
 * the earlier dose.
 */
export function takeTarget(
  prev: DoseLike | null,
  next: Date | null,
  at: Date,
): "prev" | "next" | null {
  if (!prev && !next) return null;
  if (!prev) return "next";
  if (!next) return "prev";
  const dPrev = Math.abs(at.getTime() - prev.scheduledAt.getTime());
  const dNext = Math.abs(next.getTime() - at.getTime());
  return dNext < dPrev ? "next" : "prev";
}

/** A course is finished once its next dose would fall after the end date. */
export function isCourseFinished(next: Date | null, endAt: Date | null): boolean {
  if (!next || !endAt) return false;
  return next.getTime() > endAt.getTime();
}
