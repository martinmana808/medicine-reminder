"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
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
 * One moment of the day on Today: its medicines, a big "Taken" for each, and
 * "I took them all". A moment that's all done folds into one quiet line.
 * Taps show right away; they're saved on the phone first (offline queue).
 */
export function MomentCard({
  name,
  state,
  current,
  rows,
  lang,
}: {
  name: string;
  state: GroupState;
  /** The moment to do now: outlined, with solid buttons. Others stay quieter. */
  current: boolean;
  rows: MomentRowView[];
  lang: Lang;
}) {
  const router = useRouter();
  const [local, setLocal] = useState<Record<string, "taken" | "undone">>({});
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const view = rows.map((r): MomentRowView => {
    const o = local[r.key];
    if (o === "taken") return { ...r, state: "taken", takenTime: r.takenTime ?? hhmmNow(), canTake: false, canUndo: false };
    if (o === "undone")
      return { ...r, state: r.kind === "check" ? "open" : "due", takenTime: null, canTake: true, canUndo: false };
    return r;
  });
  const allDone = view.every((r) => r.state === "taken");
  const shown: GroupState = allDone ? "done" : state;
  const takeable = view.filter((r) => r.canTake);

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
    setLocal((prev) => ({ ...prev, ...Object.fromEntries(list.map((x) => [x.row.key, x.mark])) }));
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

  if (shown === "done" && !expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="flex w-full items-center justify-between gap-4 rounded-3xl px-5 py-4 text-left"
        aria-expanded={false}
      >
        <span className="min-w-0 text-ink/60">
          <span className="tabular text-xl font-black text-ink/60">{name}</span>
          <span className="text-lg"> · {view.map((r) => r.name).join(", ")}</span>
        </span>
        <span className="shrink-0 text-xl font-bold text-ink/60" aria-label="✓">
          ✓
        </span>
      </button>
    );
  }

  const strong = current || shown === "now";
  const boxed = strong ? "border-2 border-ink" : "bg-ink/6";
  return (
    <section className={`space-y-2 rounded-3xl p-5 ${boxed}`} aria-label={name}>
      <div className="flex items-center justify-between gap-3">
        <h2 className={`tabular text-3xl font-black tracking-tight ${shown === "later" ? "text-ink/60" : ""}`}>{name}</h2>
        {shown === "now" && <span className="pill pill-solid !px-3 !py-1 !text-sm">{t(lang, "today.now")}</span>}
        {shown === "later" && <span className="label">{t(lang, "today.later")}</span>}
        {shown === "done" && (
          <button className="text-ink/60" onClick={() => setExpanded(false)} aria-expanded>
            ✓
          </button>
        )}
      </div>

      <ul>
        {view.map((r) => (
          <li key={r.key} className="flex min-h-16 items-center justify-between gap-3 border-b border-ink/12 py-2 last:border-b-0">
            <span className={`min-w-0 text-xl font-semibold leading-tight ${r.state === "taken" ? "text-ink/60" : ""}`}>
              {r.name}
            </span>
            {r.state === "taken" ? (
              <span className="flex shrink-0 items-center gap-3">
                <span className="tabular text-lg font-semibold text-ink/60">✓ {r.takenTime}</span>
                {r.canUndo && (
                  <button
                    className="py-2 text-sm font-semibold text-ink/60 underline underline-offset-4"
                    disabled={busy}
                    onClick={() => run([{ row: r, mark: "undone" }])}
                  >
                    {t(lang, "today.undo")}
                  </button>
                )}
              </span>
            ) : r.state === "missed" ? (
              <span className="shrink-0 font-semibold text-alert">{t(lang, "today.notTaken")}</span>
            ) : r.canTake ? (
              <button
                className={`pill shrink-0 !px-5 !py-3 !text-lg ${strong ? "pill-solid" : "pill-soft !bg-bg"}`}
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
        <button
          className={`pill w-full !py-4 !text-lg ${strong ? "pill-solid" : "pill-soft !bg-bg"}`}
          disabled={busy}
          onClick={() => run(takeable.map((row) => ({ row, mark: "taken" as const })))}
        >
          {t(lang, "today.tookAll")}
        </button>
      )}
    </section>
  );
}
