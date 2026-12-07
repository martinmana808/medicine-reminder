import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import {
  lastTakenPerMedicine,
  latestDosePerMedicine,
  listMedicines,
  recentMissed,
} from "@/lib/repo";
import { takeTarget } from "@/lib/schedule";
import { fmtTime, fmtWhen, scheduleSummary } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { Dose, Medicine } from "@/lib/types";
import { TakeButtons } from "@/components/TakeButtons";
import { RemindersControl } from "@/components/RemindersControl";
import { SyncStatus } from "@/components/SyncStatus";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;
/** Past this, a due dose is shown as late (small red dot). */
const LATE_MS = 30 * 60_000;

export default async function Today() {
  const user = await requireUser();
  if (!user.onboarded) redirect("/welcome");
  const { language: lang, timezone: tz } = user;
  const now = new Date();

  const [meds, latest, lastTaken, missed] = await Promise.all([
    listMedicines(user.id),
    latestDosePerMedicine(user.id),
    lastTakenPerMedicine(user.id),
    recentMissed(user.id, new Date(now.getTime() - DAY_MS)),
  ]);

  const active = meds.filter((m) => m.active);
  const finished = meds.filter((m) => !m.active);

  // A dose is "due now" while a tap would still count for it (it's closer
  // than the next one). Past that point it shows as missed. A dose whose time
  // has come is due now even if the reminder clock hasn't run yet.
  const dueNow: { med: Medicine; at: Date }[] = [];
  const missedBy = new Map<number, Dose[]>();
  for (const d of missed) missedBy.set(d.medicineId, [...(missedBy.get(d.medicineId) ?? []), d]);
  for (const med of active) {
    const prev = latest.get(med.id);
    if (prev?.status === "due") {
      if (takeTarget(prev, med.nextDueAt, now) === "prev") {
        dueNow.push({ med, at: prev.scheduledAt });
        continue;
      }
      missedBy.set(med.id, [prev, ...(missedBy.get(med.id) ?? [])]);
    }
    if (med.nextDueAt && med.nextDueAt.getTime() <= now.getTime()) dueNow.push({ med, at: med.nextDueAt });
  }
  const dueIds = new Set(dueNow.map((d) => d.med.id));

  // Hero: the next upcoming dose (and everything due at that same minute).
  const upcoming = active
    .filter((m) => m.nextDueAt && m.nextDueAt.getTime() > now.getTime())
    .sort((a, b) => a.nextDueAt!.getTime() - b.nextDueAt!.getTime());
  const nextAt = upcoming[0]?.nextDueAt ?? null;
  const nextNames = nextAt
    ? upcoming
        .filter((m) => Math.floor(m.nextDueAt!.getTime() / 60_000) === Math.floor(nextAt.getTime() / 60_000))
        .map((m) => m.name)
    : [];

  if (meds.length === 0) {
    return (
      <div className="space-y-10">
        <RemindersControl lang={lang} variant="banner" />
        <div className="space-y-6 pt-16">
          <h1 className="text-5xl font-black leading-[1.05] tracking-tighter">{t(lang, "today.emptyTitle")}</h1>
          <Link href="/add" className="pill pill-solid !py-4 !px-6">
            {t(lang, "today.emptyCta")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-12">
      <div className="space-y-3">
        <RemindersControl lang={lang} variant="banner" />
        <SyncStatus lang={lang} />
      </div>

      {dueNow.length > 0 ? (
        <section className="space-y-6" aria-label={t(lang, "today.dueNow")}>
          <p className="label">{t(lang, "today.dueNow")}</p>
          <ul className="space-y-8">
            {dueNow.map(({ med, at }) => {
              const late = now.getTime() - at.getTime() > LATE_MS;
              return (
                <li key={`${med.id}-${at.getTime()}`} className="space-y-4">
                  <div className="space-y-1">
                    <p className="text-5xl font-black leading-[1.05] tracking-tighter">{med.name}</p>
                    <p className="tabular text-ink/60">
                      {late && (
                        <span className="mr-2 inline-block h-2 w-2 rounded-full bg-alert align-middle" aria-hidden />
                      )}
                      {t(lang, "today.dueAt", { time: fmtTime(at, tz, lang) })}
                    </p>
                  </div>
                  <TakeButtons medicineId={med.id} name={med.name} lang={lang} primary />
                </li>
              );
            })}
          </ul>
          {nextAt && (
            <p className="tabular text-ink/60">
              {t(lang, "today.next")} {fmtWhen(nextAt, tz, now, lang)} · {nextNames.join(" · ")}
            </p>
          )}
        </section>
      ) : (
        <section className="space-y-2" aria-label={t(lang, "today.next")}>
          <p className="label">{t(lang, "today.next")}</p>
          {nextAt ? (
            <>
              <p className="tabular text-8xl font-black leading-none tracking-tighter">
                {fmtTime(nextAt, tz, lang)}
              </p>
              <p className="text-xl font-semibold">{nextNames.join(" · ")}</p>
              {fmtWhen(nextAt, tz, now, lang) !== fmtTime(nextAt, tz, lang) && (
                <p className="text-ink/60">{fmtWhen(nextAt, tz, now, lang)}</p>
              )}
            </>
          ) : (
            <p className="text-4xl font-black tracking-tighter">{t(lang, "today.nothingNext")}</p>
          )}
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="label">{t(lang, "today.medicines")}</p>
          <Link href="/add" className="pill pill-soft !py-2">
            {t(lang, "today.add")}
          </Link>
        </div>
        <ul className="border-t-2 border-ink">
          {active
            .filter((m) => !dueIds.has(m.id))
            .map((med) => {
              const last = lastTaken.get(med.id);
              const missedHere = missedBy.get(med.id) ?? [];
              return (
                <li key={med.id} className="space-y-3 border-b border-ink/12 py-5 last:border-b-0">
                  <Link href={`/edit/${med.id}`} className="block">
                    <p className="text-xl font-bold tracking-tight">{med.name}</p>
                    <p className="text-sm text-ink/60">{scheduleSummary(med, tz, lang)}</p>
                  </Link>
                  <p className="tabular text-sm">
                    {med.nextDueAt && t(lang, "today.nextAt", { when: fmtWhen(med.nextDueAt, tz, now, lang) })}
                    {last?.takenAt && (
                      <span className="text-ink/60">
                        {" · "}
                        {t(lang, "today.lastTaken", { when: fmtWhen(last.takenAt, tz, now, lang) })}
                      </span>
                    )}
                  </p>
                  {missedHere.map((d) => (
                    <p key={d.id} className="tabular text-sm text-alert">
                      {t(lang, "today.missed", { when: fmtWhen(d.scheduledAt, tz, now, lang) })}
                    </p>
                  ))}
                  <TakeButtons medicineId={med.id} name={med.name} lang={lang} />
                </li>
              );
            })}
        </ul>
      </section>

      {finished.length > 0 && (
        <section className="space-y-2">
          <p className="label">{t(lang, "today.finished")}</p>
          <ul>
            {finished.map((med) => (
              <li key={med.id} className="border-b border-ink/12 py-3 last:border-b-0">
                <Link href={`/edit/${med.id}`} className="block text-ink/35">
                  <span className="font-semibold">{med.name}</span>
                  <span className="text-sm"> · {scheduleSummary(med, tz, lang)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
