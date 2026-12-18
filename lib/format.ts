import { DateTime } from "luxon";
import type { Medicine, Moment } from "./types";
import { t, localeOf, type Lang } from "./i18n";
import { momentName } from "./moments-shared";
import { appDayKey, appDayStart } from "./day";

function dt(d: Date | string, tz: string, lang: Lang): DateTime {
  return DateTime.fromJSDate(new Date(d)).setZone(tz).setLocale(localeOf(lang));
}

/** "17:00" — 24-hour clock, never decimals. */
export function fmtTime(d: Date | string, tz: string, lang: Lang = "en"): string {
  return dt(d, tz, lang).toFormat("HH:mm");
}

/** "17:00", "tomorrow 09:00", "yesterday 21:00" or "Mon 3 Jun 09:00". */
export function fmtWhen(d: Date | string, tz: string, now: Date, lang: Lang = "en"): string {
  const x = dt(d, tz, lang);
  // Today, tomorrow and yesterday are app days, which start at 04:00.
  const day = appDayStart(d, tz);
  const today = appDayStart(now, tz);
  const time = x.toFormat("HH:mm");
  if (day.hasSame(today, "day")) return t(lang, "when.today", { time });
  if (day.hasSame(today.plus({ days: 1 }), "day")) return t(lang, "when.tomorrow", { time });
  if (day.hasSame(today.minus({ days: 1 }), "day")) return t(lang, "when.yesterday", { time });
  return `${x.toFormat("ccc d LLL")} ${time}`;
}

/** Day heading for History: "Today", "Yesterday" or "Monday 3 June". */
export function fmtDay(d: Date | string, tz: string, now: Date, lang: Lang = "en"): string {
  const x = appDayStart(d, tz).setLocale(localeOf(lang));
  const today = appDayStart(now, tz);
  if (x.hasSame(today, "day")) return t(lang, "history.today");
  if (x.hasSame(today.minus({ days: 1 }), "day")) return t(lang, "history.yesterday");
  return x.toFormat("cccc d LLLL");
}

/** App day key (yyyy-MM-dd) for grouping: 00:00–03:59 counts for the day before. */
export function dayKey(d: Date | string, tz: string): string {
  return appDayKey(d, tz);
}

function fmtHours(h: number): string {
  return Number.isInteger(h) ? String(h) : `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
}

/** "Every 8 h · until 9 Jun" / "6:00 · With lunch · ongoing". */
export function scheduleSummary(m: Medicine, tz: string, lang: Lang = "en", moments: Moment[] = []): string {
  const named = moments.filter((x) => m.momentIds?.includes(x.id)).map(momentName);
  const how =
    m.type === "interval"
      ? t(lang, "schedule.every", { h: fmtHours(m.intervalHours ?? 0) })
      : named.length
        ? named.join(" · ")
        : t(lang, "schedule.at", { times: (m.dailyTimes ?? []).join(", ") });
  const howLong = m.endAt
    ? t(lang, "schedule.until", { date: dt(m.endAt, tz, lang).toFormat("d LLL") })
    : t(lang, "schedule.ongoing");
  return `${how} · ${howLong}`;
}

/** "Monday 7 December" / "Lunes 7 de diciembre". */
export function fmtLongDay(d: Date, tz: string, lang: Lang): string {
  const s = dt(d, tz, lang).toFormat(lang === "es" ? "cccc d 'de' LLLL" : "cccc d LLLL");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "14 December" / "14 de diciembre". */
export function fmtDate(d: Date, tz: string, lang: Lang): string {
  return dt(d, tz, lang).toFormat(lang === "es" ? "d 'de' LLLL" : "d LLLL");
}
