import type { Medicine, Pause } from "./types";

/**
 * Was this medicine paused at that instant? (Its current pause, or one that
 * has finished.) Something due while paused was never expected: it isn't
 * "not taken" and nobody is told.
 */
export function pausedAt(med: Pick<Medicine, "id" | "pausedAt">, pauses: Pause[], at: Date): boolean {
  const ms = at.getTime();
  if (med.pausedAt && ms >= med.pausedAt.getTime()) return true;
  return pauses.some((p) => p.medicineId === med.id && ms >= p.from.getTime() && ms < p.to.getTime());
}
