"use client";

import { useRouter } from "next/navigation";
import { LANGUAGES, type Lang } from "@/lib/i18n";

function rememberLang(lang: Lang) {
  document.cookie = `lang=${lang}; path=/; max-age=31536000; samesite=lax`;
}

/** EN / ES pills. Signed in → saved to the account; signed out → a cookie. */
export function LanguageSwitch({ current, signedIn }: { current: Lang; signedIn: boolean }) {
  const router = useRouter();
  async function pick(lang: Lang) {
    if (lang === current) return;
    rememberLang(lang);
    if (signedIn) {
      await fetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: lang }),
      });
    }
    router.refresh();
  }
  return (
    <div className="flex gap-2" role="radiogroup">
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          role="radio"
          aria-checked={l.code === current}
          onClick={() => pick(l.code)}
          className={`pill ${l.code === current ? "pill-solid" : "pill-soft"}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
