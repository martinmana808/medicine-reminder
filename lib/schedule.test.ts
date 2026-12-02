import { describe, it, expect } from "vitest";
import {
  nextDailyOccurrence,
  firstSlot,
  nextDue,
  catchUpSlot,
  takeTarget,
  isCourseFinished,
  type ScheduleSpec,
  type DoseLike,
} from "./schedule";

const interval = (h: number): ScheduleSpec => ({
  type: "interval",
  intervalHours: h,
  dailyTimes: null,
});
const daily = (times: string[]): ScheduleSpec => ({
  type: "daily",
  intervalHours: null,
  dailyTimes: times,
});
const at = (s: string) => new Date(s);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

function dose(
  scheduled: string,
  status: DoseLike["status"],
  takenAt: string | null = null,
  timeEntered = false,
): DoseLike {
  return {
    scheduledAt: at(scheduled),
    status,
    takenAt: takenAt ? at(takenAt) : null,
    timeEntered,
  };
}

describe("nextDailyOccurrence", () => {
  it("returns today's time when it is still ahead", () => {
    expect(iso(nextDailyOccurrence(at("2026-05-29T06:00:00Z"), ["08:00"], "UTC"))).toBe(
      "2026-05-29T08:00:00.000Z",
    );
  });
  it("rolls to tomorrow when today's time already passed", () => {
    expect(iso(nextDailyOccurrence(at("2026-05-29T09:00:00Z"), ["08:00"], "UTC"))).toBe(
      "2026-05-30T08:00:00.000Z",
    );
  });
  it("picks the soonest of several times", () => {
    expect(
      iso(nextDailyOccurrence(at("2026-05-29T09:00:00Z"), ["20:00", "08:00"], "UTC")),
    ).toBe("2026-05-29T20:00:00.000Z");
  });
  it("respects the user's timezone (Buenos Aires, UTC-3)", () => {
    // 10:00 local = 13:00Z; next 20:00 local = 23:00Z
    expect(
      iso(
        nextDailyOccurrence(
          at("2026-05-29T13:00:00Z"),
          ["08:00", "20:00"],
          "America/Buenos_Aires",
        ),
      ),
    ).toBe("2026-05-29T23:00:00.000Z");
  });
});

describe("firstSlot (new or edited medicine)", () => {
  it("interval starting now fires right away", () => {
    const start = at("2026-06-01T10:00:00Z");
    expect(iso(firstSlot(interval(8), start, at("2026-06-01T10:03:00Z"), "UTC"))).toBe(
      "2026-06-01T10:00:00.000Z",
    );
  });
  it("interval starting in the future waits for the start", () => {
    const start = at("2026-06-02T09:00:00Z");
    expect(iso(firstSlot(interval(8), start, at("2026-06-01T10:00:00Z"), "UTC"))).toBe(
      "2026-06-02T09:00:00.000Z",
    );
  });
  it("interval with a past start skips to the next slot on its grid (no back-fill)", () => {
    const start = at("2026-06-01T08:00:00Z");
    // grid 08:00, 16:00, 00:00 … now 10:00 → 16:00
    expect(iso(firstSlot(interval(8), start, at("2026-06-01T10:00:00Z"), "UTC"))).toBe(
      "2026-06-01T16:00:00.000Z",
    );
  });
  it("daily: a time a few minutes ago still counts (grace)", () => {
    const start = at("2026-06-01T00:00:00Z");
    expect(
      iso(firstSlot(daily(["08:00", "20:00"]), start, at("2026-06-01T08:10:00Z"), "UTC")),
    ).toBe("2026-06-01T08:00:00.000Z");
  });
  it("daily: a time long passed rolls forward", () => {
    const start = at("2026-05-01T00:00:00Z");
    expect(
      iso(firstSlot(daily(["08:00", "20:00"]), start, at("2026-06-01T10:00:00Z"), "UTC")),
    ).toBe("2026-06-01T20:00:00.000Z");
  });
});

