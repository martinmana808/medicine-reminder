import type { DoseStatus } from "./schedule";
import type { Lang } from "./i18n";

export type ScheduleType = "interval" | "daily";
export type { DoseStatus };

export interface Medicine {
  id: number;
  userId: string;
  name: string;
  type: ScheduleType;
  intervalHours: number | null;
  dailyTimes: string[] | null;
  /** Daily medicines: the moments of the day it's taken at, e.g. 06:00 or "With lunch". */
  momentIds: number[] | null;
  startAt: Date;
  endAt: Date | null;
  nextDueAt: Date | null;
  active: boolean;
  createdAt: Date;
}

export interface Dose {
  id: number;
  medicineId: number;
  scheduledAt: Date;
  status: DoseStatus;
  takenAt: Date | null;
  timeEntered: boolean;
}

export interface DoseWithMedicine extends Dose {
  medicineName: string;
}

export interface UserSettings {
  timezone: string;
  language: Lang;
  onboarded: boolean;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface CreateMedicineInput {
  name: string;
  type: ScheduleType;
  intervalHours: number | null;
  dailyTimes: string[] | null;
  /** Daily medicines: moment ids (their times become dailyTimes). */
  momentIds?: number[] | null;
  startAt: Date;
  /** Course length in days; null = ongoing. */
  durationDays: number | null;
}

/** A moment of the day: a clock time (with reminders) or a label (no time). */
export interface Moment {
  id: number;
  label: string | null;
  time: string | null; // "HH:MM"
  position: number;
}

/** A tick for a label moment: this medicine, this moment, this day. */
export interface Check {
  medicineId: number;
  momentId: number;
  day: string; // yyyy-MM-dd in the person's time zone
  takenAt: Date;
}
