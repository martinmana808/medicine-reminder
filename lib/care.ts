import { randomBytes, randomInt } from "node:crypto";
import { DateTime } from "luxon";
import { query, tx } from "./db";
import { getSettings, listChecks, listMedicines, listMoments, listPauses } from "./repo";
import { sendToUser, type PushPayload } from "./push";
import { NOT_TAKEN_AFTER_MS, atClock, runsOnDay } from "./today";
import { clockName, roughTime } from "./moments-shared";
import { pausedAt } from "./pause";
import { fmtTime } from "./format";
import { isLang, t, type Lang } from "./i18n";
import type { CareNotify, CarePerson } from "./types";

/**
 * Caregivers. A patient's phone shows a code (a QR with a long token, and 6
 * digits to read out over the phone); a caregiver scans or types it and from
 * then sees the patient's Today and History (read only), can add, change,
 * pause and delete the patient's medicines, and is told when a medicine is
 * taken and/or not taken, as they choose.
 */

const INVITE_MS = 24 * 60 * 60_000;
/** Wrong codes allowed per person per hour (6 digits must not be guessable). */
export const MAX_TRIES_PER_HOUR = 10;
/** A "not taken" alert is only sent this long after it's due (a clock that was down doesn't send old ones). */
const ALERT_WINDOW_MS = 6 * 60 * 60_000;

export type Send = (userId: string, payload: PushPayload) => Promise<unknown>;

export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] || "?";
}

// ---------- invites and links ----------

export interface Invite {
  token: string;
  code: string;
  expiresAt: Date;
}

/** The patient's current code, or a new one (24 hours, one use). */
export async function createInvite(patientId: string, now = new Date()): Promise<Invite> {
  await query("delete from care_invites where expires_at <= $1", [now]);
  const open = await query<{ token: string; code: string; expires_at: Date }>(
    "select token, code, expires_at from care_invites where patient_id = $1 order by expires_at desc limit 1",
    [patientId],
  );
  if (open[0]) return { token: open[0].token, code: open[0].code, expiresAt: open[0].expires_at };
  for (let i = 0; i < 10; i++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(now.getTime() + INVITE_MS);
    const ins = await query(
      `insert into care_invites (token, code, patient_id, expires_at) values ($1, $2, $3, $4)
       on conflict do nothing returning token`,
      [token, code, patientId, expiresAt],
    );
    if (ins.length) return { token, code, expiresAt };
  }
  throw new Error("could not make an invite code");
}

export type JoinResult =
  | { kind: "joined"; patient: { id: string; name: string } }
  | { kind: "already"; patient: { id: string; name: string } }
  | { kind: "self" }
  | { kind: "invalid" }
  | { kind: "limited" };

/** A caregiver scanned (token) or typed (6-digit code) a patient's code. */
export async function joinCare(
  caregiverId: string,
  by: { token: string } | { code: string },
  now = new Date(),
): Promise<JoinResult> {
  const tries = await query<{ n: string }>(
    "select count(*) as n from care_tries where user_id = $1 and at > $2",
    [caregiverId, new Date(now.getTime() - 60 * 60_000)],
  );
  if (Number(tries[0]?.n ?? 0) >= MAX_TRIES_PER_HOUR) return { kind: "limited" };

  return tx(async (c) => {
    const found = await c.query<{ token: string; patient_id: string; name: string }>(
      `select i.token, i.patient_id, u.name from care_invites i join "user" u on u.id = i.patient_id
       where ${"token" in by ? "i.token" : "i.code"} = $1 and i.expires_at > $2
       for update of i`,
      ["token" in by ? by.token : by.code.replace(/\D/g, ""), now],
    );
    const inv = found.rows[0];
    if (!inv) {
      await c.query("insert into care_tries (user_id, at) values ($1, $2)", [caregiverId, now]);
      return { kind: "invalid" } as const;
    }
    if (inv.patient_id === caregiverId) return { kind: "self" } as const;
    const patient = { id: inv.patient_id, name: firstName(inv.name) };
    const ins = await c.query(
      `insert into care_links (patient_id, caregiver_id, created_at) values ($1, $2, $3)
       on conflict do nothing returning 1`,
      [inv.patient_id, caregiverId, now],
    );
    await c.query("delete from care_invites where token = $1", [inv.token]);
    return { kind: ins.rows.length ? "joined" : "already", patient } as const;
  });
}

