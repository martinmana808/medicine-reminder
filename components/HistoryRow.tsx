"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitAction } from "@/lib/outbox";
import { Reveal } from "@/components/Reveal";
import { toast } from "@/lib/toast";
import { t, type Lang } from "@/lib/i18n";

/** HH:MM on the day of the dose (or the day either side, whichever is closest to it). */
function nearDose(hhmm: string, dueIso: string): Date {
  const due = new Date(dueIso);
  const [h, m] = hhmm.split(":").map(Number);
  let best: Date | null = null;
  for (const shift of [-1, 0, 1]) {
    const d = new Date(due);
    d.setDate(d.getDate() + shift);
    d.setHours(h, m, 0, 0);
    if (!best || Math.abs(d.getTime() - due.getTime()) < Math.abs(best.getTime() - due.getTime())) best = d;
  }
  return best!;
}

export type HistoryRowProps = {
  doseId: number;
  medicineName: string;
  status: "due" | "taken" | "missed";
  dueTime: string; // "09:00"
  dueIso: string;
  takenTime: string | null; // "10:05"
  timeEntered: boolean;
  lang: Lang;
  /** A caregiver looking at someone else's history: no changes. */
  readOnly?: boolean;
};

/** One log entry. Tap to change it: mark taken (now / at a time), not taken, delete. */
export function HistoryRow(p: HistoryRowProps) {
  const { lang } = p;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [when, setWhen] = useState(p.dueTime);
  const [busy, setBusy] = useState(false);

  async function act(action: { kind: string } & Record<string, unknown>) {
    setBusy(true);
    const r = await submitAction(action);
    if (!r.sent) toast(t(lang, "result.queued"));
    else if (r.ok === false) toast(t(lang, "result.error"));
    setBusy(false);
    setOpen(false);
    setPicking(false);
    if (r.sent) router.refresh();
  }

  const status =
    p.status === "taken"
      ? p.takenTime
        ? t(lang, "history.takenAt", { time: p.takenTime })
        : t(lang, "history.takenOnPlan")
      : p.status === "missed"
        ? t(lang, "history.missed")
        : t(lang, "history.pending");

  return (
    <li className="border-b border-ink/12 last:border-b-0">
      <button
        className={`flex w-full items-center justify-between gap-4 py-4 text-left ${p.readOnly ? "cursor-default" : ""}`}
        onClick={p.readOnly ? undefined : () => setOpen(!open)}
        aria-expanded={p.readOnly ? undefined : open}
      >
        <div>
          <p className="font-semibold">{p.medicineName}</p>
          <p className="text-sm text-ink/60 tabular">{t(lang, "history.dueAt", { time: p.dueTime })}</p>
        </div>
        <p className={`text-sm font-semibold tabular ${p.status === "missed" ? "text-alert" : p.status === "taken" ? "text-ink" : "text-ink/60"}`}>
          {status}
        </p>
      </button>

      <Reveal show={open && !picking}>
        <div className="flex flex-wrap gap-2 pb-4">
          {p.status !== "taken" && (
            <button className="pill pill-solid" disabled={busy} onClick={() => act({ kind: "markDose", doseId: p.doseId, at: null })}>
              {t(lang, "history.markTaken")}
            </button>
          )}
          <button className="pill pill-soft" disabled={busy} onClick={() => setPicking(true)}>
            {t(lang, "history.markTakenAt")}
          </button>
          {p.status === "taken" && (
            <button className="pill pill-soft" disabled={busy} onClick={() => act({ kind: "unmarkDose", doseId: p.doseId })}>
              {t(lang, "history.notTaken")}
            </button>
          )}
          <button
            className="pill pill-alert"
            disabled={busy}
            onClick={() => {
              if (confirm(t(lang, "history.confirmDelete"))) act({ kind: "deleteDose", doseId: p.doseId });
            }}
          >
            {t(lang, "history.delete")}
          </button>
        </div>
      </Reveal>

      <Reveal show={open && picking}>
        <div className="flex flex-wrap items-center gap-2 pb-4">
          <input
            type="time"
            className="field tabular !w-auto"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            aria-label={t(lang, "history.markTakenAt")}
          />
          <button
            className="pill pill-solid"
            disabled={busy || !when}
            onClick={() => act({ kind: "markDose", doseId: p.doseId, at: nearDose(when, p.dueIso).toISOString() })}
          >
            {t(lang, "common.save")}
          </button>
          <button className="pill text-ink/60" onClick={() => setPicking(false)}>
            {t(lang, "common.cancel")}
          </button>
        </div>
      </Reveal>
    </li>
  );
}
