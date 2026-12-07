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

export function timeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** "06:00" → "6:00" (how people say it); labels as typed. */
export function momentName(m: Pick<Moment, "label" | "time">): string {
  if (m.label) return m.label;
  const [h, mm] = m.time!.split(":");
  return `${Number(h)}:${mm}`;
}

/** Index a new moment should be inserted at, given the current ordered list. */
export function placementIndex(list: Pick<Moment, "label" | "time">[], key: number | null): number {
  if (key === null) return list.length;
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    const k = m.time ? timeMinutes(m.time) : labelHintMinutes(m.label!);
    if (k !== null && k > key) return i;
  }
  return list.length;
}
