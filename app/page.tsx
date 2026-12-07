import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import {
  dosesBetween,
  lastTakenPerMedicine,
  latestDosePerMedicine,
  listChecks,
  listMedicines,
  listMoments,
} from "@/lib/repo";
import { takeTarget } from "@/lib/schedule";
import { buildToday, dayBounds } from "@/lib/today";
import { fmtLongDay, fmtTime, fmtWhen, scheduleSummary } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { Medicine } from "@/lib/types";
import { TakeButtons } from "@/components/TakeButtons";
import { MomentCard } from "@/components/MomentCard";
import { RemindersControl } from "@/components/RemindersControl";
import { SyncStatus } from "@/components/SyncStatus";

export const dynamic = "force-dynamic";

/** Past this, a due dose is shown as late (small red dot). */
const LATE_MS = 30 * 60_000;

export default async function Today() {
  const user = await requireUser();
  if (!user.onboarded) redirect("/welcome");
  const { language: lang, timezone: tz } = user;
  const now = new Date();
  const { day, start, end } = dayBounds(now, tz);

  const [meds, moments, latest, lastTaken, todayDoses, checks] = await Promise.all([
    listMedicines(user.id),
    listMoments(user.id),
    latestDosePerMedicine(user.id),
    lastTakenPerMedicine(user.id),
    dosesBetween(user.id, start, end),
    listChecks(user.id, day, day),
  ]);

  const active = meds.filter((m) => m.active);
  const finished = meds.filter((m) => !m.active);

  if (meds.length === 0) {
    return (
      <div className="space-y-10">
        <RemindersControl lang={lang} variant="banner" />
        <div className="space-y-6 pt-16">
          <h1 className="text-5xl font-black leading-[1.05] tracking-tighter">{t(lang, "today.emptyTitle")}</h1>
          <Link href="/add" className="pill pill-solid !px-6 !py-4 !text-lg">
            {t(lang, "today.emptyCta")}
          </Link>
        </div>
      </div>
    );
  }

  // Daily medicines: the day, moment by moment.
  const { groups } = buildToday({ medicines: meds, moments, doses: todayDoses, checks, now, tz });

  // Every-few-hours medicines: due now (closest-dose rule), or their next time.
  const interval = active.filter((m) => m.type === "interval");
  const dueNow: { med: Medicine; at: Date }[] = [];
  for (const med of interval) {
    const prev = latest.get(med.id);
    if (prev?.status === "due" && takeTarget(prev, med.nextDueAt, now) === "prev") {
      dueNow.push({ med, at: prev.scheduledAt });
    } else if (med.nextDueAt && med.nextDueAt.getTime() <= now.getTime()) {
      dueNow.push({ med, at: med.nextDueAt });
    }
  }
  const dueIds = new Set(dueNow.map((d) => d.med.id));
  // The moment to do now: one whose time has come; else, in the day's order,
  // the first not done yet (a label like "With lunch" only if no time comes first).
  const firstPending = groups.find((g) => g.state === "open" || g.state === "later");
  const currentId =
    groups.find((g) => g.state === "now")?.momentId ?? (firstPending?.state === "open" ? firstPending.momentId : null);
  const allDone = groups.length > 0 && groups.every((g) => g.state === "done") && dueNow.length === 0;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <RemindersControl lang={lang} variant="banner" />
        <SyncStatus lang={lang} />
      </div>

      <header className="space-y-1">
        <p className="label">{t(lang, "today.title")}</p>
        <h1 className="text-4xl font-black leading-tight tracking-tighter">{fmtLongDay(now, tz, lang)}</h1>
        {allDone && <p className="text-xl font-semibold">{t(lang, "today.allDone")}</p>}
      </header>

      {dueNow.map(({ med, at }) => {
        const late = now.getTime() - at.getTime() > LATE_MS;
        return (
          <section key={`${med.id}-${at.getTime()}`} className="space-y-4 rounded-3xl border-2 border-ink p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="label">{t(lang, "today.dueNow")}</p>
              <span className="pill pill-solid !px-3 !py-1 !text-sm">{t(lang, "today.now")}</span>
            </div>
            <div className="space-y-1">
              <p className="text-4xl font-black leading-[1.05] tracking-tighter">{med.name}</p>
              <p className="tabular text-lg text-ink/60">
                {late && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-alert align-middle" aria-hidden />}
                {t(lang, "today.dueAt", { time: fmtTime(at, tz, lang) })}
              </p>
            </div>
            <TakeButtons medicineId={med.id} name={med.name} lang={lang} primary />
          </section>
        );
      })}

      {groups.map((g) => (
        <MomentCard
          key={`${g.momentId}-${g.rows.map((r) => r.state + r.takenAt?.getTime()).join("|")}`}
          name={g.name}
          state={g.state}
          current={g.momentId === currentId}
          lang={lang}
          rows={g.rows.map((r) => ({
            key: r.key,
            medicineId: r.medicineId,
            name: r.name,
            momentId: r.momentId,
            kind: r.kind,
            slotIso: r.slotIso,
            day: r.day,
            state: r.state,
            takenTime: r.takenAt ? fmtTime(r.takenAt, tz, lang) : null,
            doseId: r.doseId,
            canTake: r.canTake,
            canUndo: r.canUndo,
          }))}
        />
      ))}

      {interval.filter((m) => !dueIds.has(m.id)).length > 0 && (
        <section className="space-y-2">
          <p className="label">{t(lang, "today.everyHours")}</p>
          <ul className="space-y-3">
            {interval
              .filter((m) => !dueIds.has(m.id))
              .map((med) => {
                const last = lastTaken.get(med.id);
                return (
                  <li key={med.id} className="space-y-3 rounded-3xl bg-ink/6 p-5">
                    <div>
                      <p className="text-2xl font-bold tracking-tight">{med.name}</p>
                      <p className="text-ink/60">{scheduleSummary(med, tz, lang)}</p>
                    </div>
                    <p className="tabular text-lg">
                      {med.nextDueAt && (
                        <span className="font-semibold">
                          {t(lang, "today.nextAt", { when: fmtWhen(med.nextDueAt, tz, now, lang) })}
                        </span>
                      )}
                      {last?.takenAt && (
                        <span className="text-ink/60">
                          {" · "}
                          {t(lang, "today.lastTaken", { when: fmtWhen(last.takenAt, tz, now, lang) })}
                        </span>
                      )}
                    </p>
                    <TakeButtons medicineId={med.id} name={med.name} lang={lang} />
                  </li>
                );
              })}
          </ul>
        </section>
      )}

      <section className="space-y-2 pt-4">
        <div className="flex items-center justify-between">
          <p className="label">{t(lang, "today.yourMeds")}</p>
          <Link href="/add" className="pill pill-solid">
            {t(lang, "today.add")}
          </Link>
        </div>
        <ul className="border-t-2 border-ink">
          {active.map((med) => (
            <li key={med.id} className="border-b border-ink/12 last:border-b-0">
              <Link href={`/edit/${med.id}`} className="flex items-center justify-between gap-4 py-4">
                <span className="min-w-0">
                  <span className="block text-lg font-bold">{med.name}</span>
                  <span className="block text-ink/60">{scheduleSummary(med, tz, lang, moments)}</span>
                </span>
                <span className="text-2xl text-ink/35" aria-hidden>
                  ›
                </span>
              </Link>
            </li>
          ))}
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
                  <span className="text-sm"> · {scheduleSummary(med, tz, lang, moments)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
