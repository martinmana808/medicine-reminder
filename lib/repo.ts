import type { PoolClient } from "pg";
import { query, tx } from "./db";
import {
  catchUpSlot,
  firstSlot,
  isCourseFinished,
  nextDue,
  takeTarget,
  type DoseLike,
  type ScheduleSpec,
} from "./schedule";
import type {
  Check,
  CreateMedicineInput,
  Dose,
  Pause,
  DoseWithMedicine,
  Medicine,
  Moment,
  PushSubscriptionRecord,
  UserSettings,
} from "./types";
import { isLang, type Lang } from "./i18n";
import { placementIndex, roughTime, timeMinutes } from "./moments-shared";
import { NOT_TAKEN_AFTER_MS } from "./today";

const DAY_MS = 86_400_000;

type Q = Pick<PoolClient, "query">;

type MedicineRow = {
  id: number;
  user_id: string;
  name: string;
  type: "interval" | "daily";
  interval_hours: string | null;
  daily_times: string[] | null;
  moment_ids: number[] | null;
  start_at: Date;
  end_at: Date | null;
  next_due_at: Date | null;
  active: boolean;
  paused_at: Date | null;
  created_at: Date;
};

type DoseRow = {
  id: number;
  medicine_id: number;
  scheduled_at: Date;
  status: "due" | "taken" | "missed";
  taken_at: Date | null;
  time_entered: boolean;
  medicine_name?: string;
};

function toMedicine(r: MedicineRow): Medicine {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    type: r.type,
    intervalHours: r.interval_hours === null ? null : Number(r.interval_hours),
    dailyTimes: r.daily_times,
    momentIds: r.moment_ids,
    startAt: r.start_at,
    endAt: r.end_at,
    nextDueAt: r.next_due_at,
    active: r.active,
    pausedAt: r.paused_at,
    createdAt: r.created_at,
  };
}

function toDose(r: DoseRow): Dose {
  return {
    id: r.id,
    medicineId: r.medicine_id,
    scheduledAt: r.scheduled_at,
    status: r.status,
    takenAt: r.taken_at,
    timeEntered: r.time_entered,
  };
}

export function specOf(m: Pick<Medicine, "type" | "intervalHours" | "dailyTimes">): ScheduleSpec {
  return { type: m.type, intervalHours: m.intervalHours, dailyTimes: m.dailyTimes };
}

/** A daily medicine taken only at label moments has no clock time: no reminders. */
function hasTimes(spec: ScheduleSpec): boolean {
  return spec.type === "interval" || (spec.dailyTimes?.length ?? 0) > 0;
}

/** Next slot and whether the medicine is still running (handles label-only medicines). */
function planState(
  spec: ScheduleSpec,
  startAt: Date,
  endAt: Date | null,
  latest: DoseLike | null,
  now: Date,
  tz: string,
  first = false,
): { next: Date | null; active: boolean } {
  if (!hasTimes(spec)) return { next: null, active: !endAt || now.getTime() <= endAt.getTime() };
  const next = first ? firstSlot(spec, startAt, now, tz) : nextDue(spec, startAt, latest, now, tz);
  const finished = isCourseFinished(next, endAt);
  return { next: finished ? null : next, active: !finished };
}

// ---------- settings ----------

export async function getSettings(userId: string): Promise<UserSettings> {
  const rows = await query<{ timezone: string; language: string; onboarded: boolean }>(
    "select timezone, language, onboarded from user_settings where user_id = $1",
    [userId],
  );
  const r = rows[0];
  return {
    timezone: r?.timezone ?? "UTC",
    language: isLang(r?.language) ? r.language : "en",
    onboarded: r?.onboarded ?? false,
  };
}

export async function updateSettings(
  userId: string,
  patch: Partial<{ timezone: string; language: Lang; onboarded: boolean }>,
): Promise<void> {
  await query(
    `insert into user_settings (user_id, timezone, language, onboarded)
     values ($1, coalesce($2, 'UTC'), coalesce($3, 'en'), coalesce($4, false))
     on conflict (user_id) do update set
       timezone = coalesce($2, user_settings.timezone),
       language = coalesce($3, user_settings.language),
       onboarded = coalesce($4, user_settings.onboarded),
       updated_at = now()`,
    [userId, patch.timezone ?? null, patch.language ?? null, patch.onboarded ?? null],
  );
}

// ---------- medicines ----------

export async function listMedicines(userId: string): Promise<Medicine[]> {
  const rows = await query<MedicineRow>(
    `select * from medicines where user_id = $1
     order by active desc, next_due_at asc nulls last, name asc`,
    [userId],
  );
  return rows.map(toMedicine);
}

export async function getMedicine(userId: string, id: number): Promise<Medicine | null> {
  const rows = await query<MedicineRow>(
    "select * from medicines where id = $1 and user_id = $2",
    [id, userId],
  );
  return rows[0] ? toMedicine(rows[0]) : null;
}

