"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState, ViewTransition } from "react";
import QRCode from "qrcode";
import { t, type Lang } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import type { CareNotify, CarePerson } from "@/lib/types";
import { Reveal, useLast } from "@/components/Reveal";
import { NotifyChoice } from "@/components/NotifyChoice";

type Invite = { code: string; url: string; svg: string };

async function send(url: string, method: string, body?: unknown) {
  return fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
}

/**
 * Settings → Caregivers. Two sides:
 *  - Who looks after me: add one (a QR and 6 numbers to read out), remove one.
 *  - People I look after: what I'm told about each, stop; and "I'm a caregiver".
 * While my code is on screen, it watches for the caregiver to join and says so.
 */
export function CareSettings({
  lang,
  caregivers: initialCaregivers,
  patients: initialPatients,
}: {
  lang: Lang;
  caregivers: CarePerson[];
  patients: CarePerson[];
}) {
  const router = useRouter();
  const [caregivers, setCaregivers] = useState(initialCaregivers);
  const [patients, setPatients] = useState(initialPatients);
  const [invite, setInvite] = useState<Invite | null>(null);
  const shownInvite = useLast(invite);
  const [busy, setBusy] = useState(false);

  async function showCode() {
    setBusy(true);
    const res = await send("/api/care/invite", "POST");
    setBusy(false);
    if (!res?.ok) return toast(t(lang, res ? "result.error" : "form.offline"));
    const out = (await res.json()) as { code: string; url: string };
    const svg = await QRCode.toString(out.url, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#1d2623", light: "#ffffff" },
    });
    setInvite({ code: out.code, url: out.url, svg });
  }

  // While the code is showing, look for the new caregiver every few seconds.
  useEffect(() => {
    if (!invite) return;
    const known = new Set(caregivers.map((c) => c.id));
    const id = window.setInterval(async () => {
      const res = await fetch("/api/care").catch(() => null);
      if (!res?.ok) return;
      const out = (await res.json()) as { caregivers: CarePerson[] };
      const added = out.caregivers.find((c) => !known.has(c.id));
      if (added) {
        startTransition(() => {
          setCaregivers(out.caregivers);
          setInvite(null);
        });
        toast(t(lang, "care.nowCares", { name: added.name }));
        router.refresh();
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [invite, caregivers, lang, router]);

  async function removeCaregiver(id: string) {
    const res = await send("/api/care/link", "DELETE", { caregiverId: id });
    if (!res?.ok) return toast(t(lang, res ? "result.error" : "form.offline"));
    startTransition(() => setCaregivers((list) => list.filter((c) => c.id !== id)));
    router.refresh();
  }

  async function stopCaring(id: string) {
    const res = await send("/api/care/link", "DELETE", { patientId: id });
    if (!res?.ok) return toast(t(lang, res ? "result.error" : "form.offline"));
    startTransition(() => setPatients((list) => list.filter((p) => p.id !== id)));
    router.refresh();
  }

  async function chooseNotify(id: string, notify: CareNotify) {
    const prev = patients;
    setPatients((list) => list.map((p) => (p.id === id ? { ...p, notify } : p)));
    const res = await send("/api/care/link", "PATCH", { patientId: id, notify });
    if (!res?.ok) {
      setPatients(prev);
      toast(t(lang, res ? "result.error" : "form.offline"));
    }
  }

  const code = shownInvite?.code ?? "";
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <p className="text-lg font-bold">{t(lang, "care.yourCaregivers")}</p>
        <p className="text-sm text-ink/60">{t(lang, "care.caregiversHint")}</p>
        <Reveal show={caregivers.length > 0}>
          <ul className="overflow-hidden rounded-3xl bg-surface">
            {caregivers.map((c) => (
              <ViewTransition key={c.id} enter="item-in" exit="item-out">
                <li className="flex items-center justify-between gap-3 border-b border-ink/12 px-4 py-3 last:border-b-0">
                  <span className="text-lg font-bold">{c.name}</span>
                  <button className="pill pill-quiet !text-alert" onClick={() => removeCaregiver(c.id)}>
                    {t(lang, "care.remove")}
                  </button>
                </li>
              </ViewTransition>
            ))}
          </ul>
        </Reveal>
        <Reveal show={!invite}>
          <button className="py-2 font-semibold underline underline-offset-4" disabled={busy} onClick={showCode}>
            {t(lang, "care.add")}
          </button>
        </Reveal>
        <Reveal show={!!invite}>
          <div className="space-y-4 rounded-3xl bg-surface p-5 text-center">
            <div
              className="mx-auto aspect-square w-full max-w-64 [&>svg]:h-full [&>svg]:w-full"
              role="img"
              aria-label="QR"
              dangerouslySetInnerHTML={{ __html: shownInvite?.svg ?? "" }}
            />
            <p className="tabular text-5xl font-black tracking-[0.15em]" aria-label={code.split("").join(" ")}>
              {code.slice(0, 3)} {code.slice(3)}
            </p>
            <p className="text-ink/60">{t(lang, "care.showHow")}</p>
            <button className="pill pill-quiet w-full" onClick={() => setInvite(null)}>
              {t(lang, "care.done")}
            </button>
          </div>
        </Reveal>
      </div>

      <div className="space-y-3 border-t border-ink/12 pt-8">
        <p className="text-lg font-bold">{t(lang, "care.youLookAfter")}</p>
        <Reveal show={patients.length > 0}>
          <ul className="overflow-hidden rounded-3xl bg-surface">
            {patients.map((p) => (
              <ViewTransition key={p.id} enter="item-in" exit="item-out">
                <li className="space-y-3 border-b border-ink/12 p-4 last:border-b-0">
                  <p className="text-lg font-bold">{p.name}</p>
                  <div className="space-y-2">
                    <p className="text-sm text-ink/60">{t(lang, "care.notifyQ", { name: p.name })}</p>
                    <NotifyChoice lang={lang} value={p.notify} onChange={(n) => chooseNotify(p.id, n)} onCard />
                  </div>
                  <button className="py-2 text-sm font-semibold text-alert underline underline-offset-4" onClick={() => stopCaring(p.id)}>
                    {t(lang, "care.stopCaring", { name: p.name })}
                  </button>
                </li>
              </ViewTransition>
            ))}
          </ul>
        </Reveal>
        <Link href="/care" className="pill pill-soft !px-6">
          {t(lang, patients.length ? "care.addAnother" : "care.iAm")}
        </Link>
      </div>
    </div>
  );
}
