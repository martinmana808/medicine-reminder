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
  startAt: Date;
  /** Course length in days; null = ongoing. */
  durationDays: number | null;
}
