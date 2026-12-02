"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { t, type Lang } from "@/lib/i18n";

export function TimezoneForm({ current, lang }: { current: string; lang: Lang }) {
  const router = useRouter();
  const [device, setDevice] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDevice(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);
  async function use(tz: string) {
    await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ timezone: tz }),
    });
    setSaved(true);
    router.refresh();
  }
  return (
    <div className="space-y-3">
      <p className="text-lg font-semibold">{current.replace(/_/g, " ")}</p>
      {device && device !== current && (
        <button className="pill pill-soft" onClick={() => use(device)}>
          {t(lang, "settings.useDevice", { tz: device.replace(/_/g, " ") })}
        </button>
      )}
      {saved && <p className="text-sm text-ink/60">{t(lang, "settings.saved")}</p>}
    </div>
  );
}