describe("nextDue — every X hours, rule C", () => {
  const spec = interval(8);
  const start = at("2026-06-01T09:00:00Z");
  const now = at("2026-06-01T10:00:00Z");

  it("plain Taken (late) keeps the plan: 09:00 tapped at 10:00 → 17:00", () => {
    const latest = dose("2026-06-01T09:00:00Z", "taken", "2026-06-01T10:00:00Z", false);
    expect(iso(nextDue(spec, start, latest, now, "UTC"))).toBe("2026-06-01T17:00:00.000Z");
  });

  it("Taken at… (late) moves the plan: took it at 10:00 → 18:00", () => {
    const latest = dose("2026-06-01T09:00:00Z", "taken", "2026-06-01T10:00:00Z", true);
    expect(iso(nextDue(spec, start, latest, now, "UTC"))).toBe("2026-06-01T18:00:00.000Z");
  });

  it("Taken at… (early) moves the plan: took it at 08:30 → 16:30", () => {
    const latest = dose("2026-06-01T09:00:00Z", "taken", "2026-06-01T08:30:00Z", true);
    expect(iso(nextDue(spec, start, latest, now, "UTC"))).toBe("2026-06-01T16:30:00.000Z");
  });

  it("never marked: the plan carries on (regression: reminders used to stop here)", () => {
    const latest = dose("2026-06-01T09:00:00Z", "due");
    const n = nextDue(spec, start, latest, now, "UTC");
    expect(iso(n)).toBe("2026-06-01T17:00:00.000Z");
    expect(n.getTime()).toBeGreaterThan(latest.scheduledAt.getTime());
  });

  it("missed: the plan carries on", () => {
    const latest = dose("2026-06-01T09:00:00Z", "missed");
    expect(iso(nextDue(spec, start, latest, now, "UTC"))).toBe("2026-06-01T17:00:00.000Z");
  });

  it("no doses yet: first slot", () => {
    expect(iso(nextDue(spec, start, null, at("2026-06-01T08:00:00Z"), "UTC"))).toBe(
      "2026-06-01T09:00:00.000Z",
    );
  });

  it("never goes backwards past the latest slot", () => {
    // Odd entry: the 17:00 dose logged as taken at 08:00 → 08:00+8 = 16:00 < 17:00.
    const latest = dose("2026-06-01T17:00:00Z", "taken", "2026-06-01T08:00:00Z", true);
    const n = nextDue(spec, start, latest, now, "UTC");
    expect(n.getTime()).toBeGreaterThan(latest.scheduledAt.getTime());
  });

  it("supports fractional hours", () => {
    const latest = dose("2026-06-01T09:00:00Z", "due");
    expect(iso(nextDue(interval(0.5), start, latest, now, "UTC"))).toBe(
      "2026-06-01T09:30:00.000Z",
    );
  });
});

describe("nextDue — fixed times never move", () => {
  const spec = daily(["08:00", "20:00"]);
  const start = at("2026-06-01T00:00:00Z");
  const now = at("2026-06-01T09:00:00Z");

  it("Taken at… late does not shift the clock", () => {
    const latest = dose("2026-06-01T08:00:00Z", "taken", "2026-06-01T10:30:00Z", true);
    expect(iso(nextDue(spec, start, latest, now, "UTC"))).toBe("2026-06-01T20:00:00.000Z");
  });
  it("never marked: next clock time", () => {
    const latest = dose("2026-06-01T20:00:00Z", "due");
    expect(iso(nextDue(spec, start, latest, now, "UTC"))).toBe("2026-06-02T08:00:00.000Z");
  });
});

describe("catchUpSlot (after the reminder clock was down)", () => {
  it("interval: jumps to the latest slot at or before now", () => {
    // due 09:00 on Jun 1, now Jun 4 10:00, every 8h → slots …, Jun 4 09:00, Jun 4 17:00
    expect(
      iso(catchUpSlot(interval(8), at("2026-06-01T09:00:00Z"), at("2026-06-04T10:00:00Z"), "UTC")),
    ).toBe("2026-06-04T09:00:00.000Z");
  });
  it("interval: on time returns the due slot itself", () => {
    expect(
      iso(catchUpSlot(interval(8), at("2026-06-01T09:00:00Z"), at("2026-06-01T09:02:00Z"), "UTC")),
    ).toBe("2026-06-01T09:00:00.000Z");
  });
  it("daily: jumps across days to the latest clock time", () => {
    expect(
      iso(
        catchUpSlot(
          daily(["08:00", "20:00"]),
          at("2026-06-01T08:00:00Z"),
          at("2026-06-05T21:00:00Z"),
          "UTC",
        ),
      ),
    ).toBe("2026-06-05T20:00:00.000Z");
  });
  it("months behind still returns one slot quickly", () => {
    const s = catchUpSlot(
      interval(0.5),
      at("2026-01-01T00:00:00Z"),
      at("2026-12-01T00:10:00Z"),
      "UTC",
    );
    expect(iso(s)).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("takeTarget (which dose a plain Taken counts for)", () => {
  const prev = dose("2026-06-01T09:00:00Z", "due");
  const next = at("2026-06-01T17:00:00Z");

  it("10:00 → the 09:00 dose (closest)", () => {
    expect(takeTarget(prev, next, at("2026-06-01T10:00:00Z"))).toBe("prev");
  });
  it("16:30 → the 17:00 dose, taken early (closest)", () => {
    expect(takeTarget(prev, next, at("2026-06-01T16:30:00Z"))).toBe("next");
  });
  it("exact middle → the earlier dose", () => {
    expect(takeTarget(prev, next, at("2026-06-01T13:00:00Z"))).toBe("prev");
  });
  it("no dose yet → the upcoming one", () => {
    expect(takeTarget(null, next, at("2026-06-01T08:00:00Z"))).toBe("next");
  });
  it("course finished (no next) → the last one", () => {
    expect(takeTarget(prev, null, at("2026-06-01T20:00:00Z"))).toBe("prev");
  });
  it("nothing at all → null", () => {
    expect(takeTarget(null, null, at("2026-06-01T20:00:00Z"))).toBe(null);
  });
});

describe("isCourseFinished", () => {
  it("is false for ongoing medicines", () => {
    expect(isCourseFinished(at("2030-01-01T00:00:00Z"), null)).toBe(false);
  });
  it("is true once the next dose falls after the end", () => {
    expect(isCourseFinished(at("2026-06-08T09:00:00Z"), at("2026-06-08T08:00:00Z"))).toBe(true);
  });
  it("is false while the next dose is within the course", () => {
    expect(isCourseFinished(at("2026-06-08T07:00:00Z"), at("2026-06-08T08:00:00Z"))).toBe(false);
  });
});
