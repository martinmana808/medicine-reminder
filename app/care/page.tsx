import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { t } from "@/lib/i18n";
import { CareJoin } from "@/components/CareJoin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Look after someone" };

/**
 * "I'm a caregiver": scan the code on the other person's phone (camera inside
 * Meds, so no second sign-in), or type its 6 numbers. A code opened with the
 * phone's own camera lands here too (?t=…) and joins straight away.
 */
export default async function CarePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const token = (await searchParams).t ?? null;
  const user = await getUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(token ? `/care?t=${token}` : "/care")}`);
  const lang = user.language;
  return (
    <div className="space-y-8">
      <Link href="/" className="inline-block font-semibold text-ink/60">
        {t(lang, "common.back")}
      </Link>
      <h1 className="text-4xl font-black leading-[1.05] tracking-tighter">{t(lang, "care.title")}</h1>
      <CareJoin lang={lang} token={token} />
    </div>
  );
}
