"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { MOMENT_SUGGESTIONS, momentName } from "@/lib/moments-shared";
import type { Moment } from "@/lib/types";

type Type = "interval" | "daily";

export type MedicineFormInitial = {
  id: number;
  name: string;
  type: Type;
  intervalHours: number | null;
  momentIds: number[] | null;
  startAtIso: string;
  durationDays: number | null;
};

const HOURS = [4, 6, 8, 12, 24];
const DAYS = [3, 5, 7, 10, 14];

function toDateTimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A big tap target that's either chosen (solid) or not (soft). */
function Chip({
  on,
  onClick,
  children,
  wide = false,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`pill !px-5 !py-3 !text-lg ${wide ? "flex-1" : ""} ${on ? "pill-solid" : "pill-soft"}`}
    >
      {children}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <p className="text-xl font-bold">{title}</p>
      {children}
    </div>
  );
}

/**
 * Add / edit a medicine by tapping, not typing: every day at chosen moments
 * (6:00, "With lunch", …) or every few hours; for some days or always.
 */
export function MedicineForm({
  initial,
  moments: initialMoments,
  lang,
}: {
  initial?: MedicineFormInitial;
  moments: Moment[];
  lang: Lang;
}) {
  const router = useRouter();
  const isEdit = !!initial;

  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<Type>(initial?.type ?? "daily");
  const [moments, setMoments] = useState<Moment[]>(initialMoments);
  const [picked, setPicked] = useState<number[]>(initial?.momentIds ?? []);
  const [adding, setAdding] = useState<null | "time" | "label">(null);
  const [newTime, setNewTime] = useState("08:00");
  const [newLabel, setNewLabel] = useState("");

  const initHours = initial?.intervalHours ?? 8;
  const [hours, setHours] = useState<number | "other">(HOURS.includes(initHours) ? initHours : "other");
  const [otherHours, setOtherHours] = useState(String(initHours));
  const [startNow, setStartNow] = useState(!isEdit);
  const [startAt, setStartAt] = useState(toDateTimeLocal(initial ? new Date(initial.startAtIso) : new Date()));

  // New medicine: every-day ones default to "Always", every-few-hours ones to 7 days.
  const initDays = initial ? initial.durationDays : null;
  const [days, setDays] = useState<number | "always" | "other">(
    initDays === null ? "always" : DAYS.includes(initDays) ? initDays : "other",
  );
  const [otherDays, setOtherDays] = useState(String(initDays ?? 7));
  const [daysTouched, setDaysTouched] = useState(isEdit);
  function chooseType(next: Type) {
    setType(next);
    if (!daysTouched) setDays(next === "daily" ? "always" : 7);
  }
  function chooseDays(d: number | "always" | "other") {
    setDays(d);
    setDaysTouched(true);
  }

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const intervalHours = hours === "other" ? Number(otherHours) : hours;
  const durationDays = days === "always" ? null : days === "other" ? Number(otherDays) : days;
  const pickedNames = moments.filter((m) => picked.includes(m.id)).map(momentName);
  const usedLabels = new Set(moments.map((m) => m.label?.toLowerCase()).filter(Boolean));

  async function addMoment(body: { time: string } | { label: string }) {
    setError(null);
    const res = await fetch("/api/moments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      setError(t(lang, res ? "form.error" : "form.offline"));
      return;
    }
    const out = (await res.json()) as { moment: Moment; moments: Moment[] };
    setMoments(out.moments);
    setPicked((p) => (p.includes(out.moment.id) ? p : [...p, out.moment.id]));
    setAdding(null);
    setNewLabel("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (type === "daily" && picked.length === 0) {
      setError(t(lang, "form.needMoment"));
      return;
    }
    if (!navigator.onLine) {
      setError(t(lang, "form.offline"));
      return;
    }
    setSaving(true);
    const start =
      type === "daily"
        ? initial
          ? new Date(initial.startAtIso)
          : new Date()
        : startNow
          ? new Date()
          : new Date(startAt);
    const body = {
      name,
      type,
      intervalHours: type === "interval" ? intervalHours : null,
      momentIds: type === "daily" ? picked : null,
      dailyTimes: null,
      startAt: start.toISOString(),
      durationDays,
    };
    const res = await fetch(isEdit ? `/api/medicines/${initial!.id}` : "/api/medicines", {
      method: isEdit ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setSaving(false);
    if (!res) return setError(t(lang, "form.offline"));
    if (!res.ok) return setError(t(lang, "form.error"));
    router.push("/");
    router.refresh();
  }

  const howLong =
    durationDays === null ? t(lang, "form.summaryAlways") : t(lang, "form.summaryForDays", { n: durationDays });
  const summary =
    type === "daily"
      ? pickedNames.length
        ? t(lang, "form.summaryDaily", { moments: pickedNames.join(" · "), howLong })
        : null
      : t(lang, "form.summaryInterval", {
          h: intervalHours || "?",
          start: startNow
            ? t(lang, "form.summaryStartNow")
            : new Date(startAt).toLocaleString(lang === "es" ? "es-AR" : "en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              }),
          howLong,
        });

  return (
    <form onSubmit={submit} className="space-y-10">
      <div className="space-y-3">
        <label className="block text-xl font-bold" htmlFor="name">
          {t(lang, "form.name")}
        </label>
        <input
          id="name"
          className="field !py-4 !text-xl"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t(lang, "form.namePlaceholder")}
          autoComplete="off"
          required
        />
      </div>

      <Section title={t(lang, "form.how")}>
        <div className="flex gap-2">
          <Chip wide on={type === "daily"} onClick={() => chooseType("daily")}>
            {t(lang, "form.fixed")}
          </Chip>
          <Chip wide on={type === "interval"} onClick={() => chooseType("interval")}>
            {t(lang, "form.every")}
          </Chip>
        </div>
      </Section>

      {type === "daily" ? (
        <Section title={t(lang, "form.times")}>
          <p className="text-ink/60">{t(lang, "form.pickMoments")}</p>
          <div className="flex flex-wrap gap-2">
            {moments.map((m) => {
              const on = picked.includes(m.id);
              return (
                <Chip
                  key={m.id}
                  on={on}
                  onClick={() => setPicked(on ? picked.filter((x) => x !== m.id) : [...picked, m.id])}
                >
                  <span className="tabular">
                    {on ? "✓ " : ""}
                    {momentName(m)}
                  </span>
                </Chip>
              );
            })}
          </div>

          {adding === null && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1">
              <button type="button" className="py-2 text-lg font-semibold underline underline-offset-4" onClick={() => setAdding("time")}>
                {t(lang, "form.addTime")}
              </button>
              <button type="button" className="py-2 text-lg font-semibold underline underline-offset-4" onClick={() => setAdding("label")}>
                {t(lang, "form.addMoment")}
              </button>
            </div>
          )}

          {adding === "time" && (
            <div className="space-y-3 rounded-3xl bg-ink/6 p-5">
              <input
                type="time"
                className="field tabular !bg-bg text-center !text-3xl font-bold !py-4"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                aria-label={t(lang, "form.addTime")}
              />
              <div className="flex gap-2">
                <button type="button" className="pill pill-solid flex-1 !py-4 !text-lg" disabled={!newTime} onClick={() => addMoment({ time: newTime })}>
                  {t(lang, "form.addIt")}
                </button>
                <button type="button" className="pill flex-1 !py-4 !text-lg text-ink/60" onClick={() => setAdding(null)}>
                  {t(lang, "common.cancel")}
                </button>
              </div>
            </div>
          )}

          {adding === "label" && (
            <div className="space-y-3 rounded-3xl bg-ink/6 p-5">
              <div className="flex flex-wrap gap-2">
                {MOMENT_SUGGESTIONS[lang]
                  .filter((s) => !usedLabels.has(s.toLowerCase()))
                  .map((s) => (
                    <button key={s} type="button" className="pill pill-soft !bg-bg !px-5 !py-3 !text-lg" onClick={() => addMoment({ label: s })}>
                      {s}
                    </button>
                  ))}
              </div>
              <input
                className="field !bg-bg !py-4 !text-lg"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder={t(lang, "form.momentPlaceholder")}
                aria-label={t(lang, "form.addMoment")}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="pill pill-solid flex-1 !py-4 !text-lg"
                  disabled={!newLabel.trim()}
                  onClick={() => addMoment({ label: newLabel.trim() })}
                >
                  {t(lang, "form.addIt")}
                </button>
                <button type="button" className="pill flex-1 !py-4 !text-lg text-ink/60" onClick={() => setAdding(null)}>
                  {t(lang, "common.cancel")}
                </button>
              </div>
            </div>
          )}
        </Section>
      ) : (
        <>
          <Section title={t(lang, "form.hours")}>
            <div className="flex flex-wrap gap-2">
              {HOURS.map((h) => (
                <Chip key={h} on={hours === h} onClick={() => setHours(h)}>
                  <span className="tabular">{t(lang, "form.hoursChip", { h })}</span>
                </Chip>
              ))}
              <Chip on={hours === "other"} onClick={() => setHours("other")}>
                {t(lang, "form.other")}
              </Chip>
            </div>
            {hours === "other" && (
              <input
                className="field tabular !w-40 !py-4 !text-xl"
                type="number"
                inputMode="decimal"
                min="0.5"
                max="168"
                step="0.5"
                value={otherHours}
                onChange={(e) => setOtherHours(e.target.value)}
                aria-label={t(lang, "form.hours")}
                required
              />
            )}
          </Section>

          <Section title={t(lang, "form.firstDose")}>
            <div className="flex gap-2">
              <Chip wide on={startNow} onClick={() => setStartNow(true)}>
                {t(lang, "form.now")}
              </Chip>
              <Chip wide on={!startNow} onClick={() => setStartNow(false)}>
                {t(lang, "form.pickTime")}
              </Chip>
            </div>
            {!startNow && (
              <input
                id="start"
                className="field tabular !py-4 !text-lg"
                type="datetime-local"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                aria-label={t(lang, "form.firstDose")}
                required
              />
            )}
          </Section>
        </>
      )}

      <Section title={t(lang, "form.howLong")}>
        <div className="flex flex-wrap gap-2">
          <Chip on={days === "always"} onClick={() => chooseDays("always")}>
            {t(lang, "form.always")}
          </Chip>
          {DAYS.map((d) => (
            <Chip key={d} on={days === d} onClick={() => chooseDays(d)}>
              <span className="tabular">{t(lang, "form.daysChip", { n: d })}</span>
            </Chip>
          ))}
          <Chip on={days === "other"} onClick={() => chooseDays("other")}>
            {t(lang, "form.other")}
          </Chip>
        </div>
        {days === "other" && (
          <div className="flex items-center gap-3">
            <input
              className="field tabular !w-32 !py-4 !text-xl"
              type="number"
              inputMode="numeric"
              min="1"
              max="3650"
              value={otherDays}
              onChange={(e) => setOtherDays(e.target.value)}
              aria-label={t(lang, "form.days")}
              required
            />
            <span className="text-lg text-ink/60">{t(lang, "form.days").toLowerCase()}</span>
          </div>
        )}
      </Section>

      {summary && (
        <p className="rounded-3xl bg-ink/6 p-5 text-lg font-semibold leading-snug">
          {name.trim() ? `${name.trim()}: ` : ""}
          {summary}
        </p>
      )}

      {error && <p className="text-lg font-semibold text-alert">{error}</p>}

      <button type="submit" disabled={saving} className="pill pill-solid w-full !py-5 !text-xl">
        {saving ? t(lang, "common.saving") : isEdit ? t(lang, "form.save") : t(lang, "form.add")}
      </button>
    </form>
  );
}