function endOf(input: CreateMedicineInput): Date | null {
  return input.durationDays === null
    ? null
    : new Date(input.startAt.getTime() + input.durationDays * DAY_MS);
}

export async function createMedicine(
  userId: string,
  input: CreateMedicineInput,
  now = new Date(),
): Promise<Medicine> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const daily = await resolveDaily(c, userId, input);
    const spec = specOf({ ...input, dailyTimes: daily.dailyTimes });
    const endAt = endOf(input);
    const { next, active } = planState(spec, input.startAt, endAt, null, now, timezone, true);
    const rows = await c.query<MedicineRow>(
      `insert into medicines
         (user_id, name, type, interval_hours, daily_times, moment_ids, start_at, end_at, next_due_at, active, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       returning *`,
      [
        userId,
        input.name,
        input.type,
        input.intervalHours,
        daily.dailyTimes,
        daily.momentIds,
        input.startAt,
        endAt,
        next,
        active,
        now,
      ],
    );
    return toMedicine(rows.rows[0]);
  });
}

/**
 * Daily medicines: the moments must belong to the person; their clock times
 * become daily_times. Old-style input with only times gets time moments made
 * for it, so every daily medicine shows up under its moments on Today.
 */
async function resolveDaily(
  c: Q,
  userId: string,
  input: CreateMedicineInput,
): Promise<{ dailyTimes: string[] | null; momentIds: number[] | null }> {
  if (input.type !== "daily") return { dailyTimes: null, momentIds: null };
  let ids = input.momentIds ?? [];
  if (!ids.length) {
    ids = [];
    for (const time of input.dailyTimes ?? []) ids.push((await ensureTimeMoment(c, userId, time)).id);
  }
  const r = await c.query<MomentRow>("select * from moments where user_id = $1 and id = any($2::int[])", [
    userId,
    ids,
  ]);
  if (r.rows.length !== ids.length || ids.length === 0) throw new BadInput("unknown moment");
  const times = r.rows.map((m) => m.time).filter((t): t is string => !!t).sort();
  return { dailyTimes: times, momentIds: ids };
}

export class BadInput extends Error {}

export async function updateMedicine(
  userId: string,
  id: number,
  input: CreateMedicineInput,
  now = new Date(),
): Promise<Medicine | null> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const lock = await c.query<MedicineRow>(
      "select * from medicines where id = $1 and user_id = $2 for update",
      [id, userId],
    );
    if (!lock.rows[0]) return null;
    const daily = await resolveDaily(c, userId, input);
    const spec = specOf({ ...input, dailyTimes: daily.dailyTimes });
    const latest = await latestDose(c, id);
    const endAt = endOf(input);
    let { next, active } = planState(spec, input.startAt, endAt, null, now, timezone, true);
    if (next && latest && next.getTime() <= latest.scheduledAt.getTime()) {
      ({ next, active } = planState(spec, input.startAt, endAt, latest, now, timezone));
    }
    // A paused medicine keeps no next dose; resuming plans it again.
    const rows = await c.query<MedicineRow>(
      `update medicines set
         name = $3, type = $4, interval_hours = $5, daily_times = $6, moment_ids = $11,
         start_at = $7, end_at = $8, active = $10,
         next_due_at = case when paused_at is null then $9::timestamptz else null end
       where id = $1 and user_id = $2
       returning *`,
      [
        id,
        userId,
        input.name,
        input.type,
        input.intervalHours,
        daily.dailyTimes,
        input.startAt,
        endAt,
        next,
        active,
        daily.momentIds,
      ],
    );
    return toMedicine(rows.rows[0]);
  });
}

export async function deleteMedicine(userId: string, id: number): Promise<boolean> {
  const rows = await query("delete from medicines where id = $1 and user_id = $2 returning id", [
    id,
    userId,
  ]);
  return rows.length > 0;
}

/** Whose medicine this is (for checking a caregiver may change it). */
export async function medicineOwner(id: number): Promise<string | null> {
  if (!Number.isSafeInteger(id)) return null;
  const rows = await query<{ user_id: string }>("select user_id from medicines where id = $1", [id]);
  return rows[0]?.user_id ?? null;
}

/**
 * Pause a medicine (e.g. no aspirin the week before surgery): no reminders,
 * off Today, nothing deleted. A dose that came due in the last two hours and
 * wasn't taken is dropped (she's been told not to take it); older ones stay
 * as not taken.
 */
export async function pauseMedicine(userId: string, id: number, now = new Date()): Promise<boolean> {
  return tx(async (c) => {
    const med = await lockMedicine(c, userId, id);
    if (!med) return false;
    if (med.pausedAt) return true;
    await c.query(
      "delete from doses where medicine_id = $1 and status = 'due' and scheduled_at > $2",
      [id, new Date(now.getTime() - NOT_TAKEN_AFTER_MS)],
    );
    await c.query("update doses set status = 'missed', remind_at = null where medicine_id = $1 and status = 'due'", [id]);
    await c.query("update medicines set paused_at = $2, next_due_at = null where id = $1", [id, now]);
    return true;
  });
}

