import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { requireUser, guestLang } from "@/lib/session";
import { isLang, t } from "@/lib/i18n";
import { WelcomeActions } from "@/components/WelcomeActions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meds" };

export default async function WelcomePage() {
  const user = await requireUser();
  if (user.onboarded) redirect("/");
  // A brand-new account takes the language picked on the sign-in screen.
  const cookieLang = (await cookies()).get("lang")?.value;
  const lang = isLang(cookieLang) ? cookieLang : await guestLang();
  return (
    <div className="flex min-h-[80vh] flex-col justify-center gap-10">
      <div className="space-y-4">
        <h1 className="text-5xl font-black leading-[1.05] tracking-tighter">{t(lang, "welcome.title")}</h1>
        <p className="text-lg text-ink/60">{t(lang, "welcome.body")}</p>
      </div>
      <WelcomeActions lang={lang} />
    </div>
  );
}
