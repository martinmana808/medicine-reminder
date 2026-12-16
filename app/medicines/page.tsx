import Link from "next/link";
import { redirect } from "next/navigation";
import { ViewTransition } from "react";
import { requireUser } from "@/lib/session";
import { listMedicines, listMoments } from "@/lib/repo";
import { fmtDate, scheduleSummary } from "@/lib/format";
import { t } from "@/lib/i18n";
import { resolveView } from "@/lib/view";
import { PersonSwitch } from "@/components/PersonSwitch";
import { PauseButton } from "@/components/PauseButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Medicines" };

/**
 * Medicines tab: everything she takes, to add, change, pause or stop one. A
 * caregiver manages the person they're looking at (the switch at the top).
 */
export default async function MedicinesPage() {
  const user = await requireUser();
  if (!user.onboarded) redirect("/welcome");
  const lang = user.language;
  const view = await resolveView(user);
  const { userId: owner, timezone: tz, other } = view;
  const [meds, moments] = await Promise.all([listMedicines(owner), listMoments(owner)]);
  const running = meds.filter((m) => m.active && !m.pausedAt);
  const paused = meds.filter((m) => m.active && m.pausedAt);
  const finished = meds.filter((m) => !m.active);

  return (
    <div className="space-y-8">
      {view.patients.length > 0 && (
        <PersonSwitch
          people={[{ id: "me", name: t(lang, "care.me") }, ...view.patients.map((p) => ({ id: p.id, name: p.name }))]}
          current={other?.id ?? "me"}
        />
      )}

      <ViewTransition key={owner} enter="item-in" exit="item-out">
        <div className="space-y-8">
          <div className="flex items-end justify-between gap-4">
            <h1 className="text-4xl font-black leading-[1.05] tracking-tighter">
              {other ? t(lang, "medicines.of", { name: other.name }) : t(lang, "medicines.title")}
            </h1>
            <Link href="/add" className="pill pill-solid shrink-0">
              {t(lang, "today.add")}
            </Link>
          </div>

          {running.length === 0 && paused.length === 0 ? (
            <div className="space-y-4 rounded-3xl bg-surface p-5">
              <p className="text-lg font-bold">
                {other ? t(lang, "care.noMeds", { name: other.name }) : t(lang, "today.emptyTitle")}
              </p>
              <Link href="/add" className="pill pill-solid">
                {t(lang, "today.emptyCta")}
              </Link>
            </div>
          ) : (
            running.length > 0 && (
              <ul className="overflow-hidden rounded-3xl bg-surface">
                {running.map((med) => (
                  <ViewTransition key={med.id} name={`med-${med.id}`} enter="item-in" exit="item-out">
                    <li className="border-b border-ink/12 last:border-b-0">
                      <Link href={`/edit/${med.id}`} className="flex items-center justify-between gap-4 px-5 py-4">
                        <span className="min-w-0">
                          <span className="block text-lg font-bold">{med.name}</span>
                          <span className="block text-sm text-ink/60">{scheduleSummary(med, tz, lang, moments)}</span>
                        </span>
                        <span className="text-2xl text-ink/35" aria-hidden>
                          ›
                        </span>
                      </Link>
                    </li>
                  </ViewTransition>
                ))}
              </ul>
            )
          )}

          {paused.length > 0 && (
            <ViewTransition enter="item-in" exit="item-out">
              <section className="space-y-2">
                <p className="label">{t(lang, "medicines.paused")}</p>
                <ul className="overflow-hidden rounded-3xl bg-surface">
                  {paused.map((med) => (
                    <ViewTransition key={med.id} name={`med-${med.id}`} enter="item-in" exit="item-out">
                      <li className="flex items-center gap-3 border-b border-ink/12 py-3 pl-5 pr-4 last:border-b-0">
                        <Link href={`/edit/${med.id}`} className="min-w-0 flex-1 py-1">
                          <span className="block text-lg font-bold text-ink/60">{med.name}</span>
                          <span className="block text-sm text-ink/60">
                            {t(lang, "medicines.pausedSince", { date: fmtDate(med.pausedAt!, tz, lang) })}
                          </span>
                        </Link>
                        <PauseButton medicineId={med.id} name={med.name} paused lang={lang} className="shrink-0" />
                      </li>
                    </ViewTransition>
                  ))}
                </ul>
              </section>
            </ViewTransition>
          )}

          {finished.length > 0 && (
            <section className="space-y-2">
              <p className="label">{t(lang, "today.finished")}</p>
              <ul>
                {finished.map((med) => (
                  <ViewTransition key={med.id} name={`med-${med.id}`} enter="item-in" exit="item-out">
                    <li className="border-b border-ink/12 last:border-b-0">
                      <Link href={`/edit/${med.id}`} className="block py-3 text-ink/35">
                        <span className="font-semibold">{med.name}</span>
                        <span className="text-sm"> · {scheduleSummary(med, tz, lang, moments)}</span>
                      </Link>
                    </li>
                  </ViewTransition>
                ))}
              </ul>
            </section>
          )}
        </div>
      </ViewTransition>
    </div>
  );
}