/** Back on: the plan starts again from now (the paused days are not caught up). */
export async function resumeMedicine(userId: string, id: number, now = new Date()): Promise<boolean> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const med = await lockMedicine(c, userId, id);
    if (!med) return false;
    if (!med.pausedAt) return true;
    await c.query("insert into medicine_pauses (medicine_id, from_at, to_at) values ($1, $2, $3)", [
      id,
      med.pausedAt,
      now,
    ]);
    const latest = await latestDose(c, id);
    let { next, active } = planState(specOf(med), med.startAt, med.endAt, null, now, timezone, true);
    if (next && latest && next.getTime() <= latest.scheduledAt.getTime()) {
      ({ next, active } = planState(specOf(med), med.startAt, med.endAt, latest, now, timezone));
    }
    await c.query("update medicines set paused_at = null, next_due_at = $2, active = $3 where id = $1", [
      id,
      next,
      active,
    ]);
    return true;
  });
}

/** Finished pauses of a person's medicines that ended after `since`. */
export async function listPauses(userId: string, since: Date): Promise<Pause[]> {
  const rows = await query<{ medicine_id: number; from_at: Date; to_at: Date }>(
    `select p.medicine_id, p.from_at, p.to_at from medicine_pauses p join medicines m on m.id = p.medicine_id
     where m.user_id = $1 and p.to_at > $2`,
    [userId, since],
  );
  return rows.map((r) => ({ medicineId: r.medicine_id, from: r.from_at, to: r.to_at }));
}

// ---------- dose engine (DB side) ----------

async function latestDose(c: Q, medicineId: number): Promise<DoseLike & { id: number } | null> {
  const r = await c.query<DoseRow>(
    "select * from doses where medicine_id = $1 order by scheduled_at desc limit 1",
    [medicineId],
  );
  const row = r.rows[0];
  return row ? { ...toDose(row) } : null;
}

/**
 * THE single place next_due_at is set: derived from the most recent dose slot
 * via the pure `nextDue`. Every mutation calls this afterwards.
 */
async function recompute(c: Q, med: Medicine, tz: string, now: Date): Promise<void> {
  const latest = await latestDose(c, med.id);
  const { next, active } = planState(specOf(med), med.startAt, med.endAt, latest, now, tz);
  await c.query("update medicines set next_due_at = $2, active = $3 where id = $1", [med.id, next, active]);
}

/** Close every still-due dose before `before` as missed. */
async function closeMissed(c: Q, medicineId: number, before: Date): Promise<void> {
  await c.query(
    `update doses set status = 'missed', remind_at = null
     where medicine_id = $1 and status = 'due' and scheduled_at < $2`,
    [medicineId, before],
  );
}

async function lockMedicine(c: Q, userId: string, id: number): Promise<Medicine | null> {
  const r = await c.query<MedicineRow>(
    "select * from medicines where id = $1 and user_id = $2 for update",
    [id, userId],
  );
  return r.rows[0] ? toMedicine(r.rows[0]) : null;
}

export type TakeResult =
  | { kind: "taken"; scheduledAt: Date; takenAt: Date }
  | { kind: "already"; scheduledAt: Date; takenAt: Date | null }
  | { kind: "not_found" };

/**
 * "Taken" for a medicine at time `at`. Counts for the dose whose time is closest
 * to `at` (the latest slot, or the upcoming one taken early). If that dose is
 * already taken, nothing changes. `timeEntered` = the person typed the time.
 */
export async function takeMedicine(
  userId: string,
  medicineId: number,
  at: Date,
  timeEntered: boolean,
  now = new Date(),
): Promise<TakeResult> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const med = await lockMedicine(c, userId, medicineId);
    if (!med) return { kind: "not_found" } as const;
    const prev = await latestDose(c, med.id);
    const target = takeTarget(prev, med.nextDueAt, at);
    if (!target) return { kind: "not_found" } as const;

    let slot: Date;
    if (target === "prev") {
      slot = prev!.scheduledAt;
      if (prev!.status === "taken") {
        return { kind: "already", scheduledAt: slot, takenAt: prev!.takenAt } as const;
      }
      await c.query(
        `update doses set status = 'taken', taken_at = $2, time_entered = $3, remind_at = null
         where id = $1`,
        [prev!.id, at, timeEntered],
      );
    } else {
      slot = med.nextDueAt!;
      await c.query(
        `insert into doses (medicine_id, scheduled_at, status, taken_at, time_entered)
         values ($1, $2, 'taken', $3, $4)
         on conflict (medicine_id, scheduled_at) do update set
           status = 'taken', taken_at = excluded.taken_at,
           time_entered = excluded.time_entered, remind_at = null`,
        [med.id, slot, at, timeEntered],
      );
    }
    await closeMissed(c, med.id, slot);
    await recompute(c, med, timezone, now);
    return { kind: "taken", scheduledAt: slot, takenAt: at } as const;
  });
}

