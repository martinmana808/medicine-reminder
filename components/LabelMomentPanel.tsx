"use client";

import { useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { MOMENT_SUGGESTIONS, labelHintTime } from "@/lib/moments-shared";

/**
 * Adding a moment with no exact time ("With lunch"): its name and roughly
 * when it happens. Tapping a suggestion fills both; the time can be changed.
 * Used by the medicine form and by Settings → Moments of the day.
 */
export function LabelMomentPanel({
  lang,
  usedLabels,
  busy = false,
  onAdd,
  onCancel,
}: {
  lang: Lang;
  /** Labels the person already has (lower case): not offered again. */
  usedLabels: Set<string>;
  busy?: boolean;
  /** Resolves true once added; the panel then clears itself. */
  onAdd: (label: string, usualTime: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState("");
  const [time, setTime] = useState("");
  const [timeTouched, setTimeTouched] = useState(false);

  function pickLabel(next: string) {
    setLabel(next);
    if (!timeTouched) setTime(labelHintTime(next) ?? "");
  }

  async function add() {
    if (await onAdd(label.trim(), time)) {
      setLabel("");
      setTime("");
      setTimeTouched(false);
    }
  }

  const suggestions = MOMENT_SUGGESTIONS[lang].filter((s) => !usedLabels.has(s.toLowerCase()));
  return (
    <div className="space-y-4 rounded-3xl bg-surface p-4">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              className={`pill ${label === s ? "pill-solid" : "pill-quiet"}`}
              aria-pressed={label === s}
              onClick={() => pickLabel(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <input
        className="field !bg-ink/6"
        value={label}
        onChange={(e) => pickLabel(e.target.value)}
        placeholder={t(lang, "form.momentPlaceholder")}
        aria-label={t(lang, "moments.name")}
      />
      <label className="block space-y-2">
        <span className="block font-semibold">{t(lang, "moments.roughQuestion")}</span>
        <input
          type="time"
          className="field tabular !bg-ink/6 text-center !text-xl font-bold"
          value={time}
          onChange={(e) => {
            setTime(e.target.value);
            setTimeTouched(true);
          }}
        />
        <span className="block text-sm text-ink/60">{t(lang, "moments.roughHint")}</span>
      </label>
      <div className="flex gap-2">
        <button type="button" className="pill pill-solid flex-1" disabled={busy || !label.trim() || !time} onClick={add}>
          {t(lang, "form.addIt")}
        </button>
        <button type="button" className="pill flex-1 text-ink/60" onClick={onCancel}>
          {t(lang, "common.cancel")}
        </button>
      </div>
    </div>
  );
}
