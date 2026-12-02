"use client";

import { useEffect, useState } from "react";
import { t, type Lang } from "@/lib/i18n";

type State = "checking" | "unsupported" | "denied" | "off" | "on";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function supported() {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

async function currentState(): Promise<{ state: State; sub: PushSubscription | null }> {
  if (!supported()) return { state: "unsupported", sub: null };
  if (Notification.permission === "denied") return { state: "denied", sub: null };
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return { state: Notification.permission === "granted" && sub ? "on" : "off", sub };
}

async function saveSub(sub: PushSubscription) {
  const res = await fetch("/api/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(sub),
  });
  if (!res.ok) throw new Error(`save ${res.status}`);
}

/**
 * Turning on reminders for this phone.
 *  - "welcome":  big button for the first run (sends a test right away)
 *  - "banner":   only renders when reminders are off on this phone
 *  - "settings": status, turn on, send a test
 */
export function RemindersControl({
  lang,
  variant,
  onEnabled,
}: {
  lang: Lang;
  variant: "welcome" | "banner" | "settings";
  onEnabled?: () => void;
}) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    currentState().then(({ state, sub }) => {
      if (!alive) return;
      setState(state);
      // Keep the server in step (e.g. same phone, different account).
      if (sub) saveSub(sub).catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, []);

  async function sendTest(): Promise<number> {
    const res = await fetch("/api/test-notification", { method: "POST" });
    const body = await res.json().catch(() => ({}));
    return Number(body.sent ?? 0);
  }

  async function enable() {
    setBusy(true);
    setMsg(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        setMsg(t(lang, "reminders.denied"));
        return;
      }
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) throw new Error("missing key");
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
        }));
      await saveSub(sub);
      setState("on");
      await sendTest();
      if (variant !== "banner") setMsg(t(lang, "welcome.done"));
      onEnabled?.();
    } catch (err) {
      setMsg(t(lang, "reminders.failed", { err: (err as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    const n = await sendTest().catch(() => 0);
    setMsg(t(lang, n > 0 ? "reminders.testSent" : "reminders.testNone"));
    setBusy(false);
  }

  if (variant === "banner") {
    if (state !== "off" && state !== "denied") return null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-3xl bg-ink/6 px-5 py-4">
        <p className="text-sm">
          <span className="mr-2 inline-block h-2 w-2 rounded-full bg-alert align-middle" aria-hidden />
          {state === "denied" ? t(lang, "reminders.denied") : t(lang, "reminders.offBanner")}
        </p>
        {state === "off" && (
          <button className="pill pill-solid shrink-0" disabled={busy} onClick={enable}>
            {t(lang, "reminders.turnOn")}
          </button>
        )}
      </div>
    );
  }

  if (variant === "welcome") {
    return (
      <div className="space-y-4">
        {state === "unsupported" ? (
          <p className="text-ink/60">{t(lang, "reminders.unsupported")}</p>
        ) : (
          <button
            className="pill pill-solid w-full !py-5 !text-lg"
            disabled={busy || state === "checking" || state === "on"}
            onClick={enable}
          >
            {state === "on" ? t(lang, "welcome.done") : t(lang, "welcome.button")}
          </button>
        )}
        {msg && state !== "on" && <p className="text-sm text-ink/60">{msg}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-lg font-semibold">
        {state === "on" ? (
          t(lang, "reminders.on")
        ) : (
          <span>
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-alert align-middle" aria-hidden />
            {state === "unsupported"
              ? t(lang, "reminders.unsupported")
              : state === "denied"
                ? t(lang, "reminders.denied")
                : t(lang, "reminders.off")}
          </span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {state === "off" && (
          <button className="pill pill-solid" disabled={busy} onClick={enable}>
            {t(lang, "reminders.turnOn")}
          </button>
        )}
        {state === "on" && (
          <button className="pill pill-soft" disabled={busy} onClick={test}>
            {t(lang, "reminders.test")}
          </button>
        )}
      </div>
      {msg && <p className="text-sm text-ink/60">{msg}</p>}
    </div>
  );
}
