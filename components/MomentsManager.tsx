"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { MOMENT_SUGGESTIONS, momentName } from "@/lib/moments-shared";
import type { Moment } from "@/lib/types";

/**
 * Settings → Moments of the day: the order Today shows them in, move up or
 * down, change a time or a name, delete one nothing uses, add new ones.
 */
export function MomentsManager({ initial, lang }: { initial: Moment[]; lang: Lang }) {
  const router = useRouter();
  const [moments, setMoments] = useState(initial);
  const [editing, setEditing] = useState<number | null>(null);
  const [value, setValue] = useState("");
  const [adding, setAdding] = useState<null | "time" | "label">(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setMsg(null);
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    setBusy(false);
    if (!res) return setMsg(t(lang, "form.offline"));
    const out = (await res.json().catch(() => ({}))) as { moments?: Moment[]; error?: string; names?: string[] };
    if (out.error === "in_use") return setMsg(t(lang, "moments.inUse", { names: (out.names ?? []).join(", ") }));
    if (res.status === 409) return setMsg(t(lang, "moments.dupTime"));
    if (!res.ok || !out.moments) return setMsg(t(lang, "result.error"));
    setMoments(out.moments);
    setEditing(null);
    setAdding(null);
    setValue("");
    router.refresh();
  }

  const usedLabels = new Set(moments.map((m) => m.label?.toLowerCase()).filter(Boolean));

  return (
    <div className="space-y-4">
      <p className="text-ink/60">{t(lang, "moments.hint")}</p>
      {moments.length === 0 && <p className="text-ink/60">{t(lang, "moments.empty")}</p>}

      <ul className="border-t-2 border-ink">
        {moments.map((m, i) => (
          <li key={m.id} className="border-b border-ink/12 py-3 last:border-b-0">
            {editing === m.id ? (
              <div className="space-y-3">
                <input
                  className={`field !py-4 !text-xl ${m.time ? "tabular text-center font-bold" : ""}`}
                  type={m.time ? "time" : "text"}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  aria-label={momentName(m)}
                />
                <div className="flex gap-2">
                  <button
                    className="pill pill-solid flex-1 !py-3 !text-lg"
                    disabled={busy || !value.trim()}
                    onClick={() => call(`/api/moments/${m.id}`, "PATCH", m.time ? { time: value } : { label: value.trim() })}
                  >
                    {t(lang, "common.save")}
                  </button>
                  <button className="pill flex-1 !py-3 !text-lg text-ink/60" onClick={() => setEditing(null)}>
                    {t(lang, "common.cancel")}
                  </button>
                </div>
                <button
                  className="pill pill-alert"
                  disabled={busy}
                  onClick={() => call(`/api/moments/${m.id}`, "DELETE")}
                >
                  {t(lang, "moments.delete")}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  className="min-w-0 flex-1 py-1 text-left"
                  onClick={() => {
                    setEditing(m.id);
                    setValue(m.time ?? m.label ?? "");
                    setMsg(null);
                  }}
                >
                  <span className="tabular block text-xl font-bold">{momentName(m)}</span>
                  <span className="block text-sm text-ink/60">
                    {m.time ? t(lang, "moments.reminder") : t(lang, "moments.noReminder")} · {t(lang, "moments.edit")}
                  </span>
                </button>
                <button
                  className="pill pill-soft !h-12 !w-12 !p-0 !text-xl"
                  aria-label={t(lang, "moments.up")}
                  disabled={busy || i === 0}
                  onClick={() => call(`/api/moments/${m.id}`, "PATCH", { move: "up" })}
                >
                  ↑
                </button>
                <button
                  className="pill pill-soft !h-12 !w-12 !p-0 !text-xl"
                  aria-label={t(lang, "moments.down")}
                  disabled={busy || i === moments.length - 1}
                  onClick={() => call(`/api/moments/${m.id}`, "PATCH", { move: "down" })}
                >
                  ↓
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {msg && <p className="font-semibold text-alert">{msg}</p>}

      {adding === null ? (
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <button className="py-2 text-lg font-semibold underline underline-offset-4" onClick={() => { setAdding("time"); setValue("08:00"); }}>
            {t(lang, "moments.addTime")}
          </button>
          <button className="py-2 text-lg font-semibold underline underline-offset-4" onClick={() => { setAdding("label"); setValue(""); }}>
            {t(lang, "moments.addLabel")}
          </button>
        </div>
      ) : (
        <div className="space-y-3 rounded-3xl bg-ink/6 p-5">
          {adding === "label" && (
            <div className="flex flex-wrap gap-2">
              {MOMENT_SUGGESTIONS[lang]
                .filter((s) => !usedLabels.has(s.toLowerCase()))
                .map((s) => (
                  <button key={s} className="pill pill-soft !bg-bg !px-5 !py-3 !text-lg" disabled={busy} onClick={() => call("/api/moments", "POST", { label: s })}>
                    {s}
                  </button>
                ))}
            </div>
          )}
          <input
            className={`field !bg-bg !py-4 !text-xl ${adding === "time" ? "tabular text-center font-bold" : ""}`}
            type={adding === "time" ? "time" : "text"}
            value={value}
            placeholder={adding === "label" ? t(lang, "form.momentPlaceholder") : undefined}
            onChange={(e) => setValue(e.target.value)}
            aria-label={adding === "time" ? t(lang, "moments.addTime") : t(lang, "moments.addLabel")}
          />
          <div className="flex gap-2">
            <button
              className="pill pill-solid flex-1 !py-4 !text-lg"
              disabled={busy || !value.trim()}
              onClick={() => call("/api/moments", "POST", adding === "time" ? { time: value } : { label: value.trim() })}
            >
              {t(lang, "form.addIt")}
            </button>
            <button className="pill flex-1 !py-4 !text-lg text-ink/60" onClick={() => setAdding(null)}>
              {t(lang, "common.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
