import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getMedicine, getSettings, listMoments, medicineOwner } from "@/lib/repo";
import { canManage, listPatients } from "@/lib/care";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { MedicineForm } from "@/components/MedicineForm";
import { DeleteButton } from "@/components/DeleteButton";
import { PauseButton } from "@/components/PauseButton";
import { PausedNotice } from "@/components/PausedNotice";
import { Reveal } from "@/components/Reveal";
import { UndoLastTakeButton } from "@/components/UndoLastTakeButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit medicine" };

const DAY_MS = 86_400_000;

/** Change, pause or delete a medicine: your own, or one of someone you look after. */
export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const lang = user.language;
  const id = Number((await params).id);
  const owner = await medicineOwner(id);
  if (!owner || !(await canManage(user.id, owner))) notFound();
  const mine = owner === user.id;
  const [med, moments, other, { timezone: tz }] = await Promise.all([
    getMedicine(owner, id),
    listMoments(owner),
    mine ? null : listPatients(user.id).then((ps) => ps.find((p) => p.id === owner) ?? null),
    getSettings(owner),
  ]);
  if (!med) notFound();
  const paused = !!med.pausedAt && med.active;

  const durationDays = med.endAt
    ? Math.max(1, Math.round((med.endAt.getTime() - med.startAt.getTime()) / DAY_MS))
    : null;

  return (
    <div className="space-y-12">
      <div className="space-y-8">
        <Link href="/medicines" className="inline-block font-semibold text-ink/60">
          {t(lang, "common.back")}
        </Link>
        <div className="space-y-1">
          {other && <p className="label">{t(lang, "edit.of", { name: other.name })}</p>}
          <h1 className="text-4xl font-black leading-[1.05] tracking-tighter">{med.name}</h1>
        </div>

        <PausedNotice
          medicineId={med.id}
          name={med.name}
          lang={lang}
          title={paused ? t(lang, "edit.pausedTitle", { date: fmtDate(med.pausedAt!, tz, lang) }) : null}
        />

        <MedicineForm
          lang={lang}
          moments={moments}
          initial={{
            id: med.id,
            name: med.name,
            type: med.type,
            intervalHours: med.intervalHours,
            momentIds: med.momentIds,
            startAtIso: med.startAt.toISOString(),
            durationDays,
          }}
        />
      </div>

      <div className="border-t-2 border-ink">
        <Reveal show={med.active && !paused}>
          <section className="space-y-3 border-b border-ink/12 py-6">
            <p className="label">{t(lang, "edit.pauseLabel")}</p>
            <p className="text-ink/60">{t(lang, "edit.pauseHint")}</p>
            <PauseButton medicineId={med.id} name={med.name} paused={false} lang={lang} back />
          </section>
        </Reveal>

        {mine && (
          <section className="space-y-3 border-b border-ink/12 py-6">
            <p className="label">{t(lang, "edit.undoLabel")}</p>
            <UndoLastTakeButton medicineId={med.id} lang={lang} />
          </section>
        )}

        <section className="space-y-3 py-6">
          <p className="label">{t(lang, "edit.deleteLabel")}</p>
          <DeleteButton medicineId={med.id} name={med.name} lang={lang} />
        </section>
      </div>
    </div>
  );
}