/** Who looks after this person. */
export async function listCaregivers(patientId: string): Promise<CarePerson[]> {
  const rows = await query<{ id: string; name: string; notify: CareNotify }>(
    `select u.id, u.name, l.notify from care_links l join "user" u on u.id = l.caregiver_id
     where l.patient_id = $1 order by l.created_at`,
    [patientId],
  );
  return rows.map((r) => ({ id: r.id, name: firstName(r.name), notify: r.notify }));
}

/** Who this person looks after. */
export async function listPatients(caregiverId: string): Promise<CarePerson[]> {
  const rows = await query<{ id: string; name: string; notify: CareNotify }>(
    `select u.id, u.name, l.notify from care_links l join "user" u on u.id = l.patient_id
     where l.caregiver_id = $1 order by l.created_at`,
    [caregiverId],
  );
  return rows.map((r) => ({ id: r.id, name: firstName(r.name), notify: r.notify }));
}

export async function isCaregiverOf(caregiverId: string, patientId: string): Promise<boolean> {
  const r = await query("select 1 from care_links where caregiver_id = $1 and patient_id = $2", [caregiverId, patientId]);
  return r.length > 0;
}

/** May this person change `ownerId`'s medicines? Their own, or someone they look after. */
export async function canManage(userId: string, ownerId: string | null | undefined): Promise<boolean> {
  if (!ownerId) return false;
  return ownerId === userId || isCaregiverOf(userId, ownerId);
}

/**
 * Whose medicines a request adds to: `owner` when given (someone this person
 * looks after), else their own. Null when they may not.
 */
export async function ownerFor(userId: string, owner: unknown): Promise<string | null> {
  if (owner === undefined || owner === null || owner === userId) return userId;
  if (typeof owner !== "string") return null;
  return (await isCaregiverOf(userId, owner)) ? owner : null;
}

export async function setNotify(caregiverId: string, patientId: string, notify: CareNotify): Promise<boolean> {
  const r = await query(
    "update care_links set notify = $3 where caregiver_id = $1 and patient_id = $2 returning 1",
    [caregiverId, patientId, notify],
  );
  return r.length > 0;
}

/** Either side ends a link: the caregiver stops (patientId) or the patient removes one (caregiverId). */
export async function removeLink(userId: string, other: { patientId: string } | { caregiverId: string }): Promise<boolean> {
  const r =
    "patientId" in other
      ? await query("delete from care_links where caregiver_id = $1 and patient_id = $2 returning 1", [userId, other.patientId])
      : await query("delete from care_links where patient_id = $1 and caregiver_id = $2 returning 1", [userId, other.caregiverId]);
  return r.length > 0;
}

type Watcher = { id: string; language: Lang; since: Date };

/** Caregivers of a patient who want to hear about it, with their language. */
async function watchers(patientId: string, levels: CareNotify[]): Promise<Watcher[]> {
  const rows = await query<{ id: string; language: string | null; created_at: Date }>(
    `select l.caregiver_id as id, s.language, l.created_at from care_links l
     left join user_settings s on s.user_id = l.caregiver_id
     where l.patient_id = $1 and l.notify = any($2::text[])`,
    [patientId, levels],
  );
  return rows.map((r) => ({ id: r.id, language: isLang(r.language) ? r.language : "en", since: r.created_at }));
}

async function patientName(patientId: string): Promise<string> {
  const r = await query<{ name: string }>(`select name from "user" where id = $1`, [patientId]);
  return firstName(r[0]?.name);
}

// ---------- "taken" ----------

