/**
 * Caregivers, against the LOCAL test database (never production). Skipped when
 * TEST_DATABASE_URL is not set. See repo.test.ts for setting it up.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import type { PushPayload } from "./push";

const TEST_DB = process.env.TEST_DATABASE_URL;
if (TEST_DB) process.env.DATABASE_URL = TEST_DB;

const repo = await import("./repo");
const care = await import("./care");
const db = await import("./db");

const GRANDMA = "grandma";
const CARER = "carer";
const QUIET = "quiet";
const STRANGER = "stranger";
const at = (s: string) => new Date(s);

describe.skipIf(!TEST_DB)("caregivers (local test database)", () => {
  beforeEach(async () => {
    if (!TEST_DB?.includes("localhost")) throw new Error("tests only run against localhost");
    await db.query(`delete from "user"`);
    await db.query("delete from care_tries");
    await db.query("delete from care_alerts");
    for (const [id, name] of [
      [GRANDMA, "Rosa Pérez"],
      [CARER, "Martín Maña"],
      [QUIET, "Ana"],
      [STRANGER, "Someone"],
    ]) {
      await db.query(`insert into "user" (id, name, email, "emailVerified") values ($1, $2, $1 || '@test.local', true)`, [id, name]);
      await repo.updateSettings(id, { timezone: "America/Argentina/Buenos_Aires", language: "es" });
    }
  });
  afterAll(async () => {
    await db.getPool().end();
  });

  function recorder() {
    const sent: { to: string; p: PushPayload }[] = [];
    return { sent, send: async (to: string, p: PushPayload) => void sent.push({ to, p }) };
  }

  it("links by the 6 numbers; the code works once and the same code shows until used", async () => {
    const now = at("2026-12-10T12:00:00Z");
    const inv = await care.createInvite(GRANDMA, now);
    expect(inv.code).toMatch(/^\d{6}$/);
    expect((await care.createInvite(GRANDMA, now)).code).toBe(inv.code);

    const r = await care.joinCare(CARER, { code: inv.code }, now);
    expect(r).toEqual({ kind: "joined", patient: { id: GRANDMA, name: "Rosa" } });
    expect(await care.listPatients(CARER)).toEqual([{ id: GRANDMA, name: "Rosa", notify: "all" }]);
    expect(await care.listCaregivers(GRANDMA)).toEqual([{ id: CARER, name: "Martín", notify: "all" }]);
    expect(await care.isCaregiverOf(CARER, GRANDMA)).toBe(true);
    expect(await care.isCaregiverOf(GRANDMA, CARER)).toBe(false);

    // Used up: the stranger can't reuse it.
    expect((await care.joinCare(STRANGER, { code: inv.code }, now)).kind).toBe("invalid");
    // A new one is different.
    expect((await care.createInvite(GRANDMA, now)).code).not.toBe(inv.code);
  });

  it("links by the QR token; expired and own codes don't work", async () => {
    const now = at("2026-12-10T12:00:00Z");
    const inv = await care.createInvite(GRANDMA, now);
    expect((await care.joinCare(GRANDMA, { token: inv.token }, now)).kind).toBe("self");
    const late = new Date(now.getTime() + 24 * 60 * 60_000 + 1);
    expect((await care.joinCare(CARER, { token: inv.token }, late)).kind).toBe("invalid");
    const fresh = await care.createInvite(GRANDMA, late);
    expect((await care.joinCare(CARER, { token: fresh.token }, late)).kind).toBe("joined");
  });

  it("stops guessing after 10 wrong codes in an hour", async () => {
    const now = at("2026-12-10T12:00:00Z");
    const inv = await care.createInvite(GRANDMA, now);
    for (let i = 0; i < care.MAX_TRIES_PER_HOUR; i++) {
      const wrong = String((Number(inv.code) + 1 + i) % 1_000_000).padStart(6, "0");
      expect((await care.joinCare(STRANGER, { code: wrong }, now)).kind).toBe("invalid");
    }
    expect((await care.joinCare(STRANGER, { code: inv.code }, now)).kind).toBe("limited");
    const hourLater = new Date(now.getTime() + 61 * 60_000);
    expect((await care.joinCare(STRANGER, { code: inv.code }, hourLater)).kind).toBe("joined");
  });

  it("either side can end it; a caregiver picks what they're told", async () => {
    const now = at("2026-12-10T12:00:00Z");
    await care.joinCare(CARER, { code: (await care.createInvite(GRANDMA, now)).code }, now);
    const later = new Date(now.getTime() + 60_000); // listed in the order they joined
    await care.joinCare(QUIET, { code: (await care.createInvite(GRANDMA, later)).code }, later);
    expect(await care.setNotify(CARER, GRANDMA, "missed")).toBe(true);
    expect(await care.setNotify(STRANGER, GRANDMA, "none")).toBe(false);
    expect((await care.listCaregivers(GRANDMA)).map((c) => [c.name, c.notify])).toEqual([
      ["Martín", "missed"],
      ["Ana", "all"],
    ]);
    expect(await care.removeLink(GRANDMA, { caregiverId: QUIET })).toBe(true);
    expect(await care.removeLink(CARER, { patientId: GRANDMA })).toBe(true);
    expect(await care.listCaregivers(GRANDMA)).toEqual([]);
  });

  it("tells caregivers who want every take, one notification per medicine", async () => {
    const now = at("2026-12-10T12:00:00Z");
    await care.joinCare(CARER, { code: (await care.createInvite(GRANDMA, now)).code }, now);
    await care.joinCare(QUIET, { code: (await care.createInvite(GRANDMA, now)).code }, now);
    await care.setNotify(QUIET, GRANDMA, "missed");
    const nine = await repo.createMoment(GRANDMA, { time: "09:00" });
    const start = at("2026-12-10T10:00:00Z");
    const a = await repo.createMedicine(GRANDMA, { name: "Clopidep", type: "daily", intervalHours: null, dailyTimes: null, momentIds: [nine.id], startAt: start, durationDays: null }, start);
    const b = await repo.createMedicine(GRANDMA, { name: "Nidib", type: "daily", intervalHours: null, dailyTimes: null, momentIds: [nine.id], startAt: start, durationDays: null }, start);
    const { sent, send } = recorder();
    const n = await care.notifyTaken(GRANDMA, [
      { medicineId: a.id, at: at("2026-12-10T12:05:00Z") },
      { medicineId: b.id, at: at("2026-12-10T12:05:00Z") },
    ], send);
    expect(n).toBe(2);
    expect(sent.map((s) => [s.to, s.p.title, s.p.body])).toEqual([
      [CARER, "Rosa tomó Clopidep ✓", "A las 9:05"],
      [CARER, "Rosa tomó Nidib ✓", "A las 9:05"],
    ]);
    expect(sent[0].p.url).toBe(`/care/view/${GRANDMA}`);
  });

  it("tells caregivers when a moment is 2 hours late, once, and not about things from before they joined", async () => {
    // Grandma: 9:00 (Clopidep, Nidib) and "Con la comida" at about 13:00 (Islotin).
    const start = at("2026-12-10T10:00:00Z"); // 7:00 in Buenos Aires
    const nine = await repo.createMoment(GRANDMA, { time: "09:00" });
    const lunch = await repo.createMoment(GRANDMA, { label: "Con la comida", usualTime: "13:00" });
    expect(lunch.usualTime).toBe("13:00");
    const mk = (name: string, ids: number[]) =>
      repo.createMedicine(GRANDMA, { name, type: "daily", intervalHours: null, dailyTimes: null, momentIds: ids, startAt: start, durationDays: null }, start);
    const clopi = await mk("Clopidep", [nine.id]);
    await mk("Nidib", [nine.id]);
    await mk("Islotin", [lunch.id]);

    await care.joinCare(CARER, { code: (await care.createInvite(GRANDMA, start)).code }, start);
    await care.joinCare(QUIET, { code: (await care.createInvite(GRANDMA, start)).code }, start);
    await care.setNotify(QUIET, GRANDMA, "none");

    // The clock makes the 9:00 doses; she takes Clopidep only.
    await repo.sweep(at("2026-12-10T12:00:00Z"));
    await repo.takeSlot(GRANDMA, clopi.id, at("2026-12-10T12:00:00Z"), at("2026-12-10T12:03:00Z"));

    const { sent, send } = recorder();
    // 10:59: nothing yet.
    expect(await care.sendCareAlerts(at("2026-12-10T13:59:00Z"), send)).toBe(0);
    // 11:00: Nidib is two hours late.
    expect(await care.sendCareAlerts(at("2026-12-10T14:00:00Z"), send)).toBe(1);
    expect(sent.map((s) => [s.to, s.p.title, s.p.body])).toEqual([[CARER, "Rosa no tomó lo de las 9:00", "Nidib"]]);
    // Both clocks run: never twice.
    expect(await care.sendCareAlerts(at("2026-12-10T14:05:00Z"), send)).toBe(0);

    // 15:00: lunch is two hours late (rough time 13:00).
    expect(await care.sendCareAlerts(at("2026-12-10T18:00:00Z"), send)).toBe(1);
    expect(sent[1].p.title).toBe("Rosa no tomó lo de «Con la comida»");
    expect(sent[1].p.body).toBe("Islotin");

    // A caregiver who joins later isn't told about earlier ones.
    await care.joinCare(STRANGER, { code: (await care.createInvite(GRANDMA, at("2026-12-10T18:30:00Z"))).code }, at("2026-12-10T18:30:00Z"));
    expect(await care.sendCareAlerts(at("2026-12-10T18:35:00Z"), send)).toBe(0);
  });

  it("a caregiver may manage only the people they look after", async () => {
    const now = at("2026-12-10T12:00:00Z");
    await care.joinCare(CARER, { code: (await care.createInvite(GRANDMA, now)).code }, now);
    expect(await care.canManage(CARER, GRANDMA)).toBe(true);
    expect(await care.canManage(GRANDMA, GRANDMA)).toBe(true);
    expect(await care.canManage(GRANDMA, CARER)).toBe(false);
    expect(await care.canManage(STRANGER, GRANDMA)).toBe(false);
    expect(await care.canManage(CARER, null)).toBe(false);
    expect(await care.ownerFor(CARER, GRANDMA)).toBe(GRANDMA);
    expect(await care.ownerFor(CARER, undefined)).toBe(CARER);
    expect(await care.ownerFor(STRANGER, GRANDMA)).toBe(null);
    expect(await care.ownerFor(CARER, 42)).toBe(null);
  });

  it("nobody is told about a paused medicine, nor about a moment that fell inside a pause", async () => {
    const start = at("2026-12-10T10:00:00Z");
    const nine = await repo.createMoment(GRANDMA, { time: "09:00" });
    const lunch = await repo.createMoment(GRANDMA, { label: "Con la comida", usualTime: "13:00" });
    const mk = (name: string, ids: number[]) =>
      repo.createMedicine(GRANDMA, { name, type: "daily", intervalHours: null, dailyTimes: null, momentIds: ids, startAt: start, durationDays: null }, start);
    const aspirina = await mk("Aspirina", [nine.id, lunch.id]);
    await care.joinCare(CARER, { code: (await care.createInvite(GRANDMA, start)).code }, start);
    // The 9:00 dose comes due; at 9:30 the caregiver pauses it.
    await repo.sweep(at("2026-12-10T12:00:00Z"));
    await repo.pauseMedicine(GRANDMA, aspirina.id, at("2026-12-10T12:30:00Z"));
    expect(await care.lateItems(GRANDMA, at("2026-12-10T14:30:00Z"))).toEqual([]);
    expect(await care.lateItems(GRANDMA, at("2026-12-10T18:30:00Z"))).toEqual([]);
    // Back on at 14:00: lunch (13:00) was inside the pause, so still nothing.
    await repo.resumeMedicine(GRANDMA, aspirina.id, at("2026-12-10T17:00:00Z"));
    expect(await care.lateItems(GRANDMA, at("2026-12-10T18:30:00Z"))).toEqual([]);
    // The next day's lunch counts again.
    const next = await care.lateItems(GRANDMA, at("2026-12-11T18:30:00Z"));
    expect(next.map((x) => x.key)).toEqual([`check:${aspirina.id}:${lunch.id}:2026-12-11`]);
  });

  it("a ticked moment or a taken dose is not late", async () => {
    const start = at("2026-12-10T10:00:00Z");
    const lunch = await repo.createMoment(GRANDMA, { label: "Con la comida", usualTime: "13:00" });
    const med = await repo.createMedicine(
      GRANDMA,
      { name: "Islotin", type: "daily", intervalHours: null, dailyTimes: null, momentIds: [lunch.id], startAt: start, durationDays: null },
      start,
    );
    await repo.checkMoment(GRANDMA, med.id, lunch.id, "2026-12-10", at("2026-12-10T16:30:00Z"));
    expect(await care.lateItems(GRANDMA, at("2026-12-10T18:10:00Z"))).toEqual([]);
  });
});
