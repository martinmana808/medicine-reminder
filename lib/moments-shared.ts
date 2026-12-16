import type { Lang } from "./i18n";
import type { Moment } from "./types";

/** One-tap suggestions when adding a label moment. */
export const MOMENT_SUGGESTIONS: Record<Lang, string[]> = {
  en: ["Breakfast", "With lunch", "Afternoon snack", "With dinner", "Before bed"],
  es: ["Desayuno", "Con la comida", "Merienda", "Con la cena", "Antes de dormir"],
};

/**
 * Where a label usually falls in the day, in minutes after midnight, so a new
 * label lands in a sensible place in the list ("Con la cena" after 13:00).
 * Only used to place it; the person can move it. Unknown labels → null (end).
 */
export function labelHintMinutes(label: string): number | null {
  const l = label.toLowerCase();
  const rules: [RegExp, number][] = [
    [/dormir|acostar|bed|sleep/, 23 * 60],
    [/cena|dinner|supper/, 21 * 60],
    [/merienda|snack|tea/, 17 * 60],
    [/comida|almuerzo|lunch/, 13 * 60],
    [/desayun|breakfast/, 8 * 60],
    [/mañana|morning/, 8 * 60],
    [/tarde|afternoon/, 16 * 60],
    [/noche|night|evening/, 21 * 60],
  ];
  for (const [re, m] of rules) if (re.test(l)) return m;
  return null;
}

/** The hint as a time ("13:00"), to pre-fill the rough time of a new label. */
export function labelHintTime(label: string): string | null {
  const m = labelHintMinutes(label);
  return m === null ? null : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * When a moment roughly happens, "HH:MM": its time, else the rough time the
 * person chose for a label, else a guess from the label's words (moments made
 * before rough times existed). Null when nothing is known.
 */
export function roughTime(m: Pick<Moment, "label" | "time" | "usualTime">): string | null {
  return m.time ?? m.usualTime ?? (m.label ? labelHintTime(m.label) : null);
}

export function timeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** "06:00" → "6:00" (how people say it). */
export function clockName(hhmm: string): string {
  const [h, mm] = hhmm.split(":");
  return `${Number(h)}:${mm}`;
}

/** "06:00" → "6:00" (how people say it); labels as typed. */
export function momentName(m: Pick<Moment, "label" | "time">): string {
  if (m.label) return m.label;
  const [h, mm] = m.time!.split(":");
  return `${Number(h)}:${mm}`;
}

/** Index a new moment should be inserted at, given the current ordered list. */
export function placementIndex(list: Pick<Moment, "label" | "time" | "usualTime">[], key: number | null): number {
  if (key === null) return list.length;
  for (let i = 0; i < list.length; i++) {
    const rough = roughTime(list[i]);
    const k = rough ? timeMinutes(rough) : null;
    if (k !== null && k > key) return i;
  }
  return list.length;
}
