import { describe, it, expect } from "vitest";
import { buildToday, runsOnDay } from "./today";
import type { Dose, Medicine, Moment } from "./types";

const tz = "America/Argentina/Buenos_Aires"; // UTC-3
const at = (s: string) => new Date(s);

const moments: Moment[] = [
  { id: 1, label: null, time: "06:00", usualTime: null, position: 0 },
  { id: 2, label: null, time: "09:00", usualTime: null, position: 1 },
  { id: 3, label: "Con la comida", time: null, usualTime: "13:00", position: 2 },
  { id: 4, label: "Antes de dormir", time: null, usualTime: null, position: 3 },
];

function med(id: number, name: string, momentIds: number[], next: string | null, extra: Partial<Medicine> = {}): Medicine {
  const times = moments.filter((m) => momentIds.includes(m.id) && m.time).map((m) => m.time!);
  return {
    id,
    userId: "a",
    name,
    type: "daily",
    intervalHours: null,
    dailyTimes: times,
    momentIds,
    startAt: at("2026-12-01T03:00:00Z"),
    endAt: null,
    nextDueAt: next ? at(next) : null,
    active: true,
    pausedAt: null,
    createdAt: at("2026-12-01T03:00:00Z"),
    ...extra,
  };
}

describe("today's checklist", () => {
  // Monday 7 Dec 2026, 10:00 in Buenos Aires (13:00 UTC).
  const now = at("2026-12-07T13:00:00Z");
  const levo = med(1, "Levotiroxina", [1], "2026-12-08T09:00:00Z");
  const clopi = med(2, "Clopidep", [2], "2026-12-08T12:00:00Z");
  const nidib = med(3, "Nidib", [2], "2026-12-08T12:00:00Z");
  const islotin = med(4, "Islotin", [3], null);
  const clonagin = med(5, "Clonagin", [4], null);
  const doses: Dose[] = [
    { id: 10, medicineId: 1, scheduledAt: at("2026-12-07T09:00:00Z"), status: "taken", takenAt: at("2026-12-07T09:05:00Z"), timeEntered: false },
    { id: 11, medicineId: 2, scheduledAt: at("2026-12-07T12:00:00Z"), status: "taken", takenAt: at("2026-12-07T12:10:00Z"), timeEntered: false },
    { id: 12, medicineId: 3, scheduledAt: at("2026-12-07T12:00:00Z"), status: "due", takenAt: null, timeEntered: false },
  ];

  it("groups by moment in order, with the right states", () => {
    const { day, groups } = buildToday({
      medicines: [levo, clopi, nidib, islotin, clonagin],
      moments,
      doses,
      checks: [{ medicineId: 4, momentId: 3, day: "2026-12-07", takenAt: at("2026-12-07T16:00:00Z") }],
      now,
      tz,
    });
    expect(day).toBe("2026-12-07");
    expect(groups.map((g) => [g.name, g.state])).toEqual([
      ["6:00", "done"],
      ["9:00", "now"],
      ["Con la comida", "done"],
      ["Antes de dormir", "open"],
    ]);
    const nine = groups[1].rows;
    expect(nine.map((r) => [r.name, r.state, r.canTake])).toEqual([
      ["Clopidep", "taken", false],
      ["Nidib", "due", true],
    ]);
  });

  it("a slot the clock hasn't reached yet is due once its time comes; only the next dose can be taken early", () => {
    const m = med(6, "Two a day", [1, 2], "2026-12-07T09:00:00Z");
    const early = buildToday({ medicines: [m], moments, doses: [], checks: [], now: at("2026-12-07T08:50:00Z"), tz });
    expect(early.groups.map((g) => [g.name, g.rows[0].state, g.rows[0].canTake])).toEqual([
      ["6:00", "upcoming", true],
      ["9:00", "upcoming", false],
    ]);
    const due = buildToday({ medicines: [m], moments, doses: [], checks: [], now: at("2026-12-07T09:02:00Z"), tz });
    expect(due.groups[0].rows[0].state).toBe("due");
  });

  it("a medicine added after a moment's time today doesn't show it", () => {
    const m = med(7, "New", [1, 2], "2026-12-07T12:00:00Z");
    const { groups } = buildToday({ medicines: [m], moments, doses: [], checks: [], now, tz });
    expect(groups.map((g) => g.name)).toEqual(["9:00"]);
  });

  it("two hours past its time, an untaken dose shows as not taken but can still be ticked", () => {
    // 9:00 Buenos Aires = 12:00 UTC. At 10:59 it's still "due"; at 11:00 it's "late".
    const before = buildToday({ medicines: [nidib], moments, doses, checks: [], now: at("2026-12-07T13:59:00Z"), tz });
    expect(before.groups.find((g) => g.name === "9:00")!.rows[0].state).toBe("due");
    const after = buildToday({ medicines: [nidib], moments, doses, checks: [], now: at("2026-12-07T14:00:00Z"), tz });
    const nine = after.groups.find((g) => g.name === "9:00")!;
    expect([nine.state, nine.rows[0].state, nine.rows[0].canTake]).toEqual(["late", "late", true]);
  });

  it("a moment with no exact time goes late two hours after its rough time", () => {
    // "Con la comida" is roughly 13:00 → not taken from 15:00 (18:00 UTC).
    const at1459 = buildToday({ medicines: [islotin], moments, doses: [], checks: [], now: at("2026-12-07T17:59:00Z"), tz });
    expect(at1459.groups[0].rows[0].state).toBe("open");
    const at1500 = buildToday({ medicines: [islotin], moments, doses: [], checks: [], now: at("2026-12-07T18:00:00Z"), tz });
    expect([at1500.groups[0].state, at1500.groups[0].rows[0].state, at1500.groups[0].rows[0].canTake]).toEqual([
      "late",
      "late",
      true,
    ]);
    // Ticked late is just taken.
    const ticked = buildToday({
      medicines: [islotin],
      moments,
      doses: [],
      checks: [{ medicineId: 4, momentId: 3, day: "2026-12-07", takenAt: at("2026-12-07T18:30:00Z") }],
      now: at("2026-12-07T19:00:00Z"),
      tz,
    });
    expect(ticked.groups[0].state).toBe("done");
  });

  it("an older label with no rough time uses a guess from its words", () => {
    // "Antes de dormir" has no rough time saved: guessed 23:00, so late from 01:00 the next day only.
    const night = buildToday({ medicines: [clonagin], moments, doses: [], checks: [], now: at("2026-12-08T02:30:00Z"), tz });
    expect(night.groups[0].rows[0].state).toBe("open");
  });

  it("a paused medicine isn't on the day at all, even with a dose or a tick", () => {
    const paused = { ...nidib, pausedAt: at("2026-12-07T12:30:00Z") };
    const pausedLabel = { ...islotin, pausedAt: at("2026-12-07T12:30:00Z") };
    const { groups } = buildToday({
      medicines: [clopi, paused, pausedLabel],
      moments,
      doses,
      checks: [{ medicineId: 4, momentId: 3, day: "2026-12-07", takenAt: at("2026-12-07T16:00:00Z") }],
      now,
      tz,
    });
    expect(groups.map((g) => [g.name, g.rows.map((r) => r.name)])).toEqual([["9:00", ["Clopidep"]]]);
  });

  it("the day it comes back, a moment that fell inside the pause isn't expected", () => {
    // Paused until 14:00 (17:00 UTC): lunch (13:00) was inside the pause, bedtime wasn't.
    const both = med(9, "Aspirina", [3, 4], null);
    const pauses = [{ medicineId: 9, from: at("2026-12-01T12:00:00Z"), to: at("2026-12-07T17:00:00Z") }];
    const { groups } = buildToday({ medicines: [both], moments, doses: [], checks: [], pauses, now: at("2026-12-07T20:00:00Z"), tz });
    expect(groups.map((g) => [g.name, g.rows[0].state])).toEqual([["Antes de dormir", "open"]]);
    // Ticked anyway: it shows.
    const ticked = buildToday({
      medicines: [both],
      moments,
      doses: [],
      checks: [{ medicineId: 9, momentId: 3, day: "2026-12-07", takenAt: at("2026-12-07T16:00:00Z") }],
      pauses,
      now: at("2026-12-07T20:00:00Z"),
      tz,
    });
    expect(ticked.groups.map((g) => g.name)).toEqual(["Con la comida", "Antes de dormir"]);
  });

  it("label medicines run for their course days only", () => {
    const m = med(8, "Course", [3], null, { startAt: at("2026-12-01T15:00:00Z"), endAt: at("2026-12-08T15:00:00Z") });
    expect(runsOnDay(m, "2026-12-01", tz)).toBe(true);
    expect(runsOnDay(m, "2026-12-07", tz)).toBe(true);
    expect(runsOnDay(m, "2026-12-08", tz)).toBe(false);
    expect(runsOnDay(m, "2026-11-30", tz)).toBe(false);
  });
});