/** One notification per medicine taken, to caregivers who want every take. */
export async function notifyTaken(
  patientId: string,
  taken: { medicineId: number; at: Date }[],
  send: Send = sendToUser,
): Promise<number> {
  if (!taken.length) return 0;
  const who = await watchers(patientId, ["all"]);
  if (!who.length) return 0;
  const [name, { timezone }] = await Promise.all([patientName(patientId), getSettings(patientId)]);
  const meds = await query<{ id: number; name: string }>(
    "select id, name from medicines where user_id = $1 and id = any($2::int[])",
    [patientId, taken.map((x) => x.medicineId)],
  );
  let sent = 0;
  for (const w of who) {
    for (const x of taken) {
      const medicine = meds.find((m) => m.id === x.medicineId)?.name;
      if (!medicine) continue;
      await send(w.id, {
        title: t(w.language, "care.tookTitle", { name, medicine }),
        body: t(w.language, "care.tookBody", { time: clockName(fmtTime(x.at, timezone, w.language)) }),
        url: `/care/view/${patientId}`,
        tag: `care-took-${patientId}-${x.medicineId}-${x.at.getTime()}`,
      });
      sent++;
    }
  }
  return sent;
}

// ---------- "not taken" ----------

/** Something two hours past its (rough) time and not taken. */
export interface LateItem {
  /** Unique per dose / per tick-day, for "sent once". */
  key: string;
  /** Items of one moment go out together. */
  group: string;
  medicineName: string;
  /** "9:00" for a timed dose, or the label ("With lunch"). */
  when: { time: string } | { label: string };
  /** When it became "not taken". */
  deadline: Date;
}

/** A patient's items that became "not taken" in the last few hours. */
export async function lateItems(patientId: string, now = new Date()): Promise<LateItem[]> {
  const { timezone: tz } = await getSettings(patientId);
  const out: LateItem[] = [];
  const latest = new Date(now.getTime() - NOT_TAKEN_AFTER_MS);
  const earliest = new Date(latest.getTime() - ALERT_WINDOW_MS);

  // Timed doses (daily times and every-few-hours): still due, or closed as missed.
  const doses = await query<{ id: number; scheduled_at: Date; name: string }>(
    `select d.id, d.scheduled_at, m.name from doses d join medicines m on m.id = d.medicine_id
     where m.user_id = $1 and m.paused_at is null
       and d.status in ('due', 'missed') and d.scheduled_at <= $2 and d.scheduled_at > $3
     order by d.scheduled_at, m.id`,
    [patientId, latest, earliest],
  );
  for (const d of doses) {
    out.push({
      key: `dose:${d.id}`,
      group: `slot:${d.scheduled_at.getTime()}`,
      medicineName: d.name,
      when: { time: clockName(fmtTime(d.scheduled_at, tz)) },
      deadline: new Date(d.scheduled_at.getTime() + NOT_TAKEN_AFTER_MS),
    });
  }

  // Label moments ("With lunch"): no tick by two hours after the rough time.
  const today = DateTime.fromJSDate(now).setZone(tz).startOf("day");
  for (const it of await labelItems(patientId, tz, [today.minus({ days: 1 }), today])) {
    if (it.deadline > now || it.deadline.getTime() <= now.getTime() - ALERT_WINDOW_MS) continue;
    out.push(it);
  }
  return out;
}

/** Label-moment medicines not ticked on these days, each with the time it turns "not taken". */
async function labelItems(patientId: string, tz: string, days: DateTime[]): Promise<LateItem[]> {
  const out: LateItem[] = [];
  const [moments, meds, checks, pauses] = await Promise.all([
    listMoments(patientId),
    listMedicines(patientId),
    listChecks(patientId, days[0].toFormat("yyyy-MM-dd"), days[days.length - 1].toFormat("yyyy-MM-dd")),
    listPauses(patientId, days[0].toJSDate()),
  ]);
  for (const mo of moments) {
    if (!mo.label) continue;
    const rough = roughTime(mo);
    if (!rough) continue;
    for (const dayStart of days) {
      const day = dayStart.toFormat("yyyy-MM-dd");
      const at = atClock(dayStart, rough);
      const deadline = new Date(at.getTime() + NOT_TAKEN_AFTER_MS);
      for (const med of meds) {
        if (med.type !== "daily" || !med.active || !med.momentIds?.includes(mo.id)) continue;
        if (!runsOnDay(med, day, tz) || med.createdAt > at || pausedAt(med, pauses, at)) continue;
        if (checks.some((c) => c.medicineId === med.id && c.momentId === mo.id && c.day === day)) continue;
        out.push({
          key: `check:${med.id}:${mo.id}:${day}`,
          group: `moment:${mo.id}:${day}`,
          medicineName: med.name,
          when: { label: mo.label },
          deadline,
        });
      }
    }
  }
  return out;
}

