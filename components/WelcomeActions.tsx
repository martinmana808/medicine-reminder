"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Reveal } from "@/components/Reveal";
import { RemindersControl } from "./RemindersControl";
import { t, type Lang } from "@/lib/i18n";

/**
 * First run after sign-in: save this phone's time zone and the chosen
 * language, then the big "Turn on reminders" button.
 */
export function WelcomeActions({ lang }: { lang: Lang }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(false);
  // The Chrome tip is for Android; iPhones get their own steps above it.
  const ios = useSyncExternalStore(
    () => () => {},
    () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1),
    () => false,
  );

  useEffect(() => {
    fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: lang,
      }),
    }).catch(() => {});
  }, [lang]);

  async function done() {
    await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ onboarded: true }),
    }).catch(() => {});
    router.push("/");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <RemindersControl lang={lang} variant="welcome" onEnabled={() => setEnabled(true)} />
      <Reveal show={!ios}>
        <p className="text-sm text-ink/60">{t(lang, "welcome.install")}</p>
      </Reveal>
      <button className={`pill w-full ${enabled ? "pill-solid" : "pill-soft"}`} onClick={done}>
        {enabled ? t(lang, "welcome.continue") : t(lang, "welcome.skip")}
      </button>
    </div>
  );
}
