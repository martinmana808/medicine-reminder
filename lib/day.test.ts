import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { appDayKey, appDayStart, atClock } from "./day";
import { buildToday, dayBounds } from "./today";
import { dayKey, fmtDay, fmtWhen } from "./format";
import type { Dose, Medicine, Moment } from "./types";

const tz = "America/Argentina/Buenos_Aires"; // UTC-3, so 04:00 there is 07:00 UTC
const at = (s: string) => new Date(s);

describe("the app day starts at 04:00, not midnight", () => {
  it("00:00 to 03:59 belongs to the day before; 04:00 starts the new day", () => {
    expect(appDayKey(at("2026-12-18T02:59:00Z"), tz)).toBe("2026-12-17"); // 23:59 Thu
    expect(appDayKey(at("2026-12-18T03:00:00Z"), tz)).toBe("2026-12-17"); // 00:00 Fri
    expect(appDayKey(at("2026-12-18T06:59:00Z"), tz)).toBe("2026-12-17"); // 03:59 Fri
    expect(appDayKey(at("2026-12-18T07:00:00Z"), tz)).toBe("2026-12-18"); // 04:00 Fri
  });

  it("Today's bounds run 04:00 to 04:00", () => {
    const { day, start, end } = dayBounds(at("2026-12-18T04:30:00Z"), tz); // 01:30 Fri
    expect(day).toBe("2026-12-17");
    expect(start.toISOString()).toBe("2026-12-17T07:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-18T07:00:00.000Z");
  });

  it("a clock time after midnight is the end of that day, on the next date", () => {
    const thu = appDayStart(at("2026-12-17T15:00:00Z"), tz);
    expect(atClock(thu, "22:00").toISOString()).toBe("2026-12-18T01:00:00.000Z"); // Thu 22:00
    expect(atClock(thu, "01:00").toISOString()).toBe("2026-12-18T04:00:00.000Z"); // Fri 01:00
    expect(atClock(thu, "04:00").toISOString()).toBe("2026-12-17T07:00:00.000Z"); // Thu 04:00
  });

  it("History puts a dose taken after midnight under the evening before", () => {
    const now = at("2026-12-18T15:00:00Z"); // Fri 12:00
    expect(dayKey(at("2026-12-18T04:00:00Z"), tz)).toBe("2026-12-17"); // Fri 01:00
    expect(fmtDay(at("2026-12-18T04:00:00Z"), tz, now, "es")).toBe("Ayer");
    expect(fmtDay(at("2026-12-18T07:30:00Z"), tz, now, "es")).toBe("Hoy");
  });

  it("'today' and 'tomorrow' on dose times follow the same day", () => {
    const late = at("2026-12-18T02:00:00Z"); // Thu 23:00
    expect(fmtWhen(at("2026-12-18T04:00:00Z"), tz, late, "en")).toBe("01:00"); // still today
    const night = at("2026-12-18T04:30:00Z"); // Fri 01:30, still Thursday's day
    expect(fmtWhen(at("2026-12-18T09:00:00Z"), tz, night, "en")).toMatch(/^tomorrow/i); // Fri 06:00
  });

  it("the day key is the same calendar date whatever the zone's offset", () => {
    expect(appDayStart(at("2026-12-17T15:00:00Z"), "Pacific/Auckland").toFormat("yyyy-MM-dd HH:mm")).toBe(
      DateTime.fromISO("2026-12-18T04:00", { zone: "Pacific/Auckland" }).toFormat("yyyy-MM-dd HH:mm"),
    );
  });
});

describe("Today after midnight", () => {
  const moments: Moment[] = [
    { id: 1, label: null, time: "09:00", usualTime: null, position: 0 },
    { id: 2, label: null, time: "22:00", usualTime: null, position: 1 },
    { id: 3, label: "Antes de dormir", time: null, usualTime: null, position: 2 },
  ];
  const med = (id: number, momentIds: number[], next: string | null): Medicine => ({
    id,
    userId: "a",
    name: `Med ${id}`,
    type: "daily",
    intervalHours: null,
    dailyTimes: moments.filter((m) => momentIds.includes(m.id) && m.time).map((m) => m.time!),
    momentIds,
    startAt: at("2026-12-01T15:00:00Z"),
    endAt: null,
    nextDueAt: next ? at(next) : null,
    active: true,
    pausedAt: null,
    createdAt: at("2026-12-01T15:00:00Z"),
  });
  // Thursday's 22:00 dose (Fri 01:00 UTC), reminded and not ticked yet.
  const night = med(1, [2], "2026-12-18T01:00:00Z");
  const due: Dose = { id: 9, medicineId: 1, scheduledAt: at("2026-12-18T01:00:00Z"), status: "due", takenAt: null, timeEntered: false };

  it("at 01:30 Today still shows Thursday, and the 22:00 dose can still be ticked", () => {
    const { day, groups } = buildToday({ medicines: [night], moments, doses: [due], checks: [], now: at("2026-12-18T04:30:00Z"), tz });
    expect(day).toBe("2026-12-17");
    const ten = groups.find((g) => g.name === "22:00")!;
    expect([ten.rows[0].state, ten.rows[0].canTake, ten.rows[0].slotIso]).toEqual(["late", true, "2026-12-18T01:00:00.000Z"]);
  });

  it("a tick for 'Antes de dormir' at 00:30 counts for Thursday", () => {
    const bed = med(2, [3], null);
    const { groups } = buildToday({
      medicines: [bed],
      moments,
      doses: [],
      checks: [{ medicineId: 2, momentId: 3, day: "2026-12-17", takenAt: at("2026-12-18T03:30:00Z") }],
      now: at("2026-12-18T05:00:00Z"), // Fri 02:00
      tz,
    });
    expect(groups[0].rows[0]).toMatchObject({ day: "2026-12-17", state: "taken" });
  });

  it("at 04:00 the new day starts", () => {
    const { day } = buildToday({ medicines: [night], moments, doses: [], checks: [], now: at("2026-12-18T07:00:00Z"), tz });
    expect(day).toBe("2026-12-18");
  });
});
