import { requireUser } from "@/lib/session";
import { listMoments } from "@/lib/repo";
import { MomentsManager } from "@/components/MomentsManager";
import { t } from "@/lib/i18n";
import { RemindersControl } from "@/components/RemindersControl";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { TimezoneForm } from "@/components/TimezoneForm";
import { SignOutButton } from "@/components/SignOutButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const lang = user.language;
  const moments = await listMoments(user.id);
  return (
    <div className="space-y-10">
      <h1 className="text-5xl font-black tracking-tighter">{t(lang, "settings.title")}</h1>

      <section className="space-y-3">
        <p className="label">{t(lang, "settings.reminders")}</p>
        <RemindersControl lang={lang} variant="settings" />
      </section>

      <section className="space-y-3 border-t border-ink/12 pt-8">
        <p className="label">{t(lang, "settings.moments")}</p>
        <MomentsManager initial={moments} lang={lang} />
      </section>

      <section className="space-y-3 border-t border-ink/12 pt-8">
        <p className="label">{t(lang, "settings.language")}</p>
        <LanguageSwitch current={lang} signedIn />
      </section>

      <section className="space-y-3 border-t border-ink/12 pt-8">
        <p className="label">{t(lang, "settings.timezone")}</p>
        <TimezoneForm current={user.timezone} lang={lang} />
      </section>

      <section className="space-y-3 border-t border-ink/12 pt-8">
        <p className="label">{t(lang, "settings.account")}</p>
        <p className="font-semibold">{user.email}</p>
        <SignOutButton label={t(lang, "settings.signOut")} />
      </section>
    </div>
  );
}
