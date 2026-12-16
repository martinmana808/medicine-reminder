"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import type { CareNotify } from "@/lib/types";
import { Reveal, useLast } from "@/components/Reveal";
import { NotifyChoice } from "@/components/NotifyChoice";

type Joined = { id: string; name: string; already: boolean };
type ErrorKey = "care.invalid" | "care.self" | "care.limited" | "care.camera" | "form.offline";

/** What a scanned QR says: our join link (?t=token) or just the 6 numbers. */
function readScan(text: string): { token: string } | { code: string } | null {
  const digits = text.replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) return { code: digits };
  try {
    const token = new URL(text).searchParams.get("t");
    return token ? { token } : null;
  } catch {
    return null;
  }
}

/** The caregiver's side of linking: camera scanner and 6-digit code, then what to be told. */
export function CareJoin({ lang, token }: { lang: Lang; token: string | null }) {
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const shownError = useLast(error);
  const [joined, setJoined] = useState<Joined | null>(null);
  const shownJoined = useLast(joined);
  const [notify, setNotify] = useState<CareNotify>("all");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);

  function stopCamera() {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
    setScanning(false);
  }

  async function join(by: { token: string } | { code: string }) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/care/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(by),
    }).catch(() => null);
    setBusy(false);
    if (!res) return setError("form.offline");
    if (res.status === 429) return setError("care.limited");
    if (res.status === 409) return setError("care.self");
    if (!res.ok) return setError("care.invalid");
    const out = (await res.json()) as { patient: { id: string; name: string }; already: boolean };
    startTransition(() => setJoined({ ...out.patient, already: out.already }));
    router.refresh();
  }

  async function startCamera() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      stream.current = s;
      setScanning(true);
      const v = video.current!;
      v.srcObject = s;
      await v.play();
      const { default: jsQR } = await import("jsqr");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      timer.current = window.setInterval(() => {
        if (!v.videoWidth) return;
        const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        const by = found ? readScan(found.data) : null;
        if (by) {
          stopCamera();
          join(by);
        }
      }, 200);
    } catch {
      stopCamera();
      setError("care.camera");
    }
  }

  // Opened from a QR with the phone's own camera: join straight away.
  const started = useRef(false);
  useEffect(() => {
    if (token && !started.current) {
      started.current = true;
      join({ token });
    }
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function chooseNotify(next: CareNotify) {
    if (!joined) return;
    const prev = notify;
    setNotify(next);
    const res = await fetch("/api/care/link", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ patientId: joined.id, notify: next }),
    }).catch(() => null);
    if (!res?.ok) setNotify(prev);
  }

  async function seeDay() {
    if (!joined) return;
    await fetch("/api/care/viewing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: joined.id }),
    }).catch(() => null);
    router.push("/");
  }

  const digits = code.replace(/\D/g, "");
  return (
    <div className="space-y-6">
      <Reveal show={!joined} className="space-y-6">
        <p className="text-lg">{t(lang, "care.howTo")}</p>

        <Reveal show={!scanning}>
          <button className="pill pill-solid w-full !py-4 !text-lg" disabled={busy} onClick={startCamera}>
            {t(lang, "care.scan")}
          </button>
        </Reveal>
        <Reveal show={scanning} className="space-y-3">
          <div className="overflow-hidden rounded-3xl bg-ink">
            <video ref={video} className="aspect-square w-full object-cover" playsInline muted />
          </div>
          <p className="text-center text-ink/60">{t(lang, "care.pointAt")}</p>
          <button className="pill w-full text-ink/60" onClick={stopCamera}>
            {t(lang, "common.cancel")}
          </button>
        </Reveal>

        <form
          className="space-y-3 rounded-3xl bg-surface p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (digits.length === 6) join({ code: digits });
          }}
        >
          <label className="block space-y-2">
            <span className="block font-semibold">{t(lang, "care.typeCode")}</span>
            <input
              className="field tabular !bg-ink/6 text-center !text-3xl font-black tracking-[0.3em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
            />
          </label>
          <button className="pill pill-solid w-full" disabled={busy || digits.length !== 6}>
            {t(lang, "care.connect")}
          </button>
        </form>

        <Reveal show={!!error}>
          <p className="font-semibold text-alert">{shownError && t(lang, shownError)}</p>
        </Reveal>
      </Reveal>

      <Reveal show={!!joined} className="space-y-6">
        {shownJoined && (
          <>
            <p className="text-2xl font-black tracking-tight">
              {t(lang, shownJoined.already ? "care.already" : "care.joined", { name: shownJoined.name })}
            </p>
            <div className="space-y-3">
              <p className="font-semibold">{t(lang, "care.notifyQ", { name: shownJoined.name })}</p>
              <NotifyChoice lang={lang} value={notify} onChange={chooseNotify} />
            </div>
            <button className="pill pill-solid w-full !py-4 !text-lg" onClick={seeDay}>
              {t(lang, "care.seeDay", { name: shownJoined.name })}
            </button>
          </>
        )}
      </Reveal>
    </div>
  );
}