async function lockDose(
  c: Q,
  userId: string,
  doseId: number,
): Promise<{ dose: Dose; med: Medicine } | null> {
  const r = await c.query<MedicineRow & { dose_id: number }>(
    `select m.*, d.id as dose_id from doses d join medicines m on m.id = d.medicine_id
     where d.id = $1 and m.user_id = $2 for update of m`,
    [doseId, userId],
  );
  if (!r.rows[0]) return null;
  const med = toMedicine(r.rows[0]);
  const d = await c.query<DoseRow>("select * from doses where id = $1", [doseId]);
  return { dose: toDose(d.rows[0]), med };
}

/**
 * History correction: mark a specific dose taken. With a time → that time,
 * entered by hand. Without → time unknown, counted as on plan. Only the most
 * recent dose can move the plan (that falls out of `recompute`).
 */
export async function markDoseTaken(
  userId: string,
  doseId: number,
  at: Date | null,
  now = new Date(),
): Promise<boolean> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const found = await lockDose(c, userId, doseId);
    if (!found) return false;
    await c.query(
      `update doses set status = 'taken', taken_at = $2, time_entered = $3, remind_at = null
       where id = $1`,
      [doseId, at ?? found.dose.scheduledAt, at !== null],
    );
    await recompute(c, found.med, timezone, now);
    return true;
  });
}

/** History correction: this dose was not taken. */
export async function unmarkDose(userId: string, doseId: number, now = new Date()): Promise<boolean> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const found = await lockDose(c, userId, doseId);
    if (!found) return false;
    await unmarkLocked(c, found.dose, now);
    await recompute(c, found.med, timezone, now);
    return true;
  });
}

async function unmarkLocked(c: Q, dose: Dose, now: Date): Promise<void> {
  if (dose.scheduledAt.getTime() > now.getTime()) {
    // Taken early, slot not reached yet: just remove it.
    await c.query("delete from doses where id = $1", [dose.id]);
    return;
  }
  const later = await c.query(
    "select 1 from doses where medicine_id = $1 and scheduled_at > $2 limit 1",
    [dose.medicineId, dose.scheduledAt],
  );
  await c.query(
    `update doses set status = $2, taken_at = null, time_entered = false where id = $1`,
    [dose.id, later.rows.length ? "missed" : "due"],
  );
}

export async function deleteDose(userId: string, doseId: number, now = new Date()): Promise<boolean> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const found = await lockDose(c, userId, doseId);
    if (!found) return false;
    await c.query("delete from doses where id = $1", [doseId]);
    await recompute(c, found.med, timezone, now);
    return true;
  });
}

/** "I tapped Taken by accident": revert the most recent take of a medicine. */
export async function undoLastTake(
  userId: string,
  medicineId: number,
  now = new Date(),
): Promise<boolean> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const med = await lockMedicine(c, userId, medicineId);
    if (!med) return false;
    const r = await c.query<DoseRow>(
      `select * from doses where medicine_id = $1 and status = 'taken'
       order by scheduled_at desc limit 1`,
      [medicineId],
    );
    if (!r.rows[0]) return false;
    await unmarkLocked(c, toDose(r.rows[0]), now);
    await recompute(c, med, timezone, now);
    return true;
  });
}

/** Snooze: re-send this dose's reminder in `minutes`. Doesn't move the plan. */
export async function snoozeDose(
  userId: string,
  doseId: number,
  minutes: number,
  now = new Date(),
): Promise<boolean> {
  const rows = await query(
    `update doses d set remind_at = $3
     from medicines m
     where d.id = $1 and m.id = d.medicine_id and m.user_id = $2 and d.status = 'due'
     returning d.id`,
    [doseId, userId, new Date(now.getTime() + minutes * 60_000)],
  );
  return rows.length > 0;
}

// ---------- reading for screens ----------

export async function latestDosePerMedicine(userId: string): Promise<Map<number, Dose>> {
  const rows = await query<DoseRow>(
    `select distinct on (d.medicine_id) d.*
     from doses d join medicines m on m.id = d.medicine_id
     where m.user_id = $1
     order by d.medicine_id, d.scheduled_at desc`,
    [userId],
  );
  return new Map(rows.map((r) => [r.medicine_id, toDose(r)]));
}

/** Last taken dose per medicine (for "last taken 09:05"). */
export async function lastTakenPerMedicine(userId: string): Promise<Map<number, Dose>> {
  const rows = await query<DoseRow>(
    `select distinct on (d.medicine_id) d.*
     from doses d join medicines m on m.id = d.medicine_id
     where m.user_id = $1 and d.status = 'taken'
     order by d.medicine_id, d.scheduled_at desc`,
    [userId],
  );
  return new Map(rows.map((r) => [r.medicine_id, toDose(r)]));
}

