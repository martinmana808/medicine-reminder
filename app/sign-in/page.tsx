import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, guestLang } from "@/lib/session";
import { t } from "@/lib/i18n";
import { SignInButton } from "@/components/SignInButton";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { DevSignIn } from "@/components/DevSignIn";

const DEV_LOGIN = process.env.NODE_ENV !== "production" && process.env.DEV_PASSWORD_LOGIN === "1";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meds" };

/** Only our own pages, never another site ("//evil.com"). */
function safeNext(next: string | undefined): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getUser()) redirect(next ?? "/");
  const lang = await guestLang();
  return (
    <div className="flex min-h-[80vh] flex-col justify-between gap-16 pt-12">
      <div className="space-y-4">
        <h1 className="text-7xl font-black tracking-tighter">{t(lang, "app.name")}</h1>
        <p className="text-lg text-ink/60">{t(lang, "signin.tagline")}</p>
      </div>
      <div className="space-y-8">
        <SignInButton label={t(lang, "signin.google")} errorLabel={t(lang, "signin.error")} next={next} />
        {DEV_LOGIN && <DevSignIn next={next} />}
        <p className="text-center text-sm text-ink/60">{t(lang, "signin.private")}</p>
        <div className="flex flex-col items-center gap-6">
          <LanguageSwitch current={lang} signedIn={false} />
          <Link href="/privacy" className="text-sm text-ink/60 underline underline-offset-4">
            {lang === "es" ? "Privacidad" : "Privacy"}
          </Link>
        </div>
      </div>
    </div>
  );
}
