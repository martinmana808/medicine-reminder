import { DateTime } from "luxon";

/**
 * The app's day starts at 04:00 in the person's time zone, not at midnight
 * (Martín, 18 Dec 2026): both aunties stay up very late, so a dose taken at
 * 1:30 still belongs to the evening before, and Today keeps showing that day
 * until 4:00. Reminders keep their real clock times; only which day a dose, a
 * tick or a heading belongs to moves.
 */
export const DAY_STARTS_AT = 4;

/** 04:00 on the app day that `at` falls in (00:00–03:59 is the day before). */
export function appDayStart(at: Date | string, tz: string): DateTime {
  return DateTime.fromJSDate(new Date(at))
    .setZone(tz)
    .minus({ hours: DAY_STARTS_AT })
    .startOf("day")
    .set({ hour: DAY_STARTS_AT });
}

/** The app day (yyyy-MM-dd) that `at` belongs to. */
export function appDayKey(at: Date | string, tz: string): string {
  return appDayStart(at, tz).toFormat("yyyy-MM-dd");
}

/**
 * That app day at "HH:MM". Times from 00:00 to 03:59 are the end of the day,
 * so they fall on the next calendar date.
 */
export function atClock(dayStart: DateTime, hhmm: string): Date {
  const [h, mi] = hhmm.split(":").map(Number);
  let at = dayStart.set({ hour: h, minute: mi, second: 0, millisecond: 0 });
  if (at < dayStart) at = at.plus({ days: 1 });
  return at.toJSDate();
}
