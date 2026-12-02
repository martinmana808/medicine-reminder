"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { t, type Lang } from "@/lib/i18n";

type Type = "interval" | "daily";

export type MedicineFormInitial = {
  id: number;
  name: string;
  type: Type;
  intervalHours: number | null;
  dailyTimes: string[] | null;
  startAtIso: string;
  durationDays: number | null;
};

function toDateTimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`;
}

function nowLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  return toDateTimeLocal(d);
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-2" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`pill flex-1 ${value === o.value ? "pill-solid" : "pill-soft"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function MedicineForm({ initial, lang }: { initial?: MedicineFormInitial; lang: Lang }) {
  const router = useRouter();
  const isEdit = !!initial;

  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<Type>(initial?.type ?? "interval");
  const [intervalHours, setIntervalHours] = useState(
    initial?.intervalHours != null ? String(initial.intervalHours) : "8",
  );
  const [times, setTimes] = useState<string[]>(initial?.dailyTimes ?? ["08:00"]);
  const [startAt, setStartAt] = useState(
    initial ? toDateTimeLocal(new Date(initial.startAtIso)) : nowLocal(),
  );
  const [ongoing, setOngoing] = useState(initial ? initial.durationDays == null : false);
  const [durationDays, setDurationDays] = useState(
    initial?.durationDays != null ? String(initial.durationDays) : "7",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!navigator.onLine) {
      setError(t(lang, "form.offline"));
      return;
    }
    setSaving(true);
    const body = {
      name,
      type,
      intervalHours: type === "interval" ? Number(intervalHours) : null,
      dailyTimes: type === "daily" ? times.filter(Boolean) : null,
      startAt: new Date(startAt).toISOString(),
      durationDays: ongoing ? null : Number(durationDays),
    };
    const res = await fetch(isEdit ? `/api/medicines/${initial!.id}` : "/api/medicines", {
      method: isEdit ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setSaving(false);
    if (!res) {
      setError(t(lang, "form.offline"));
      return;
    }
    if (!res.ok) {
      setError(t(lang, "form.error"));
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <div className="space-y-2">
        <label className="label block" htmlFor="name">
          {t(lang, "form.name")}
        </label>
        <input
          id="name"
          className="field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t(lang, "form.namePlaceholder")}
          autoComplete="off"
          required
        />
      </div>

      <div className="space-y-2">
        <p className="label">{t(lang, "form.how")}</p>
        <Segmented
          value={type}
          onChange={setType}
          options={[
            { value: "interval", label: t(lang, "form.every") },
            { value: "daily", label: t(lang, "form.fixed") },
          ]}
        />
      </div>

      {type === "interval" ? (
        <div className="space-y-2">
          <label className="label block" htmlFor="hours">
            {t(lang, "form.hours")}
          </label>
          <input
            id="hours"
            className="field tabular"
            type="number"
            inputMode="decimal"
            min="0.5"
            max="168"
            step="0.5"
            value={intervalHours}
            onChange={(e) => setIntervalHours(e.target.value)}
            required
          />
        </div>
      ) : (
        <div className="space-y-2">
          <p className="label">{t(lang, "form.times")}</p>
          <div className="space-y-2">
            {times.map((tm, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="time"
                  className="field tabular"
                  value={tm}
                  onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))}
                  required
                />
                {times.length > 1 && (
                  <button
                    type="button"
                    aria-label="Remove"
                    className="pill pill-soft !px-4"
                    onClick={() => setTimes(times.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="pill text-ink/60 !px-0"
            onClick={() => setTimes([...times, ""])}
          >
            {t(lang, "form.addTime")}
          </button>
        </div>
      )}

      <div className="space-y-2">
        <label className="label block" htmlFor="start">
          {type === "interval" ? t(lang, "form.firstDose") : t(lang, "form.start")}
        </label>
        <input
          id="start"
          className="field tabular"
          type="datetime-local"
          value={startAt}
          onChange={(e) => setStartAt(e.target.value)}
          required
        />
      </div>

      <div className="space-y-2">
        <p className="label">{t(lang, "form.howLong")}</p>
        <Segmented
          value={ongoing ? "ongoing" : "days"}
          onChange={(v) => setOngoing(v === "ongoing")}
          options={[
            { value: "days", label: t(lang, "form.forDays") },
            { value: "ongoing", label: t(lang, "form.ongoing") },
          ]}
        />
        {!ongoing && (
          <div className="flex items-center gap-3 pt-2">
            <input
              className="field tabular !w-28"
              type="number"
              inputMode="numeric"
              min="1"
              max="3650"
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              aria-label={t(lang, "form.days")}
              required
            />
            <span className="text-ink/60">{t(lang, "form.days").toLowerCase()}</span>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-alert">{error}</p>}

      <button type="submit" disabled={saving} className="pill pill-solid w-full !py-4">
        {saving ? t(lang, "common.saving") : isEdit ? t(lang, "form.save") : t(lang, "form.add")}
      </button>
    </form>
  );
}
