"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitAction } from "@/lib/outbox";
import { toast } from "@/lib/toast";
import { t, type Lang } from "@/lib/i18n";
import { Reveal } from "@/components/Reveal";

function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Today at HH:MM on this phone; if that's in the future, it was yesterday. */
export function timeToDate(hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  if (d.getTime() > Date.now() + 60_000) d.setDate(d.getDate() - 1);
  return d;
}

/**
 * "Taken" and "Taken at…" for a medicine. A plain tap counts for the dose
 * closest to now and keeps the plan; "Taken at…" moves an every-X-hours plan.
 */
export function TakeButtons({
  medicineId,
  name,
  lang,
  primary = false,
}: {
  medicineId: number;
  name: string;
  lang: Lang;
  primary?: boolean;
}) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [when, setWhen] = useState(nowHHMM);
  const [busy, setBusy] = useState(false);

  async function take(at: Date, timeEntered: boolean) {
    setBusy(true);
    try {
      const r = await submitAction({
        kind: "take",
        medicineId,
        at: at.toISOString(),
        timeEntered,
      });
      if (!r.sent) toast(t(lang, "result.queued"));
      else if (r.message) toast(r.message);
      else if (r.ok === false) toast(t(lang, "result.error"));
      setPicking(false);
      if (r.sent) router.refresh(); // offline: nothing changed on the server yet
    } finally {
      setBusy(false);
    }
  }

  const titleId = `when-${medicineId}`;
  return (
    <div>
      <Reveal show={!picking}>
        <div className={primary ? "space-y-2" : "flex flex-wrap items-center gap-x-4 gap-y-2"}>
          <button
            className={`pill ${primary ? "pill-solid w-full !py-4 !text-lg" : "pill-quiet !px-6"}`}
            disabled={busy}
            onClick={() => take(new Date(), false)}
          >
            {t(lang, "action.taken")}
          </button>
          <button
            className={`block py-2 font-semibold text-ink/60 underline underline-offset-4 ${primary ? "mx-auto" : ""}`}
            onClick={() => {
              setWhen(nowHHMM());
              setPicking(true);
            }}
          >
            {t(lang, "action.takenAt")}
          </button>
        </div>
      </Reveal>
      <Reveal show={picking}>
        <div className="space-y-3 rounded-3xl bg-ink/6 p-4" role="group" aria-labelledby={titleId}>
          <p id={titleId} className="text-lg font-bold leading-snug">
            {t(lang, "action.whenTitle", { name })}
          </p>
          <input
            type="time"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="field tabular text-center !text-2xl font-bold"
            aria-labelledby={titleId}
          />
          <div className="flex gap-2">
            <button
              className="pill pill-solid flex-1"
              disabled={busy || !when}
              onClick={() => take(timeToDate(when), true)}
            >
              {t(lang, "common.save")}
            </button>
            <button className="pill flex-1 text-ink/60" onClick={() => setPicking(false)}>
              {t(lang, "common.cancel")}
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
