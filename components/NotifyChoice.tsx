"use client";

import { t, type Lang } from "@/lib/i18n";
import type { CareNotify } from "@/lib/types";

const LEVELS: CareNotify[] = ["all", "missed", "none"];

/** What a caregiver is told about someone: every take and miss, misses only, or nothing. */
export function NotifyChoice({
  lang,
  value,
  onChange,
  onCard = false,
}: {
  lang: Lang;
  value: CareNotify;
  onChange: (n: CareNotify) => void;
  /** On a white card the unchosen ones are a tint of the ink, not white. */
  onCard?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {LEVELS.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          className={`pill !px-4 ${value === n ? "pill-solid" : onCard ? "pill-quiet" : "pill-soft"}`}
          onClick={() => onChange(n)}
        >
          {t(lang, `care.notify.${n}`)}
        </button>
      ))}
    </div>
  );
}
