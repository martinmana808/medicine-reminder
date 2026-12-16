"use client";

import { Reveal, useLast } from "@/components/Reveal";
import { PauseButton } from "@/components/PauseButton";
import { t, type Lang } from "@/lib/i18n";

/**
 * Top of a paused medicine's page: since when, and "Turn back on". It folds
 * away when turned back on (the words stay while it closes).
 */
export function PausedNotice({
  medicineId,
  name,
  title,
  lang,
}: {
  medicineId: number;
  name: string;
  /** "Paused since 14 December", or null when it's running. */
  title: string | null;
  lang: Lang;
}) {
  const shown = useLast(title);
  return (
    <Reveal show={!!title}>
      <div className="space-y-3 rounded-3xl bg-surface p-5">
        <p className="text-lg font-bold">{shown}</p>
        <p className="text-ink/60">{t(lang, "edit.pausedHint")}</p>
        <PauseButton medicineId={medicineId} name={name} paused lang={lang} />
      </div>
    </Reveal>
  );
}
