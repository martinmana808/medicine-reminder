/**
 * Integration tests for the dose engine against a LOCAL Postgres test database
 * (never production). Run `createdb meds_test` and
 * `DATABASE_URL=postgres://localhost:5432/meds_test npm run migrate` once.
 * Skipped when TEST_DATABASE_URL is not set.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;
if (TEST_DB) process.env.DATABASE_URL = TEST_DB;

const repo = await import("./repo");
const db = await import("./db");

const A = "user-a";
const B = "user-b";
const at = (s: string) => new Date(s);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

async function nextOf(userId: string, id: number) {
  return (await repo.getMedicine(userId, id))!.nextDueAt;
}
async function dosesOf(id: number) {
  return db.query<{ scheduled_at: Date; status: string; time_entered: boolean }>(
    "select scheduled_at, status, time_entered from doses where medicine_id = $1 order by scheduled_at",
    [id],
  );
}
async function every8h(userId = A, start = "2026-06-01T09:00:00Z", days: number | null = null) {
  return repo.createMedicine(
    userId,
    {
      name: "Amoxicillin",
      type: "interval",
      intervalHours: 8,
      dailyTimes: null,
      startAt: at(start),
      durationDays: days,
    },
    at(start),
  );
}

describe.skipIf(!TEST_DB)("dose engine (local test database)", () => {
  beforeEach(async () => {
    if (!TEST_DB?.includes("localhost")) throw new Error("tests only run against localhost");
    await db.query(`delete from "user"`);
    await db.query("delete from client_actions");
    await db.query("delete from heartbeat");
    for (const id of [A, B]) {
      await db.query(
        `insert into "user" (id, name, email, "emailVerified") values ($1, $1, $1 || '@test.local', true)`,
        [id],
      );
      await repo.updateSettings(id, { timezone: "UTC", language: "en" });
    }
  });
  afterAll(async () => {
    await db.getPool().end();
  });

  it("keeps reminding when doses are never marked (the old stuck-reminder bug)", async () => {
    const med = await every8h();
    const r1 = await repo.sweep(at("2026-06-01T09:00:00Z"));
    const r2 = await repo.sweep(at("2026-06-01T17:00:00Z"));
    const r3 = await repo.sweep(at("2026-06-02T01:00:00Z"));
    expect([r1, r2, r3].map((r) => r.length)).toEqual([1, 1, 1]);
    const rows = await dosesOf(med.id);
    expect(rows.map((r) => r.status)).toEqual(["missed", "missed", "due"]);
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-02T09:00:00.000Z");
  });

  it("does not send the same reminder twice when two clocks run together", async () => {
    await every8h();
    const r1 = await repo.sweep(at("2026-06-01T09:01:00Z"));
    const r2 = await repo.sweep(at("2026-06-01T09:02:00Z"));
    expect(r1.length + r2.length).toBe(1);
  });

  it("rule C: plain Taken late keeps the plan (09:00 tapped 10:00 → 17:00)", async () => {
    const med = await every8h();
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    const res = await repo.takeMedicine(A, med.id, at("2026-06-01T10:00:00Z"), false, at("2026-06-01T10:00:00Z"));
    expect(res.kind).toBe("taken");
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-01T17:00:00.000Z");
  });

  it("rule C: Taken at 10:00 moves the plan (→ 18:00)", async () => {
    const med = await every8h();
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    await repo.takeMedicine(A, med.id, at("2026-06-01T10:00:00Z"), true, at("2026-06-01T12:00:00Z"));
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-01T18:00:00.000Z");
    expect(await repo.sweep(at("2026-06-01T17:00:00Z"))).toHaveLength(0);
    expect(await repo.sweep(at("2026-06-01T18:00:00Z"))).toHaveLength(1);
  });

  it("closest dose: 09:00 unmarked, Taken at 16:30 counts as the 17:00 dose", async () => {
    const med = await every8h();
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    const res = await repo.takeMedicine(A, med.id, at("2026-06-01T16:30:00Z"), false, at("2026-06-01T16:30:00Z"));
    expect(res.kind === "taken" && iso(res.scheduledAt)).toBe("2026-06-01T17:00:00.000Z");
    const rows = await dosesOf(med.id);
    expect(rows.map((r) => [iso(r.scheduled_at), r.status])).toEqual([
      ["2026-06-01T09:00:00.000Z", "missed"],
      ["2026-06-01T17:00:00.000Z", "taken"],
    ]);
    // No 17:00 reminder (already taken), plan continues at 01:00.
    expect(await repo.sweep(at("2026-06-01T17:00:00Z"))).toHaveLength(0);
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-02T01:00:00.000Z");
  });

  it("a second tap is 'already taken', not a double dose", async () => {
    const med = await every8h();
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    await repo.takeMedicine(A, med.id, at("2026-06-01T09:05:00Z"), false, at("2026-06-01T09:05:00Z"));
    const again = await repo.takeMedicine(A, med.id, at("2026-06-01T10:00:00Z"), false, at("2026-06-01T10:00:00Z"));
    expect(again.kind).toBe("already");
    expect(await dosesOf(med.id)).toHaveLength(1);
  });

  it("catches up after the clock was down for days: one reminder, no backlog", async () => {
    const med = await every8h();
    const r = await repo.sweep(at("2026-06-04T10:00:00Z"));
    expect(r).toHaveLength(1);
    expect(iso(r[0].scheduledAt)).toBe("2026-06-04T09:00:00.000Z");
    expect(await dosesOf(med.id)).toHaveLength(1);
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-04T17:00:00.000Z");
  });

  it("a course ends: no reminders after its last day", async () => {
    const med = await every8h(A, "2026-06-01T09:00:00Z", 1); // ends 2026-06-02T09:00
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    await repo.sweep(at("2026-06-01T17:00:00Z"));
    await repo.sweep(at("2026-06-02T01:00:00Z"));
    await repo.sweep(at("2026-06-02T09:00:00Z"));
    const m = await repo.getMedicine(A, med.id);
    expect(m!.active).toBe(false);
    expect(await repo.sweep(at("2026-06-02T17:00:00Z"))).toHaveLength(0);
  });

  it("undo last take puts the plan back", async () => {
    const med = await every8h();
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    await repo.takeMedicine(A, med.id, at("2026-06-01T10:00:00Z"), true, at("2026-06-01T10:00:00Z"));
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-01T18:00:00.000Z");
    expect(await repo.undoLastTake(A, med.id, at("2026-06-01T10:01:00Z"))).toBe(true);
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-01T17:00:00.000Z");
    expect((await dosesOf(med.id))[0].status).toBe("due");
  });

  it("undo of an early take removes it", async () => {
    const med = await every8h();
    await repo.sweep(at("2026-06-01T09:00:00Z"));
    await repo.takeMedicine(A, med.id, at("2026-06-01T09:00:00Z"), false, at("2026-06-01T09:00:00Z"));
    await repo.takeMedicine(A, med.id, at("2026-06-01T16:00:00Z"), false, at("2026-06-01T16:00:00Z"));
    expect(await dosesOf(med.id)).toHaveLength(2);
    await repo.undoLastTake(A, med.id, at("2026-06-01T16:01:00Z"));
    expect(await dosesOf(med.id)).toHaveLength(1);
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-01T17:00:00.000Z");
  });

  it("snooze re-sends the same dose's reminder", async () => {
    const med = await every8h();
    const [r] = await repo.sweep(at("2026-06-01T09:00:00Z"));
    expect(await repo.snoozeDose(A, r.doseId, 10, at("2026-06-01T09:01:00Z"))).toBe(true);
    expect(await repo.sweep(at("2026-06-01T09:05:00Z"))).toHaveLength(0);
    const again = await repo.sweep(at("2026-06-01T09:12:00Z"));
    expect(again.map((x) => x.doseId)).toEqual([r.doseId]);
    expect(await dosesOf(med.id)).toHaveLength(1);
  });

  it("history: marking an old missed dose doesn't move the plan", async () => {
    const med = await every8h();
    const [first] = await repo.sweep(at("2026-06-01T09:00:00Z"));
    await repo.sweep(at("2026-06-01T17:00:00Z"));
    await repo.markDoseTaken(A, first.doseId, at("2026-06-01T11:00:00Z"), at("2026-06-01T20:00:00Z"));
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-02T01:00:00.000Z");
  });

  it("fixed times never move, even with Taken at…", async () => {
    const med = await repo.createMedicine(
      A,
      {
        name: "Enalapril",
        type: "daily",
        intervalHours: null,
        dailyTimes: ["08:00", "20:00"],
        startAt: at("2026-06-01T07:00:00Z"),
        durationDays: null,
      },
      at("2026-06-01T07:00:00Z"),
    );
    await repo.sweep(at("2026-06-01T08:00:00Z"));
    await repo.takeMedicine(A, med.id, at("2026-06-01T10:30:00Z"), true, at("2026-06-01T10:30:00Z"));
    expect(iso(await nextOf(A, med.id))).toBe("2026-06-01T20:00:00.000Z");
  });

  it("people only ever see and change their own medicines", async () => {
    const med = await every8h(A);
    expect(await repo.listMedicines(B)).toHaveLength(0);
    expect(await repo.getMedicine(B, med.id)).toBeNull();
    expect((await repo.takeMedicine(B, med.id, at("2026-06-01T09:00:00Z"), false)).kind).toBe("not_found");
    expect(await repo.deleteMedicine(B, med.id)).toBe(false);
    const [r] = await repo.sweep(at("2026-06-01T09:00:00Z"));
    expect(r.userId).toBe(A);
    expect(await repo.markDoseTaken(B, r.doseId, null)).toBe(false);
    expect(await repo.snoozeDose(B, r.doseId, 10)).toBe(false);
  });

  it("replayed offline actions are applied once", async () => {
    expect(await repo.claimAction("act-1", A)).toBe(true);
    expect(await repo.claimAction("act-1", A)).toBe(false);
  });
});
