"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState, ViewTransition } from "react";
import { t, type Lang } from "@/lib/i18n";
import { clockName, momentName, roughTime } from "@/lib/moments-shared";
import { LabelMomentPanel } from "@/components/LabelMomentPanel";
import type { Moment } from "@/lib/types";
import { Reveal, useLast } from "@/components/Reveal";

/**
 * Settings → Moments of the day: the order Today shows them in, move up or
 * down, change a time or a name (and a name's rough time), delete one nothing
 * uses, add new ones. Moving one slides it into its new place (view transition).
 */
export function MomentsManager({ initial, lang }: { initial: Moment[]; lang: Lang }) {
  const router = useRouter();
  const [moments, setMoments] = useState(initial);
  const [editing, setEditing] = useState<number | null>(null);
  const [value, setValue] = useState("");
  const [usual, setUsual] = useState("");
  const [adding, setAdding] = useState<null | "time" | "label">(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const shownMsg = useLast(msg);

  async function call(url: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setMsg(null);
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    setBusy(false);
    const fail = (m: string) => {
      setMsg(m);
      return false;
    };
    if (!res) return fail(t(lang, "form.offline"));
    const out = (await res.json().catch(() => ({}))) as { moments?: Moment[]; error?: string; names?: string[] };
    if (out.error === "in_use") return fail(t(lang, "moments.inUse", { names: (out.names ?? []).join(", ") }));
    if (res.status === 409) return fail(t(lang, "moments.dupTime"));
    if (!res.ok || !out.moments) return fail(t(lang, "result.error"));
    const next = out.moments;
    startTransition(() => {
      setMoments(next);
      setEditing(null);
      setAdding(null);
      setValue("");
    });
    router.refresh();
    return true;
  }

  function startAdding(kind: "time" | "label") {
    setEditing(null);
    setValue(kind === "time" ? "08:00" : "");
    setAdding(kind);
  }

  const usedLabels = new Set(moments.flatMap((m) => (m.label ? [m.label.toLowerCase()] : [])));

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink/60">{t(lang, "moments.hint")}</p>
      <Reveal show={moments.length === 0}>
        <p className="text-ink/60">{t(lang, "moments.empty")}</p>
      </Reveal>

      <ul className="overflow-hidden rounded-3xl bg-surface">
        {moments.map((m, i) => (
          <ViewTransition key={m.id} enter="item-in" exit="item-out">
            <li className="border-b border-ink/12 px-4 last:border-b-0">
              <Reveal show={editing !== m.id}>
                <div className="flex items-center gap-2 py-3">
                  <button
                    className="min-w-0 flex-1 py-1 text-left"
                    onClick={() => {
                      setAdding(null);
                      setValue(m.time ?? m.label ?? "");
                      setUsual(roughTime(m) ?? "");
                      setMsg(null);
                      setEditing(m.id);
                    }}
                  >
                    <span className="tabular block text-lg font-bold">{momentName(m)}</span>
                    <span className="block text-sm text-ink/60">
                      {m.time
                        ? t(lang, "moments.reminder")
                        : roughTime(m)
                          ? t(lang, "moments.around", { time: clockName(roughTime(m)!) })
                          : t(lang, "moments.noReminder")}{" "}
                      · {t(lang, "moments.edit")}
                    </span>
                  </button>
                  <button
                    className="pill pill-quiet !h-11 !w-11 !p-0 !text-lg"
                    aria-label={t(lang, "moments.up")}
                    disabled={busy || i === 0}
                    onClick={() => call(`/api/moments/${m.id}`, "PATCH", { move: "up" })}
                  >
                    ↑
                  </button>
                  <button
                    className="pill pill-quiet !h-11 !w-11 !p-0 !text-lg"
                    aria-label={t(lang, "moments.down")}
                    disabled={busy || i === moments.length - 1}
                    onClick={() => call(`/api/moments/${m.id}`, "PATCH", { move: "down" })}
                  >
                    ↓
                  </button>
                </div>
              </Reveal>
              <Reveal show={editing === m.id}>
                <div className="space-y-3 py-4">
                  <input
                    className={`field !bg-ink/6 ${m.time ? "tabular text-center !text-xl font-bold" : ""}`}
                    type={m.time ? "time" : "text"}
                    value={editing === m.id ? value : (m.time ?? m.label ?? "")}
                    onChange={(e) => setValue(e.target.value)}
                    aria-label={momentName(m)}
                  />
                  {m.label && (
                    <label className="block space-y-2">
                      <span className="block font-semibold">{t(lang, "moments.roughQuestion")}</span>
                      <input
                        type="time"
                        className="field tabular !bg-ink/6 text-center !text-xl font-bold"
                        value={editing === m.id ? usual : (roughTime(m) ?? "")}
                        onChange={(e) => setUsual(e.target.value)}
                      />
                      <span className="block text-sm text-ink/60">{t(lang, "moments.roughHint")}</span>
                    </label>
                  )}
                  <div className="flex gap-2">
                    <button
                      className="pill pill-solid flex-1"
                      disabled={busy || !value.trim() || (!!m.label && !usual)}
                      onClick={() =>
                        call(`/api/moments/${m.id}`, "PATCH", m.time ? { time: value } : { label: value.trim(), usualTime: usual })
                      }
                    >
                      {t(lang, "common.save")}
                    </button>
                    <button className="pill flex-1 text-ink/60" onClick={() => setEditing(null)}>
                      {t(lang, "common.cancel")}
                    </button>
                  </div>
                  <button className="pill pill-quiet !text-alert" disabled={busy} onClick={() => call(`/api/moments/${m.id}`, "DELETE")}>
                    {t(lang, "moments.delete")}
                  </button>
                </div>
              </Reveal>
            </li>
          </ViewTransition>
        ))}
      </ul>

      <Reveal show={!!msg}>
        <p className="font-semibold text-alert">{shownMsg}</p>
      </Reveal>

      <Reveal show={adding === null}>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <button className="py-2 font-semibold underline underline-offset-4" onClick={() => startAdding("time")}>
            {t(lang, "moments.addTime")}
          </button>
          <button className="py-2 font-semibold underline underline-offset-4" onClick={() => startAdding("label")}>
            {t(lang, "moments.addLabel")}
          </button>
        </div>
      </Reveal>

      <Reveal show={adding === "time"}>
        <div className="space-y-3 rounded-3xl bg-surface p-4">
          <input
            className="field tabular !bg-ink/6 text-center !text-xl font-bold"
            type="time"
            value={adding === "time" ? value : "08:00"}
            onChange={(e) => setValue(e.target.value)}
            aria-label={t(lang, "moments.addTime")}
          />
          <div className="flex gap-2">
            <button
              className="pill pill-solid flex-1"
              disabled={busy || !value.trim()}
              onClick={() => call("/api/moments", "POST", { time: value })}
            >
              {t(lang, "form.addIt")}
            </button>
            <button className="pill flex-1 text-ink/60" onClick={() => setAdding(null)}>
              {t(lang, "common.cancel")}
            </button>
          </div>
        </div>
      </Reveal>

      <Reveal show={adding === "label"}>
        <LabelMomentPanel
          lang={lang}
          usedLabels={usedLabels}
          busy={busy}
          onAdd={(label, usualTime) => call("/api/moments", "POST", { label, usualTime })}
          onCancel={() => setAdding(null)}
        />
      </Reveal>
    </div>
  );
}
