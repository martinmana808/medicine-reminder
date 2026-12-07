import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getMedicine, listMoments } from "@/lib/repo";
import { t } from "@/lib/i18n";
import { MedicineForm } from "@/components/MedicineForm";
import { DeleteButton } from "@/components/DeleteButton";
import { UndoLastTakeButton } from "@/components/UndoLastTakeButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit medicine" };

const DAY_MS = 86_400_000;

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const lang = user.language;
  const { id } = await params;
  const [med, moments] = await Promise.all([getMedicine(user.id, Number(id)), listMoments(user.id)]);
  if (!med) notFound();

  const durationDays = med.endAt
    ? Math.max(1, Math.round((med.endAt.getTime() - med.startAt.getTime()) / DAY_MS))
    : null;

  return (
    <div className="space-y-12">
      <div className="space-y-8">
        <Link href="/" className="inline-block font-semibold text-ink/60">
          {t(lang, "common.back")}
        </Link>
        <h1 className="text-5xl font-black leading-[1.05] tracking-tighter">{med.name}</h1>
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

      <section className="space-y-3 border-t-2 border-ink pt-6">
        <p className="label">{t(lang, "edit.undoLabel")}</p>
        <UndoLastTakeButton medicineId={med.id} lang={lang} />
      </section>

      <section className="space-y-3 border-t border-ink/12 pt-6">
        <p className="label">{t(lang, "edit.deleteLabel")}</p>
        <DeleteButton medicineId={med.id} name={med.name} lang={lang} />
      </section>
    </div>
  );
}
