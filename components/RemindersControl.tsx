"use client";

import { useEffect, useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { Reveal, useLast } from "@/components/Reveal";

type State = "checking" | "install" | "unsupported" | "denied" | "off" | "on";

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

/** iPhone/iPad Safari only allows reminders once Meds is on the home screen. */
function iosNeedsInstall() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;
  return ios && !standalone;
}

async function currentState(): Promise<{ state: State; sub: PushSubscription | null }> {
  if (iosNeedsInstall()) return { state: "install", sub: null };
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

function ShareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="mx-1 inline-block h-5 w-5 align-[-3px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}

/** Step-by-step: put Meds on the iPhone home screen so reminders can work. */
function IosInstallSteps({ lang }: { lang: Lang }) {
  return (
    <div className="space-y-4 rounded-3xl bg-surface p-5">
      <p className="font-bold leading-snug">
        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-alert align-middle" aria-hidden />
        {t(lang, "reminders.iosTitle")}
      </p>
      <ol className="space-y-3 leading-snug">
        {(["reminders.iosStep1", "reminders.iosStep2", "reminders.iosStep3"] as const).map((k, i) => (
          <li key={k} className="flex gap-3">
            <span className="tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-bg">
              {i + 1}
            </span>
            <span className="pt-0.5">
              {t(lang, k)}
              {i === 0 && <ShareIcon />}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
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
  const [showSteps, setShowSteps] = useState(false);
  // What the Today banner shows; kept while it closes so it can fade out.
  const bannerKind = useLast(
    variant === "banner" && (state === "install" || state === "off" || state === "denied") ? state : null,
  );
  const shownMsg = useLast(msg);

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
    return (
      <Reveal show={state === "install" || state === "off" || state === "denied"}>
        {bannerKind === "install" ? (
          <div>
            {/* The steps fold into one line, so they don't push the day down. */}
            <Reveal show={!showSteps}>
              <button
                className="flex w-full flex-col items-start gap-1 rounded-3xl bg-surface px-5 py-4 text-left"
                onClick={() => setShowSteps(true)}
              >
                <span className="font-semibold">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-alert align-middle" aria-hidden />
                  {t(lang, "reminders.iosOff")}
                </span>
                <span className="font-semibold underline underline-offset-4">{t(lang, "reminders.iosHow")}</span>
              </button>
            </Reveal>
            <Reveal show={showSteps}>
              <IosInstallSteps lang={lang} />
            </Reveal>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-3xl bg-surface px-5 py-4">
            <p className="text-sm">
              <span className="mr-2 inline-block h-2 w-2 rounded-full bg-alert align-middle" aria-hidden />
              {bannerKind === "denied" ? t(lang, "reminders.denied") : t(lang, "reminders.offBanner")}
            </p>
            {bannerKind === "off" && (
              <button className="pill pill-solid shrink-0" disabled={busy} onClick={enable}>
                {t(lang, "reminders.turnOn")}
              </button>
            )}
          </div>
        )}
      </Reveal>
    );
  }

  if (variant === "welcome") {
    return (
      <div>
        <Reveal show={state === "install"}>
          <IosInstallSteps lang={lang} />
        </Reveal>
        <Reveal show={state !== "install"} className="space-y-4">
          {state === "unsupported" ? (
            <p className="text-ink/60">{t(lang, "reminders.unsupported")}</p>
          ) : (
            <button
              className="pill pill-solid w-full !py-4 !text-lg"
              disabled={busy || state === "checking" || state === "on"}
              onClick={enable}
            >
              {state === "on" ? t(lang, "welcome.done") : t(lang, "welcome.button")}
            </button>
          )}
          <Reveal show={!!msg && state !== "on"}>
            <p className="text-sm text-ink/60">{shownMsg}</p>
          </Reveal>
        </Reveal>
      </div>
    );
  }

  // Settings: nothing until this phone's state is known (no "off" flashing to "on").
  return (
    <div>
      <Reveal show={state === "install"}>
        <IosInstallSteps lang={lang} />
      </Reveal>
      <Reveal show={state !== "install" && state !== "checking"} className="space-y-3">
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
        <Reveal show={!!msg}>
          <p className="text-sm text-ink/60">{shownMsg}</p>
        </Reveal>
      </Reveal>
    </div>
  );
}
