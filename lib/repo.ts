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
  CreateMedicineInput,
  Dose,
  DoseWithMedicine,
  Medicine,
  PushSubscriptionRecord,
  UserSettings,
} from "./types";
import { isLang, type Lang } from "./i18n";

const DAY_MS = 86_400_000;

type Q = Pick<PoolClient, "query">;

type MedicineRow = {
  id: number;
  user_id: string;
  name: string;
  type: "interval" | "daily";
  interval_hours: string | null;
  daily_times: string[] | null;
  start_at: Date;
  end_at: Date | null;
  next_due_at: Date | null;
  active: boolean;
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
    startAt: r.start_at,
    endAt: r.end_at,
    nextDueAt: r.next_due_at,
    active: r.active,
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
  const next = firstSlot(specOf(input), input.startAt, now, timezone);
  const endAt = endOf(input);
  const finished = isCourseFinished(next, endAt);
  const rows = await query<MedicineRow>(
    `insert into medicines
       (user_id, name, type, interval_hours, daily_times, start_at, end_at, next_due_at, active)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning *`,
    [
      userId,
      input.name,
      input.type,
      input.intervalHours,
      input.dailyTimes,
      input.startAt,
      endAt,
      finished ? null : next,
      !finished,
    ],
  );
  return toMedicine(rows[0]);
}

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
    const spec = specOf(input);
    const latest = await latestDose(c, id);
    let next = firstSlot(spec, input.startAt, now, timezone);
    if (latest && next.getTime() <= latest.scheduledAt.getTime()) {
      next = nextDue(spec, input.startAt, latest, now, timezone);
    }
    const endAt = endOf(input);
    const finished = isCourseFinished(next, endAt);
    const rows = await c.query<MedicineRow>(
      `update medicines set
         name = $3, type = $4, interval_hours = $5, daily_times = $6,
         start_at = $7, end_at = $8, next_due_at = $9, active = $10
       where id = $1 and user_id = $2
       returning *`,
      [
        id,
        userId,
        input.name,
        input.type,
        input.intervalHours,
        input.dailyTimes,
        input.startAt,
        endAt,
        finished ? null : next,
        !finished,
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
  const next = nextDue(specOf(med), med.startAt, latest, now, tz);
  const finished = isCourseFinished(next, med.endAt);
  await c.query("update medicines set next_due_at = $2, active = $3 where id = $1", [
    med.id,
    finished ? null : next,
    !finished,
  ]);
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
}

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
     where m.active and m.next_due_at is not null and m.next_due_at <= $1`,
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
      if (!med || !med.active || !med.nextDueAt || med.nextDueAt > now) return null;

      const slot = catchUpSlot(specOf(med), med.nextDueAt, now, tz);
      if (med.endAt && slot.getTime() > med.endAt.getTime()) {
        await c.query("update medicines set active = false, next_due_at = null where id = $1", [
          med.id,
        ]);
        return null;
      }
      const ins = await c.query<DoseRow>(
        `insert into doses (medicine_id, scheduled_at, status) values ($1, $2, 'due')
         on conflict (medicine_id, scheduled_at) do nothing
         returning *`,
        [med.id, slot],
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
      });
    }
  }

  // Snoozed reminders whose time has come.
  const snoozed = await query<DoseRow & { user_id: string; language: string | null }>(
    `update doses d set remind_at = null
     from medicines m left join user_settings s on s.user_id = m.user_id
     where m.id = d.medicine_id and d.remind_at is not null and d.remind_at <= $1
       and d.status = 'due'
     returning d.*, m.user_id, m.name as medicine_name, s.language`,
    [now],
  );
  for (const r of snoozed) {
    out.push({
      userId: r.user_id,
      language: isLang(r.language) ? r.language : "en",
      medicineId: r.medicine_id,
      medicineName: r.medicine_name ?? "",
      doseId: r.id,
      scheduledAt: r.scheduled_at,
    });
  }
  return out;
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
