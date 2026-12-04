import Link from "next/link";
import { getUser, guestLang } from "@/lib/session";
import type { Lang } from "@/lib/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy · Meds" };

const TEXT: Record<Lang, { back: string; title: string; updated: string; sections: [string, string][] }> = {
  en: {
    back: "‹ Back",
    title: "Privacy",
    updated: "Last updated 3 December 2026",
    sections: [
      [
        "What Meds keeps",
        "Your name, email address and profile picture from Google sign-in; the medicines you add; when each dose was due and when you took it; your language and time zone; and, if you turn on reminders, the address your browser gives us for sending notifications to that device.",
      ],
      [
        "What it's used for",
        "Only to show you your own medicines and doses and to send you reminders. Nobody else can see your data. Meds has no ads, no tracking and no analytics, and your data is never sold or shared.",
      ],
      [
        "Where it's kept",
        "The app runs on Vercel and the data is stored in a Neon Postgres database. Reminders go through your browser's own notification service (for example Google's on Android).",
      ],
      [
        "Deleting your data",
        "You can delete any medicine or dose in the app at any time. To delete your whole account and everything in it, write to the support email shown on Google's sign-in screen for Meds.",
      ],
    ],
  },
  es: {
    back: "‹ Volver",
    title: "Privacidad",
    updated: "Actualizado el 3 de diciembre de 2026",
    sections: [
      [
        "Qué guarda Meds",
        "Tu nombre, email y foto de perfil de Google; los remedios que agregás; cuándo tocaba cada toma y cuándo la tomaste; tu idioma y zona horaria; y, si activás los recordatorios, la dirección que da tu navegador para mandarle avisos a ese dispositivo.",
      ],
      [
        "Para qué se usa",
        "Solo para mostrarte tus remedios y tomas, y para mandarte recordatorios. Nadie más puede ver tus datos. Meds no tiene publicidad, ni rastreo, ni analíticas, y tus datos nunca se venden ni se comparten.",
      ],
      [
        "Dónde se guarda",
        "La app corre en Vercel y los datos se guardan en una base de datos Neon Postgres. Los recordatorios pasan por el servicio de avisos de tu navegador (por ejemplo, el de Google en Android).",
      ],
      [
        "Borrar tus datos",
        "Podés borrar cualquier remedio o toma desde la app cuando quieras. Para borrar tu cuenta entera con todo lo que tiene, escribí al email de soporte que aparece en la pantalla de Google al entrar a Meds.",
      ],
    ],
  },
};

export default async function PrivacyPage() {
  const user = await getUser().catch(() => null);
  const lang = user?.language ?? (await guestLang());
  const c = TEXT[lang];
  return (
    <div className="space-y-10">
      <Link href={user ? "/settings" : "/sign-in"} className="inline-block font-semibold text-ink/60">
        {c.back}
      </Link>
      <div className="space-y-2">
        <h1 className="text-5xl font-black leading-[1.05] tracking-tighter">{c.title}</h1>
        <p className="text-sm text-ink/60">{c.updated}</p>
      </div>
      <div className="space-y-8">
        {c.sections.map(([h, body]) => (
          <section key={h} className="space-y-2">
            <h2 className="label">{h}</h2>
            <p className="leading-relaxed">{body}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
