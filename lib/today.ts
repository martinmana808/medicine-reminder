import { DateTime } from "luxon";
import type { Check, Dose, Medicine, Moment, Pause } from "./types";
import { momentName, roughTime } from "./moments-shared";
import { pausedAt } from "./pause";

const DAY_MS = 86_400_000;

/**
 * Today's checklist, moment by moment ("6:00", "Con la comida", …), built
 * from plain data so it can be tested without a database.
 *
 *  - Timed moment: one row per medicine for today's slot at that time. Taken,
 *    missed or due come from the dose log; a slot not reached yet is
 *    "upcoming". Only a medicine's very next dose can be taken early.
 *  - Label moment: one row per medicine, ticked (taken) or open for the day.
 *  - Either one, two hours past its (rough) time and not ticked: "late".
 *  - A paused medicine isn't on the day at all; on the day it comes back, a
 *    label moment whose time fell inside the pause isn't expected either.
 */
export type RowState = "taken" | "due" | "late" | "upcoming" | "missed" | "open";

/**
 * Two hours past a dose's time (a label moment's rough time) with no tick, it
 * shows as not taken ("late": it can still be ticked) and caregivers are told.
 */
export const NOT_TAKEN_AFTER_MS = 2 * 60 * 60_000;

export interface TodayRow {
  key: string;
  medicineId: number;
  name: string;
  momentId: number;
  kind: "slot" | "check";
  slotIso: string | null;
  day: string;
  state: RowState;
  takenAt: Date | null;
  doseId: number | null;
  canTake: boolean;
  canUndo: boolean;
}

export type GroupState = "done" | "now" | "late" | "later" | "open" | "past";

export interface TodayGroup {
  momentId: number;
  name: string;
  timed: boolean;
  rows: TodayRow[];
  state: GroupState;
}

/** That day at "HH:MM" (the day's start in the person's zone). */
export function atClock(dayStart: DateTime, hhmm: string): Date {
  const [h, mi] = hhmm.split(":").map(Number);
  return dayStart.set({ hour: h, minute: mi, second: 0, millisecond: 0 }).toJSDate();
}

export function dayBounds(now: Date, tz: string): { day: string; start: Date; end: Date } {
  const start = DateTime.fromJSDate(now).setZone(tz).startOf("day");
  return { day: start.toFormat("yyyy-MM-dd"), start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}

/** Is a label-moment medicine running on this local day? */
export function runsOnDay(med: Medicine, day: string, tz: string): boolean {
  const startDay = DateTime.fromJSDate(med.startAt).setZone(tz).toFormat("yyyy-MM-dd");
  if (day < startDay) return false;
  if (!med.endAt) return true;
  const days = Math.max(1, Math.round((med.endAt.getTime() - med.startAt.getTime()) / DAY_MS));
  const lastDay = DateTime.fromISO(startDay, { zone: tz }).plus({ days: days - 1 }).toFormat("yyyy-MM-dd");
  return day <= lastDay;
}

function groupState(g: Omit<TodayGroup, "state">): GroupState {
  const s = g.rows.map((r) => r.state);
  if (s.every((x) => x === "taken")) return "done";
  if (s.includes("due")) return "now";
  if (s.includes("late")) return "late";
  if (g.timed && s.every((x) => x === "upcoming" || x === "taken")) return "later";
  if (s.includes("open")) return "open";
  return "past";
}

export function buildToday(input: {
  medicines: Medicine[];
  moments: Moment[];
  doses: Dose[]; // today's dose slots
  checks: Check[]; // today's ticks
  /** Finished pauses (to know what wasn't expected on the day it came back). */
  pauses?: Pause[];
  now: Date;
  tz: string;
}): { day: string; groups: TodayGroup[] } {
  const { medicines, moments, doses, checks, now, tz, pauses = [] } = input;
  const { day, start } = dayBounds(now, tz);
  const startDt = DateTime.fromJSDate(start).setZone(tz);
  const daily = medicines.filter((m) => m.type === "daily" && !m.pausedAt).sort((a, b) => a.id - b.id);

  const groups: TodayGroup[] = [];
  for (const mo of moments) {
    const rows: TodayRow[] = [];
    for (const med of daily) {
      if (!med.momentIds?.includes(mo.id)) continue;

      if (mo.time) {
        const slot = atClock(startDt, mo.time);
        const dose = doses.find((d) => d.medicineId === med.id && d.scheduledAt.getTime() === slot.getTime());
        let state: RowState;
        let canTake = false;
        if (dose) {
          state = dose.status;
          canTake = dose.status === "due";
        } else {
          // No dose logged for this slot: only the next dose (or later ones) show.
          if (!med.active || !med.nextDueAt || slot.getTime() < med.nextDueAt.getTime()) continue;
          if (med.endAt && slot.getTime() > med.endAt.getTime()) continue;
          const isNext = slot.getTime() === med.nextDueAt.getTime();
          state = isNext && slot.getTime() <= now.getTime() ? "due" : "upcoming";
          canTake = isNext;
        }
        if (state === "due" && now.getTime() - slot.getTime() >= NOT_TAKEN_AFTER_MS) state = "late";
        rows.push({
          key: `s-${med.id}-${slot.getTime()}`,
          medicineId: med.id,
          name: med.name,
          momentId: mo.id,
          kind: "slot",
          slotIso: slot.toISOString(),
          day,
          state,
          takenAt: dose?.takenAt ?? null,
          doseId: dose?.id ?? null,
          canTake,
          canUndo: state === "taken" && !!dose,
        });
      } else {
        const check = checks.find((c) => c.medicineId === med.id && c.momentId === mo.id && c.day === day);
        if (!check && !(med.active && runsOnDay(med, day, tz))) continue;
        const rough = roughTime(mo);
        if (!check && pausedAt(med, pauses, atClock(startDt, rough ?? "12:00"))) continue;
        const late = !check && rough !== null && now.getTime() - atClock(startDt, rough).getTime() >= NOT_TAKEN_AFTER_MS;
        rows.push({
          key: `c-${med.id}-${mo.id}`,
          medicineId: med.id,
          name: med.name,
          momentId: mo.id,
          kind: "check",
          slotIso: null,
          day,
          state: check ? "taken" : late ? "late" : "open",
          takenAt: check?.takenAt ?? null,
          doseId: null,
          canTake: !check,
          canUndo: !!check,
        });
      }
    }
    if (!rows.length) continue;
    const g = { momentId: mo.id, name: momentName(mo), timed: !!mo.time, rows };
    groups.push({ ...g, state: groupState(g) });
  }
  return { day, groups };
}
