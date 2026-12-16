import Link from "next/link";
import { requireUser } from "@/lib/session";
import { listMoments } from "@/lib/repo";
import { t } from "@/lib/i18n";
import { resolveView } from "@/lib/view";
import { MedicineForm } from "@/components/MedicineForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add medicine" };

/** Add a medicine: your own, or for the person you're looking after (the switch on Medicines). */
export default async function AddPage() {
  const user = await requireUser();
  const lang = user.language;
  const { userId: owner, other } = await resolveView(user);
  const moments = await listMoments(owner);
  return (
    <div className="space-y-8">
      <Link href="/medicines" className="inline-block font-semibold text-ink/60">
        {t(lang, "common.back")}
      </Link>
      <div className="space-y-1">
        {other && <p className="label">{t(lang, "add.for", { name: other.name })}</p>}
        <h1 className="text-4xl font-black leading-[1.05] tracking-tighter">{t(lang, "add.title")}</h1>
      </div>
      <MedicineForm lang={lang} moments={moments} owner={other?.id} />
    </div>
  );
}
