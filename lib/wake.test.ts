/**
 * The reminder clock wakes the database only when something is due (Neon's
 * free compute runs out if it's woken every 5 minutes). Pure parts always run;
 * the database parts run against the LOCAL test database (never production)
 * and are skipped when TEST_DATABASE_URL is not set. See repo.test.ts.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import type { PushPayload } from "./push";

const TEST_DB = process.env.TEST_DATABASE_URL;
if (TEST_DB) process.env.DATABASE_URL = TEST_DB;

const wake = await import("./wake");
const repo = await import("./repo");
const care = await import("./care");
const reminders = await import("./reminders");
const db = await import("./db");

const at = (s: string) => new Date(s);
const MIN = 60_000;
const BA = "America/Argentina/Buenos_Aires";

describe("planning a wake-up", () => {
  const now = at("2026-12-16T12:00:00Z");

  it("wakes a few seconds after the next thing due", () => {
    expect(wake.planWake(now, at("2026-12-16T14:00:00Z"))).toEqual(at("2026-12-16T14:00:05Z"));
  });

  it("wakes right away when something is already due", () => {
    expect(wake.planWake(now, at("2026-12-16T11:50:00Z"))).toEqual(at("2026-12-16T12:00:05Z"));
  });

  it("plans nothing when nothing is coming, or when it's more than a day away (the 3-hour clock arms it later)", () => {
    expect(wake.planWake(now, null)).toBeNull();
    expect(wake.planWake(now, at("2026-12-17T12:00:06Z"))).toBeNull();
  });
});

describe("asking QStash for the wake-up", () => {
  const env = {
    QSTASH_TOKEN: "tok",
    QSTASH_URL: "https://qstash.example",
    CRON_SECRET: "sec",
    BETTER_AUTH_URL: "https://meds.example",
  };

  it("asks for one GET of the clock at that second, carrying the secret", () => {
    const req = wake.qstashRequest(at("2026-12-16T14:00:05.200Z"), env)!;
    expect(req.url).toBe("https://qstash.example/v2/publish/https://meds.example/api/cron");
    expect(req.init.method).toBe("POST");
    const secs = String(Math.ceil(at("2026-12-16T14:00:05.200Z").getTime() / 1000));
    expect(req.init.headers).toEqual({
      Authorization: "Bearer tok",
      "Upstash-Method": "GET",
      "Upstash-Not-Before": secs,
      "Upstash-Deduplication-Id": `wake-${secs}`,
      "Upstash-Forward-X-Cron-Secret": "sec",
    });
  });

  it("never asks QStash to call this computer, or without its keys", () => {
    const t = at("2026-12-16T14:00:05Z");
    expect(wake.qstashRequest(t, { ...env, BETTER_AUTH_URL: "http://localhost:3000" })).toBeNull();
    expect(wake.qstashRequest(t, { ...env, QSTASH_TOKEN: undefined })).toBeNull();
    expect(wake.qstashRequest(t, { ...env, CRON_SECRET: undefined })).toBeNull();
  });
});

describe.skipIf(!TEST_DB)("when the clock has to wake (local test database)", () => {
  const PATIENT = "patient";
  const CARER = "carer";
  const OTHER = "other";

  beforeEach(async () => {
    if (!TEST_DB?.includes("localhost")) throw new Error("tests only run against localhost");
    await db.query(`delete from "user"`);
    await db.query("delete from care_alerts");
    await db.query("delete from care_tries");
    await db.query("delete from heartbeat");
    for (const id of [PATIENT, CARER, OTHER]) {
      await db.query(
        `insert into "user" (id, name, email, "emailVerified") values ($1, $1, $1 || '@test.local', true)`,
        [id],
      );
      await repo.updateSettings(id, { timezone: BA, language: "es" });
    }
  });
  afterAll(async () => {
    await db.getPool().end();
  });

  // 7:00 in Buenos Aires on 16 Dec.
  const start = at("2026-12-16T10:00:00Z");
  async function dailyAt(userId: string, time: string, name = "Clopidep") {
    const mo = await repo.createMoment(userId, { time });
    return repo.createMedicine(
      userId,
      { name, type: "daily", intervalHours: null, dailyTimes: null, momentIds: [mo.id], startAt: start, durationDays: null },
      start,
    );
  }
  async function link() {
    await care.joinCare(CARER, { code: (await care.createInvite(PATIENT, start)).code }, start);
  }
  function recorder() {
    const times: Date[] = [];
    return { times, publish: async (t: Date) => void times.push(t) };
  }

  it("is the next dose of anyone's medicine", async () => {
    await dailyAt(PATIENT, "09:00");
    await dailyAt(OTHER, "08:00");
    expect(await wake.nextWakeAt(start)).toEqual(at("2026-12-16T11:00:00Z")); // 8:00
  });

  it("ignores a paused medicine", async () => {
    await dailyAt(PATIENT, "09:00");
    const early = await dailyAt(OTHER, "08:00");
    await repo.pauseMedicine(OTHER, early.id, start);
    expect(await wake.nextWakeAt(start)).toEqual(at("2026-12-16T12:00:00Z")); // 9:00
  });

  it("is a dose's follow-up 15 minutes later while it isn't marked, and not once it's taken", async () => {
    const med = await dailyAt(PATIENT, "09:00");
    const nine = at("2026-12-16T12:00:00Z");
    await repo.sweep(nine);
    expect(await wake.nextWakeAt(nine)).toEqual(new Date(nine.getTime() + 15 * MIN));
    await repo.takeSlot(PATIENT, med.id, nine, at("2026-12-16T12:05:00Z"));
    expect(await wake.nextWakeAt(at("2026-12-16T12:05:00Z"))).toEqual(at("2026-12-17T12:00:00Z")); // tomorrow 9:00
  });

  it("for someone with a caregiver, is two hours after a dose that's still not taken", async () => {
    await dailyAt(PATIENT, "09:00");
    await link();
    for (const t of ["12:00", "12:15", "12:30"]) await repo.sweep(at(`2026-12-16T${t}:00Z`));
    expect(await wake.nextWakeAt(at("2026-12-16T12:30:00Z"))).toEqual(at("2026-12-16T14:00:00Z")); // 11:00
  });

  it("without a caregiver (or one told nothing), a dose not taken waits for the next dose", async () => {
    await dailyAt(PATIENT, "09:00");
    await link();
    await care.setNotify(CARER, PATIENT, "none");
    for (const t of ["12:00", "12:15", "12:30"]) await repo.sweep(at(`2026-12-16T${t}:00Z`));
    expect(await wake.nextWakeAt(at("2026-12-16T12:30:00Z"))).toEqual(at("2026-12-17T12:00:00Z"));
  });

  it("for someone with a caregiver, is two hours after a label moment's usual time, until it's ticked", async () => {
    const lunch = await repo.createMoment(PATIENT, { label: "Con la comida", usualTime: "13:00" });
    const med = await repo.createMedicine(
      PATIENT,
      { name: "Islotin", type: "daily", intervalHours: null, dailyTimes: null, momentIds: [lunch.id], startAt: start, durationDays: null },
      start,
    );
    await link();
    const noon = at("2026-12-16T15:00:00Z"); // 12:00
    expect(await wake.nextWakeAt(noon)).toEqual(at("2026-12-16T18:00:00Z")); // 15:00
    await repo.checkMoment(PATIENT, med.id, lunch.id, "2026-12-16", at("2026-12-16T16:10:00Z"));
    expect(await wake.nextWakeAt(noon)).toEqual(at("2026-12-17T18:00:00Z")); // tomorrow 15:00
  });

  it("arms QStash for the next thing due after a clock tick", async () => {
    await dailyAt(PATIENT, "09:00");
    const { times, publish } = recorder();
    const res = await reminders.runClock("qstash", start, { publish });
    expect(times).toEqual([at("2026-12-16T12:00:05Z")]);
    expect(res.wake).toBe("2026-12-16T12:00:05.000Z");
  });

  it("after a change in the app, wakes right away for something already due (a new medicine within its grace)", async () => {
    const now = at("2026-12-16T12:10:00Z"); // 9:10: the 9:00 dose still counts
    const mo = await repo.createMoment(PATIENT, { time: "09:00" });
    await repo.createMedicine(
      PATIENT,
      { name: "Nidib", type: "daily", intervalHours: null, dailyTimes: null, momentIds: [mo.id], startAt: start, durationDays: null },
      now,
    );
    const { times, publish } = recorder();
    await wake.armAfterChange(now, publish);
    expect(times).toEqual([new Date(now.getTime() + 5_000)]);
  });

  it("the backup clock only raises the alarm after 4 hours without the primary clock", async () => {
    process.env.ADMIN_EMAIL = `${PATIENT}@test.local`;
    try {
      const sent: { to: string; p: PushPayload }[] = [];
      const send = async (to: string, p: PushPayload) => {
        sent.push({ to, p });
        return { sent: 1, removed: 0 };
      };
      const publish = async () => {};
      const noon = at("2026-12-16T15:00:00Z");
      await repo.beat("qstash", new Date(noon.getTime() - 3 * 60 * MIN));
      expect((await reminders.runClock("vercel", noon, { publish, send })).alerted).toBe(false);
      await repo.beat("qstash", new Date(noon.getTime() - 5 * 60 * MIN));
      expect((await reminders.runClock("vercel", noon, { publish, send })).alerted).toBe(true);
      expect(sent.map((s) => s.to)).toEqual([PATIENT]);
    } finally {
      delete process.env.ADMIN_EMAIL;
    }
  });
});
