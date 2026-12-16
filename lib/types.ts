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
  /** Still running (false once the course has finished). */
  active: boolean;
  /** Paused since then (no reminders, not on Today), or null. */
  pausedAt: Date | null;
  createdAt: Date;
}

/** A finished pause of a medicine. */
export interface Pause {
  medicineId: number;
  from: Date;
  to: Date;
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
  /** Label moments: roughly when it happens ("HH:MM"), for "not taken" after 2 hours. No reminder. */
  usualTime: string | null;
  position: number;
}

/** A tick for a label moment: this medicine, this moment, this day. */
export interface Check {
  medicineId: number;
  momentId: number;
  day: string; // yyyy-MM-dd in the person's time zone
  takenAt: Date;
}

/** How much a caregiver wants to hear: every take and every miss, misses only, or nothing. */
export type CareNotify = "all" | "missed" | "none";

/** Someone in a care link, seen from the other side. */
export interface CarePerson {
  id: string;
  name: string;
  /** Caregiver side only: what they get told about this person. */
  notify: CareNotify;
}
