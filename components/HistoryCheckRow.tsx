"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitAction } from "@/lib/outbox";
import { toast } from "@/lib/toast";
import { t, type Lang } from "@/lib/i18n";
import { Reveal } from "@/components/Reveal";

/** A label moment ("With lunch") on a past day: ticked or not. Tap to correct it. */
export function HistoryCheckRow(p: {
  medicineId: number;
  medicineName: string;
  momentId: number;
  momentName: string;
  day: string;
  taken: boolean;
  takenTime: string | null;
  lang: Lang;
  /** A caregiver looking at someone else's history: no changes. */
  readOnly?: boolean;
}) {
  const { lang } = p;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function act(kind: "check" | "uncheck") {
    setBusy(true);
    const base = { medicineId: p.medicineId, momentId: p.momentId, day: p.day };
    const r = await submitAction(kind === "check" ? { kind, ...base, at: new Date().toISOString() } : { kind, ...base });
    setBusy(false);
    setOpen(false);
    if (!r.sent) toast(t(lang, "result.queued"));
    else if (r.ok === false) toast(t(lang, "result.error"));
    else router.refresh();
  }

  return (
    <li className="border-b border-ink/12 last:border-b-0">
      <button
        className={`flex w-full items-center justify-between gap-4 py-4 text-left ${p.readOnly ? "cursor-default" : ""}`}
        onClick={p.readOnly ? undefined : () => setOpen(!open)}
        aria-expanded={p.readOnly ? undefined : open}
      >
        <div>
          <p className="font-semibold">{p.medicineName}</p>
          <p className="text-sm text-ink/60">{p.momentName}</p>
        </div>
        <p className={`tabular text-sm font-semibold ${p.taken ? "text-ink" : "text-alert"}`}>
          {p.taken
            ? p.takenTime
              ? t(lang, "history.takenAt", { time: p.takenTime })
              : t(lang, "history.takenOnPlan")
            : t(lang, "history.notMarked")}
        </p>
      </button>
      <Reveal show={open}>
        <div className="flex flex-wrap gap-2 pb-4">
          {p.taken ? (
            <button className="pill pill-soft" disabled={busy} onClick={() => act("uncheck")}>
              {t(lang, "history.notTaken")}
            </button>
          ) : (
            <button className="pill pill-solid" disabled={busy} onClick={() => act("check")}>
              {t(lang, "history.markTaken")}
            </button>
          )}
        </div>
      </Reveal>
    </li>
  );
}