/**
 * The next time, after `since`, that a caregiver may have to hear "not taken":
 * two hours after a dose still not taken, or after a label moment's rough time
 * with no tick. Only for people whose caregivers want to hear about misses.
 */
export async function nextCareDeadline(since: Date): Promise<Date | null> {
  const patients = await query<{ patient_id: string }>(
    "select distinct patient_id from care_links where notify in ('all', 'missed')",
  );
  let best: Date | null = null;
  for (const { patient_id: patientId } of patients) {
    const candidates: Date[] = [];
    const [dose] = await query<{ at: Date | null }>(
      `select min(d.scheduled_at) as at from doses d join medicines m on m.id = d.medicine_id
       where m.user_id = $1 and m.paused_at is null
         and d.status in ('due', 'missed') and d.scheduled_at > $2`,
      [patientId, new Date(since.getTime() - NOT_TAKEN_AFTER_MS)],
    );
    if (dose?.at) candidates.push(new Date(dose.at.getTime() + NOT_TAKEN_AFTER_MS));

    const { timezone: tz } = await getSettings(patientId);
    const today = DateTime.fromJSDate(since).setZone(tz).startOf("day");
    for (const it of await labelItems(patientId, tz, [today.minus({ days: 1 }), today, today.plus({ days: 1 })])) {
      if (it.deadline > since) candidates.push(it.deadline);
    }
    for (const c of candidates) if (!best || c < best) best = c;
  }
  return best;
}

/** True the first time a key is claimed (both reminder clocks may run at once). */
async function claim(key: string, now: Date): Promise<boolean> {
  const r = await query("insert into care_alerts (key, at) values ($1, $2) on conflict do nothing returning 1", [key, now]);
  return r.length > 0;
}

function missedTitle(lang: Lang, name: string, when: LateItem["when"]): string {
  if ("label" in when) return t(lang, "care.missedLabel", { name, moment: when.label });
  // Spanish: "la 1:00", "las 9:00".
  const key = lang === "es" && when.time.startsWith("1:") ? "care.missedAtOne" : "care.missedAt";
  return t(lang, key, { name, time: when.time });
}

/**
 * Run by the reminder clocks: tells caregivers (every take, or misses only)
 * when a patient's medicines are two hours late. One notification per moment,
 * listing its medicines; each item is sent once per caregiver, and only for
 * things that went late after the caregiver joined.
 */
export async function sendCareAlerts(now = new Date(), send: Send = sendToUser): Promise<number> {
  const patients = await query<{ patient_id: string }>(
    "select distinct patient_id from care_links where notify in ('all', 'missed')",
  );
  let sent = 0;
  for (const { patient_id: patientId } of patients) {
    const items = await lateItems(patientId, now);
    if (!items.length) continue;
    const who = await watchers(patientId, ["all", "missed"]);
    const name = await patientName(patientId);
    for (const w of who) {
      const groups = new Map<string, LateItem[]>();
      for (const it of items) {
        if (it.deadline < w.since) continue;
        if (!(await claim(`${w.id}:${it.key}`, now))) continue;
        groups.set(it.group, [...(groups.get(it.group) ?? []), it]);
      }
      for (const [group, list] of groups) {
        await send(w.id, {
          title: missedTitle(w.language, name, list[0].when),
          body: list.map((x) => x.medicineName).join(", "),
          url: `/care/view/${patientId}`,
          tag: `care-missed-${patientId}-${group}`,
        });
        sent++;
      }
    }
  }
  return sent;
}

/** Old bookkeeping can go: alerts sent more than 3 days ago, guesses older than an hour. */
export async function pruneCare(now = new Date()): Promise<void> {
  await query("delete from care_alerts where at < $1", [new Date(now.getTime() - 3 * 24 * 60 * 60_000)]);
  await query("delete from care_tries where at < $1", [new Date(now.getTime() - 60 * 60_000)]);
  await query("delete from care_invites where expires_at <= $1", [now]);
}
