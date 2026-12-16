import Link from "next/link";
import { ViewTransition } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import {
  dosesBetween,
  lastTakenPerMedicine,
  latestDosePerMedicine,
  listChecks,
  listMedicines,
  listMoments,
  listPauses,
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
import { PersonSwitch } from "@/components/PersonSwitch";
import { resolveView } from "@/lib/view";

export const dynamic = "force-dynamic";

/** Past this, a due dose is shown as late (small red dot). */
const LATE_MS = 30 * 60_000;

export default async function Today() {
  const user = await requireUser();
  if (!user.onboarded) redirect("/welcome");
  const lang = user.language;
  // A caregiver may be looking at someone else's day (read only, in their time zone).
  const view = await resolveView(user);
  const { userId: owner, timezone: tz, other } = view;
  const readOnly = !!other;
  const now = new Date();
  const { day, start, end } = dayBounds(now, tz);

  const [meds, moments, latest, lastTaken, todayDoses, checks, pauses] = await Promise.all([
    listMedicines(owner),
    listMoments(owner),
    latestDosePerMedicine(owner),
    lastTakenPerMedicine(owner),
    dosesBetween(owner, start, end),
    listChecks(owner, day, day),
    listPauses(owner, start),
  ]);

  // Paused ones (e.g. before surgery) aren't on the day; a quiet line says so.
  const active = meds.filter((m) => m.active && !m.pausedAt);
  const paused = meds.filter((m) => m.active && m.pausedAt);
  const switcher = view.patients.length > 0 && (
    <PersonSwitch
      people={[{ id: "me", name: t(lang, "care.me") }, ...view.patients.map((p) => ({ id: p.id, name: p.name }))]}
      current={other?.id ?? "me"}
    />
  );

  if (meds.length === 0) {
    return (
      <div className="space-y-10">
        <div className="space-y-3">
          <RemindersControl lang={lang} variant="banner" />
          {switcher}
        </div>
        <ViewTransition key={owner} enter="item-in" exit="item-out">
          {other ? (
            <div className="space-y-3 pt-10">
              <p className="label">{t(lang, "today.title")} · {other.name}</p>
              <h1 className="text-4xl font-black leading-[1.05] tracking-tighter">
                {t(lang, "care.noMeds", { name: other.name })}
              </h1>
            </div>
          ) : (
            <div className="space-y-6 pt-16">
              <h1 className="text-4xl font-black leading-[1.05] tracking-tighter">{t(lang, "today.emptyTitle")}</h1>
              <div className="flex flex-col items-start gap-3">
                <Link href="/add" className="pill pill-solid !px-6 !py-3.5 !text-base">
                  {t(lang, "today.emptyCta")}
                </Link>
                <Link href="/care" className="pill pill-soft !px-6 !py-3.5 !text-base">
                  {t(lang, "care.iAm")}
                </Link>
              </div>
            </div>
          )}
        </ViewTransition>
      </div>
    );
  }

  // Daily medicines: the day, moment by moment.
  const { groups } = buildToday({ medicines: meds, moments, doses: todayDoses, checks, pauses, now, tz });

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
        {switcher}
      </div>

      <ViewTransition>
        <header className="space-y-1">
          <p className="label">
            {t(lang, "today.title")}
            {other && ` · ${other.name}`}
          </p>
          <h1 className="text-4xl font-black leading-tight tracking-tighter">{fmtLongDay(now, tz, lang)}</h1>
          {allDone && <p className="text-lg font-semibold">{t(lang, "today.allDone")}</p>}
        </header>
      </ViewTransition>

      {dueNow.map(({ med, at }) => {
        const late = now.getTime() - at.getTime() > LATE_MS;
        return (
          <ViewTransition key={`due-${med.id}`} enter="item-in" exit="item-out">
          <section className="space-y-4 rounded-3xl border-2 border-ink bg-surface p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="label">{t(lang, "today.dueNow")}</p>
              <span className="pill pill-solid !px-3 !py-1 !text-sm">{t(lang, "today.now")}</span>
            </div>
            <div className="space-y-1">
              <p className="text-3xl font-black leading-[1.05] tracking-tighter">{med.name}</p>
              <p className="tabular text-ink/60">
                {late && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-alert align-middle" aria-hidden />}
                {t(lang, "today.dueAt", { time: fmtTime(at, tz, lang) })}
              </p>
            </div>
            {!readOnly && <TakeButtons medicineId={med.id} name={med.name} lang={lang} primary />}
          </section>
          </ViewTransition>
        );
      })}

      {groups.map((g) => (
        <ViewTransition key={`moment-${g.momentId}`} enter="item-in" exit="item-out">
        <MomentCard
          key={g.rows.map((r) => r.state + r.takenAt?.getTime()).join("|")}
          name={g.name}
          state={g.state}
          current={g.momentId === currentId}
          lang={lang}
          readOnly={readOnly}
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
        </ViewTransition>
      ))}

      {interval.filter((m) => !dueIds.has(m.id)).length > 0 && (
        <ViewTransition enter="item-in" exit="item-out">
        <section className="space-y-2">
          <p className="label">{t(lang, "today.everyHours")}</p>
          <ul className="space-y-3">
            {interval
              .filter((m) => !dueIds.has(m.id))
              .map((med) => {
                const last = lastTaken.get(med.id);
                return (
                  <li key={med.id} className="space-y-3 rounded-3xl bg-surface p-5">
                    <div>
                      <p className="text-xl font-bold tracking-tight">{med.name}</p>
                      <p className="text-sm text-ink/60">{scheduleSummary(med, tz, lang)}</p>
                    </div>
                    <p className="tabular">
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
                    {!readOnly && <TakeButtons medicineId={med.id} name={med.name} lang={lang} />}
                  </li>
                );
              })}
          </ul>
        </section>
        </ViewTransition>
      )}

      {paused.length > 0 && (
        <ViewTransition enter="item-in" exit="item-out">
          <p className="text-ink/60">
            <Link href="/medicines" className="underline decoration-ink/35 underline-offset-4">
              {t(lang, "today.paused", { names: paused.map((m) => m.name).join(", ") })}
            </Link>
          </p>
        </ViewTransition>
      )}
    </div>
  );
}