/** Doses closed as missed since `since`, newest first. */
export async function recentMissed(userId: string, since: Date): Promise<Dose[]> {
  const rows = await query<DoseRow>(
    `select d.* from doses d join medicines m on m.id = d.medicine_id
     where m.user_id = $1 and m.active and d.status = 'missed' and d.scheduled_at >= $2
     order by d.scheduled_at desc`,
    [userId, since],
  );
  return rows.map(toDose);
}

export async function listHistory(userId: string, limit = 200): Promise<DoseWithMedicine[]> {
  const rows = await query<DoseRow>(
    `select d.*, m.name as medicine_name
     from doses d join medicines m on m.id = d.medicine_id
     where m.user_id = $1
     order by d.scheduled_at desc
     limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({ ...toDose(r), medicineName: r.medicine_name ?? "" }));
}

// ---------- reminder sweep (all users) ----------

export interface DueReminder {
  userId: string;
  language: Lang;
  medicineId: number;
  medicineName: string;
  doseId: number;
  scheduledAt: Date;
  /** A follow-up because the dose still isn't marked (or a snooze ending). */
  repeat: boolean;
}

/** Follow-up reminders for an unmarked dose: every 15 min, at most this many. */
export const NUDGE_EVERY_MS = 15 * 60_000;
export const MAX_NUDGES = 2;

/**
 * One pass of the reminder clock over every user's medicines. Creates the due
 * dose for each medicine whose next dose has arrived (catching up to the latest
 * slot if the clock was down), closes older unmarked doses as missed, and
 * returns what to notify. Also returns snoozed doses whose time has come.
 */
export async function sweep(now = new Date()): Promise<DueReminder[]> {
  const due = await query<MedicineRow & { timezone: string | null; language: string | null }>(
    `select m.*, s.timezone, s.language
     from medicines m left join user_settings s on s.user_id = m.user_id
     where m.active and m.paused_at is null and m.next_due_at is not null and m.next_due_at <= $1`,
    [now],
  );
  const out: DueReminder[] = [];

  for (const row of due) {
    const tz = row.timezone ?? "UTC";
    const language = isLang(row.language) ? row.language : "en";
    const fired = await tx(async (c) => {
      const lock = await c.query<MedicineRow>(
        "select * from medicines where id = $1 for update",
        [row.id],
      );
      const med = lock.rows[0] ? toMedicine(lock.rows[0]) : null;
      if (!med || !med.active || med.pausedAt || !med.nextDueAt || med.nextDueAt > now) return null;

      const slot = catchUpSlot(specOf(med), med.nextDueAt, now, tz);
      if (med.endAt && slot.getTime() > med.endAt.getTime()) {
        await c.query("update medicines set active = false, next_due_at = null where id = $1", [
          med.id,
        ]);
        return null;
      }
      const ins = await c.query<DoseRow>(
        `insert into doses (medicine_id, scheduled_at, status, remind_at) values ($1, $2, 'due', $3)
         on conflict (medicine_id, scheduled_at) do nothing
         returning *`,
        [med.id, slot, new Date(Math.max(slot.getTime(), now.getTime()) + NUDGE_EVERY_MS)],
      );
      await closeMissed(c, med.id, slot);
      await recompute(c, med, tz, now);
      const d = ins.rows[0];
      return d ? { doseId: d.id, scheduledAt: d.scheduled_at, name: med.name, userId: med.userId } : null;
    });
    if (fired) {
      out.push({
        userId: fired.userId,
        language,
        medicineId: row.id,
        medicineName: fired.name,
        doseId: fired.doseId,
        scheduledAt: fired.scheduledAt,
        repeat: false,
      });
    }
  }

  // Follow-ups for doses still not marked, and snoozes whose time has come.
  // One that is long overdue (the clock was down) is dropped, not sent late.
  await query(
    `update doses set remind_at = null
     where remind_at is not null and remind_at < $1::timestamptz - interval '30 minutes'`,
    [now],
  );
  const again = await query<DoseRow & { user_id: string; language: string | null }>(
    `update doses d set
       nudges = d.nudges + 1,
       remind_at = case when d.nudges + 1 < $2 then $1::timestamptz + $3 * interval '1 millisecond' else null end
     from medicines m left join user_settings s on s.user_id = m.user_id
     where m.id = d.medicine_id and d.remind_at is not null and d.remind_at <= $1
       and d.status = 'due' and m.paused_at is null
     returning d.*, m.user_id, m.name as medicine_name, s.language`,
    [now, MAX_NUDGES, NUDGE_EVERY_MS],
  );
  for (const r of again) {
    out.push({
      userId: r.user_id,
      language: isLang(r.language) ? r.language : "en",
      medicineId: r.medicine_id,
      medicineName: r.medicine_name ?? "",
      doseId: r.id,
      scheduledAt: r.scheduled_at,
      repeat: true,
    });
  }

  // Label-only medicines have no next dose; they finish on their end date.
  await query(
    `update medicines set active = false
     where active and next_due_at is null and end_at is not null and end_at < $1`,
    [now],
  );
  return out;
}

/**
 * The next time, after `since`, that the sweep has something to send: a dose
 * coming due, or a follow-up / snooze of a dose not marked yet (all users).
 */
export async function nextReminderAt(since: Date): Promise<Date | null> {
  const rows = await query<{ at: Date | null }>(
    `select least(
       (select min(next_due_at) from medicines
        where active and paused_at is null and next_due_at > $1),
       (select min(d.remind_at) from doses d join medicines m on m.id = d.medicine_id
        where d.status = 'due' and m.paused_at is null and d.remind_at > $1)
     ) as at`,
    [since],
  );
  return rows[0]?.at ?? null;
}

// ---------- moments of the day ----------

type MomentRow = {
  id: number;
  user_id: string;
  label: string | null;
  time: string | null;
  usual_time: string | null;
  position: number;
};

function toMoment(r: MomentRow): Moment {
  return { id: r.id, label: r.label, time: r.time, usualTime: r.usual_time, position: r.position };
}

export async function listMoments(userId: string): Promise<Moment[]> {
  const rows = await query<MomentRow>("select * from moments where user_id = $1 order by position, id", [userId]);
  return rows.map(toMoment);
}

/** Insert at a sensible place in the day; positions stay 0..n-1. */
async function insertMoment(
  c: Q,
  userId: string,
  label: string | null,
  time: string | null,
  usualTime: string | null = null,
): Promise<Moment> {
  await c.query("select pg_advisory_xact_lock(hashtext($1))", ["moments:" + userId]);
  const r = await c.query<MomentRow>("select * from moments where user_id = $1 order by position, id", [userId]);
  const rough = roughTime({ label, time, usualTime });
  const at = placementIndex(r.rows.map(toMoment), rough ? timeMinutes(rough) : null);
  await c.query("update moments set position = position + 1 where user_id = $1 and position >= $2", [userId, at]);
  const ins = await c.query<MomentRow>(
    "insert into moments (user_id, label, time, usual_time, position) values ($1, $2, $3, $4, $5) returning *",
    [userId, label, time, label ? usualTime : null, at],
  );
  await renumber(c, userId);
  return toMoment(ins.rows[0]);
}

async function renumber(c: Q, userId: string): Promise<void> {
  await c.query(
    `update moments m set position = n.rn - 1
     from (select id, row_number() over (order by position, id) rn from moments where user_id = $1) n
     where m.id = n.id`,
    [userId],
  );
}

async function ensureTimeMoment(c: Q, userId: string, time: string): Promise<Moment> {
  const r = await c.query<MomentRow>("select * from moments where user_id = $1 and time = $2", [userId, time]);
  if (r.rows[0]) return toMoment(r.rows[0]);
  return insertMoment(c, userId, null, time);
}

export async function createMoment(
  userId: string,
  input: { label: string; usualTime?: string | null } | { time: string },
): Promise<Moment> {
  return tx(async (c) => {
    if ("time" in input) return ensureTimeMoment(c, userId, input.time);
    const label = input.label.trim();
    const usualTime = input.usualTime ?? null;
    const same = await c.query<MomentRow>(
      "select * from moments where user_id = $1 and lower(label) = lower($2)",
      [userId, label],
    );
    if (same.rows[0]) {
      // Already there: take the rough time if one was given.
      if (usualTime && usualTime !== same.rows[0].usual_time) {
        await c.query("update moments set usual_time = $2 where id = $1", [same.rows[0].id, usualTime]);
        return toMoment({ ...same.rows[0], usual_time: usualTime });
      }
      return toMoment(same.rows[0]);
    }
    return insertMoment(c, userId, label, null, usualTime);
  });
}

/** Medicines (any state) that use a moment. */
async function medicinesUsing(c: Q, userId: string, momentId: number): Promise<Medicine[]> {
  const r = await c.query<MedicineRow>(
    "select * from medicines where user_id = $1 and $2 = any(moment_ids) for update",
    [userId, momentId],
  );
  return r.rows.map(toMedicine);
}

/**
 * Rename a label (and/or change its rough time), or change a time (every
 * medicine at that time moves with it). Returns false if not found or the new
 * time is already a moment.
 */
export async function updateMoment(
  userId: string,
  id: number,
  patch: { label?: string; usualTime?: string; time?: string },
  now = new Date(),
): Promise<boolean> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const r = await c.query<MomentRow>("select * from moments where id = $1 and user_id = $2 for update", [id, userId]);
    const m = r.rows[0];
    if (!m) return false;
    if (m.label !== null && (patch.label || patch.usualTime)) {
      await c.query("update moments set label = coalesce($2, label), usual_time = coalesce($3, usual_time) where id = $1", [
        id,
        patch.label?.trim() || null,
        patch.usualTime ?? null,
      ]);
      return true;
    }
    if (m.time !== null && patch.time && patch.time !== m.time) {
      const dup = await c.query("select 1 from moments where user_id = $1 and time = $2", [userId, patch.time]);
      if (dup.rows.length) return false;
      await c.query("update moments set time = $2 where id = $1", [id, patch.time]);
      for (const med of await medicinesUsing(c, userId, id)) {
        const times = (med.dailyTimes ?? []).map((t) => (t === m.time ? patch.time! : t)).sort();
        await c.query("update medicines set daily_times = $2 where id = $1", [med.id, times]);
        const fresh = { ...med, dailyTimes: times };
        // The time moved: plan from the new time, keeping what was already logged.
        const latest = await latestDose(c, med.id);
        let { next, active } = planState(specOf(fresh), fresh.startAt, fresh.endAt, null, now, timezone, true);
        if (next && latest && next.getTime() <= latest.scheduledAt.getTime()) {
          ({ next, active } = planState(specOf(fresh), fresh.startAt, fresh.endAt, latest, now, timezone));
        }
        if (med.active && !med.pausedAt) {
          await c.query("update medicines set next_due_at = $2, active = $3 where id = $1", [med.id, next, active]);
        }
      }
      return true;
    }
    return true;
  });
}

export async function moveMoment(userId: string, id: number, dir: -1 | 1): Promise<boolean> {
  return tx(async (c) => {
    await c.query("select pg_advisory_xact_lock(hashtext($1))", ["moments:" + userId]);
    await renumber(c, userId);
    const r = await c.query<MomentRow>("select * from moments where id = $1 and user_id = $2", [id, userId]);
    const m = r.rows[0];
    if (!m) return false;
    const other = await c.query<MomentRow>(
      "select * from moments where user_id = $1 and position = $2",
      [userId, m.position + dir],
    );
    if (!other.rows[0]) return true;
    await c.query("update moments set position = $2 where id = $1", [other.rows[0].id, m.position]);
    await c.query("update moments set position = $2 where id = $1", [id, m.position + dir]);
    return true;
  });
}

export type DeleteMomentResult = { kind: "deleted" } | { kind: "in_use"; names: string[] } | { kind: "not_found" };

/** Only a moment no running medicine uses can go (finished ones drop it). */
export async function deleteMoment(userId: string, id: number): Promise<DeleteMomentResult> {
  return tx(async (c) => {
    const r = await c.query("select 1 from moments where id = $1 and user_id = $2", [id, userId]);
    if (!r.rows.length) return { kind: "not_found" } as const;
    const using = await medicinesUsing(c, userId, id);
    const running = using.filter((m) => m.active);
    if (running.length) return { kind: "in_use", names: running.map((m) => m.name) } as const;
    for (const m of using) {
      await c.query("update medicines set moment_ids = array_remove(moment_ids, $2) where id = $1", [m.id, id]);
    }
    await c.query("delete from moments where id = $1", [id]);
    await renumber(c, userId);
    return { kind: "deleted" } as const;
  });
}

// ---------- taking a specific dose (Today's checklist) ----------

/**
 * Mark a timed slot taken now (a plain tap: keeps the plan). The slot is
 * either a dose that has come due, or the medicine's very next dose taken a
 * bit early. Later slots and closed (missed) doses can't be taken here.
 */
export async function takeSlot(
  userId: string,
  medicineId: number,
  slot: Date,
  at: Date,
  now = new Date(),
): Promise<TakeResult> {
  const { timezone } = await getSettings(userId);
  return tx(async (c) => {
    const med = await lockMedicine(c, userId, medicineId);
    if (!med) return { kind: "not_found" } as const;
    const r = await c.query<DoseRow>("select * from doses where medicine_id = $1 and scheduled_at = $2", [
      medicineId,
      slot,
    ]);
    const dose = r.rows[0] ? toDose(r.rows[0]) : null;
    if (dose?.status === "taken") return { kind: "already", scheduledAt: slot, takenAt: dose.takenAt } as const;
    if (dose?.status === "missed") return { kind: "not_found" } as const;
    if (dose) {
      await c.query(
        "update doses set status = 'taken', taken_at = $2, time_entered = false, remind_at = null where id = $1",
        [dose.id, at],
      );
    } else {
      if (!med.nextDueAt || med.nextDueAt.getTime() !== slot.getTime()) return { kind: "not_found" } as const;
      await c.query(
        `insert into doses (medicine_id, scheduled_at, status, taken_at, time_entered)
         values ($1, $2, 'taken', $3, false)`,
        [medicineId, slot, at],
      );
    }
    await closeMissed(c, med.id, slot);
    await recompute(c, med, timezone, now);
    return { kind: "taken", scheduledAt: slot, takenAt: at } as const;
  });
}

/**
 * Notification "Taken" for one dose of a daily medicine (an interval one uses
 * takeMedicine). Null when the dose isn't found; else the medicine and the result.
 */
export async function takeDoseFromReminder(
  userId: string,
  doseId: number,
  at: Date,
): Promise<{ medicineId: number; kind: TakeResult["kind"] } | null> {
  const r = await query<{ medicine_id: number; scheduled_at: Date; type: string }>(
    `select d.medicine_id, d.scheduled_at, m.type from doses d join medicines m on m.id = d.medicine_id
     where d.id = $1 and m.user_id = $2`,
    [doseId, userId],
  );
  const d = r[0];
  if (!d) return null;
  const res =
    d.type === "interval"
      ? await takeMedicine(userId, d.medicine_id, at, false)
      : await takeSlot(userId, d.medicine_id, d.scheduled_at, at);
  return res.kind === "not_found" ? null : { medicineId: d.medicine_id, kind: res.kind };
}

/** Tick a label moment ("Con la comida") for a medicine on a day. */
export async function checkMoment(
  userId: string,
  medicineId: number,
  momentId: number,
  day: string,
  at: Date,
): Promise<"taken" | "already" | "not_found"> {
  const ok = await query(
    `select 1 from medicines m join moments mo on mo.id = $3 and mo.user_id = m.user_id and mo.time is null
     where m.id = $1 and m.user_id = $2 and $3 = any(m.moment_ids)`,
    [medicineId, userId, momentId],
  );
  if (!ok.length) return "not_found";
  const ins = await query(
    `insert into checks (medicine_id, moment_id, day, taken_at) values ($1, $2, $3, $4)
     on conflict do nothing returning 1`,
    [medicineId, momentId, day, at],
  );
  return ins.length ? "taken" : "already";
}

export async function uncheckMoment(userId: string, medicineId: number, momentId: number, day: string): Promise<boolean> {
  const r = await query(
    `delete from checks c using medicines m
     where c.medicine_id = m.id and m.user_id = $1 and c.medicine_id = $2 and c.moment_id = $3 and c.day = $4
     returning 1`,
    [userId, medicineId, momentId, day],
  );
  return r.length > 0;
}

/** Ticks between two days (inclusive, yyyy-MM-dd). */
export async function listChecks(userId: string, fromDay: string, toDay: string): Promise<Check[]> {
  const rows = await query<{ medicine_id: number; moment_id: number; day: string; taken_at: Date }>(
    `select c.medicine_id, c.moment_id, to_char(c.day, 'YYYY-MM-DD') as day, c.taken_at
     from checks c join medicines m on m.id = c.medicine_id
     where m.user_id = $1 and c.day between $2 and $3`,
    [userId, fromDay, toDay],
  );
  return rows.map((r) => ({ medicineId: r.medicine_id, momentId: r.moment_id, day: r.day, takenAt: r.taken_at }));
}

/** Every dose slot of the person's medicines in [from, to). */
export async function dosesBetween(userId: string, from: Date, to: Date): Promise<Dose[]> {
  const rows = await query<DoseRow>(
    `select d.* from doses d join medicines m on m.id = d.medicine_id
     where m.user_id = $1 and d.scheduled_at >= $2 and d.scheduled_at < $3
     order by d.scheduled_at`,
    [userId, from, to],
  );
  return rows.map(toDose);
}

// ---------- heartbeat ----------

export async function beat(name: "qstash" | "vercel" | "alert", at = new Date()): Promise<void> {
  await query(
    `insert into heartbeat (name, at) values ($1, $2)
     on conflict (name) do update set at = excluded.at`,
    [name, at],
  );
}

export async function lastBeat(name: string): Promise<Date | null> {
  const rows = await query<{ at: Date }>("select at from heartbeat where name = $1", [name]);
  return rows[0]?.at ?? null;
}

export async function userIdByEmail(email: string): Promise<string | null> {
  const rows = await query<{ id: string }>(
    `select id from "user" where lower(email) = lower($1)`,
    [email],
  );
  return rows[0]?.id ?? null;
}

// ---------- offline action idempotency ----------

/** True the first time an action id is seen; false for a replay. */
export async function claimAction(id: string, userId: string): Promise<boolean> {
  const rows = await query(
    `insert into client_actions (id, user_id) values ($1, $2)
     on conflict (id) do nothing returning id`,
    [id, userId],
  );
  return rows.length > 0;
}

export async function releaseAction(id: string): Promise<void> {
  await query("delete from client_actions where id = $1", [id]);
}

// ---------- push subscriptions ----------

export async function saveSubscription(
  userId: string,
  sub: PushSubscriptionRecord,
): Promise<void> {
  await query(
    `insert into push_subscriptions (endpoint, user_id, p256dh, auth)
     values ($1, $2, $3, $4)
     on conflict (endpoint) do update set
       user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [sub.endpoint, userId, sub.p256dh, sub.auth],
  );
}

export async function deleteSubscription(userId: string, endpoint: string): Promise<void> {
  await query("delete from push_subscriptions where endpoint = $1 and user_id = $2", [
    endpoint,
    userId,
  ]);
}

export async function subscriptionsFor(userId: string): Promise<PushSubscriptionRecord[]> {
  return query<PushSubscriptionRecord>(
    "select endpoint, p256dh, auth from push_subscriptions where user_id = $1",
    [userId],
  );
}
