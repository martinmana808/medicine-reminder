"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { submitAction } from "@/lib/outbox";
import { toast } from "@/lib/toast";
import { t, type Lang } from "@/lib/i18n";
import type { GroupState, RowState } from "@/lib/today";

export type MomentRowView = {
  key: string;
  medicineId: number;
  name: string;
  momentId: number;
  kind: "slot" | "check";
  slotIso: string | null;
  day: string;
  state: RowState;
  takenTime: string | null;
  doseId: number | null;
  canTake: boolean;
  canUndo: boolean;
};

function hhmmNow() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * One moment of the day on Today: its medicines, a big "Mark taken" for each, and
 * "I took them all". A done moment keeps its shape in a tint of the ink. Two
 * hours late, a medicine says "Not taken" but can still be ticked. For a
 * caregiver (readOnly) it only shows how it's going.
 * Taps show right away; they're saved on the phone first (offline queue).
 * Changes run as transitions, so the card morphs (folds, grows) instead of
 * jumping; the <ViewTransition> around it lives on the Today page.
 */
export function MomentCard({
  name,
  state,
  current,
  rows,
  lang,
  readOnly = false,
}: {
  name: string;
  state: GroupState;
  /** The moment to do now: outlined, with solid buttons. Others stay quieter. */
  current: boolean;
  rows: MomentRowView[];
  lang: Lang;
  /** A caregiver looking at someone else's day: states only, no buttons. */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [local, setLocal] = useState<Record<string, "taken" | "undone">>({});
  const [busy, setBusy] = useState(false);

  const view = rows.map((r): MomentRowView => {
    const o = local[r.key];
    if (o === "taken") return { ...r, state: "taken", takenTime: r.takenTime ?? hhmmNow(), canTake: false, canUndo: false };
    if (o === "undone")
      return { ...r, state: r.kind === "check" ? "open" : "due", takenTime: null, canTake: true, canUndo: false };
    return r;
  });
  const allDone = view.every((r) => r.state === "taken");
  const shown: GroupState = allDone ? "done" : state;
  const takeable = readOnly ? [] : view.filter((r) => r.canTake);

  function takeAction(r: MomentRowView) {
    const at = new Date().toISOString();
    return r.kind === "slot"
      ? { kind: "takeSlot", medicineId: r.medicineId, slot: r.slotIso, at }
      : { kind: "check", medicineId: r.medicineId, momentId: r.momentId, day: r.day, at };
  }
  function undoAction(r: MomentRowView) {
    return r.kind === "slot"
      ? { kind: "unmarkDose", doseId: r.doseId }
      : { kind: "uncheck", medicineId: r.medicineId, momentId: r.momentId, day: r.day };
  }

  async function run(list: { row: MomentRowView; mark: "taken" | "undone" }[]) {
    if (!list.length) return;
    setBusy(true);
    startTransition(() => {
      setLocal((prev) => ({ ...prev, ...Object.fromEntries(list.map((x) => [x.row.key, x.mark])) }));
    });
    let allSent = true;
    let failed = false;
    let message: string | undefined;
    for (const x of list) {
      const r = await submitAction(x.mark === "taken" ? takeAction(x.row) : undoAction(x.row));
      if (!r.sent) allSent = false;
      else if (r.ok === false) failed = true;
      else if (r.message) message = r.message;
    }
    setBusy(false);
    if (!allSent) toast(t(lang, "result.queued"));
    else if (failed) toast(t(lang, "result.error"));
    else if (message) toast(message);
    if (allSent) router.refresh(); // offline: keep showing the taps until they sync
  }

  const strong = current || shown === "now";
  // Same layout in every state; only colours change (and they fade):
  // to take = white card (outlined if it's the one to do now), done = the same
  // card in a tint of the ink. Same border width always, so nothing shifts.
  const boxed = shown === "done" ? "border-transparent bg-ink/6" : strong ? "border-ink bg-surface" : "border-transparent bg-surface";
  return (
    <section
      className={`space-y-1 rounded-3xl border-2 p-5 transition-colors duration-300 ease-out ${boxed}`}
      aria-label={name}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className={`tabular text-2xl font-black tracking-tight ${shown === "later" ? "text-ink/60" : ""}`}>{name}</h2>
        {shown === "now" && <span className="pill pill-solid !min-h-0 !px-3 !py-1 !text-sm">{t(lang, "today.now")}</span>}
        {shown === "later" && <span className="label">{t(lang, "today.later")}</span>}
        {shown === "done" && (
          <span className="text-xl font-bold text-ink/60" aria-hidden>
            ✓
          </span>
        )}
      </div>

      <ul>
        {view.map((r) => (
          <li key={r.key} className="flex min-h-14 items-center justify-between gap-3 border-b border-ink/12 py-2 last:border-b-0">
            <span className={`min-w-0 text-lg font-semibold leading-tight ${r.state === "taken" ? "text-ink/60" : ""}`}>
              {r.name}
              {r.state === "late" && !readOnly && (
                <span className="block text-sm font-semibold text-alert">{t(lang, "today.notTaken")}</span>
              )}
            </span>
            {r.state === "taken" ? (
              <span className="flex shrink-0 items-center gap-3">
                <span className="tabular font-semibold text-ink/60">
                  ✓ {r.takenTime ? t(lang, "today.takenAt", { time: r.takenTime }) : t(lang, "today.taken")}
                </span>
                {r.canUndo && !readOnly && (
                  <button
                    className="py-2 text-sm font-semibold text-ink/60 underline underline-offset-4"
                    disabled={busy}
                    onClick={() => run([{ row: r, mark: "undone" }])}
                  >
                    {t(lang, "today.undo")}
                  </button>
                )}
              </span>
            ) : r.state === "missed" || (r.state === "late" && readOnly) ? (
              <span className="shrink-0 text-sm font-semibold text-alert">{t(lang, "today.notTaken")}</span>
            ) : readOnly ? (
              r.state === "due" && <span className="shrink-0 text-sm font-semibold text-ink/60">{t(lang, "care.dueNow")}</span>
            ) : r.canTake ? (
              <button
                className={`pill shrink-0 !px-5 ${strong ? "pill-solid" : "pill-quiet"}`}
                disabled={busy}
                onClick={() => run([{ row: r, mark: "taken" }])}
              >
                {t(lang, "action.taken")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {takeable.length >= 2 && (
        <div className="pt-2">
          <button
            className={`pill w-full !py-3.5 ${strong ? "pill-solid" : "pill-quiet"}`}
            disabled={busy}
            onClick={() => run(takeable.map((row) => ({ row, mark: "taken" as const })))}
          >
            {t(lang, "today.tookAll")}
          </button>
        </div>
      )}
    </section>
  );
}
