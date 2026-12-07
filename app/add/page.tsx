import Link from "next/link";
import { requireUser } from "@/lib/session";
import { listMoments } from "@/lib/repo";
import { t } from "@/lib/i18n";
import { MedicineForm } from "@/components/MedicineForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add medicine" };

export default async function AddPage() {
  const user = await requireUser();
  const lang = user.language;
  const moments = await listMoments(user.id);
  return (
    <div className="space-y-8">
      <Link href="/" className="inline-block font-semibold text-ink/60">
        {t(lang, "common.back")}
      </Link>
      <h1 className="text-5xl font-black leading-[1.05] tracking-tighter">{t(lang, "add.title")}</h1>
      <MedicineForm lang={lang} moments={moments} />
    </div>
  );
}
