"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { toast } from "@/lib/toast";
import { t, type Lang } from "@/lib/i18n";

/**
 * Pause a medicine for a while (no reminders, off Today, nothing deleted) or
 * turn it back on. `back`: go to the Medicines list afterwards.
 */
export function PauseButton({
  medicineId,
  name,
  paused,
  lang,
  back = false,
  className = "",
}: {
  medicineId: number;
  name: string;
  paused: boolean;
  lang: Lang;
  back?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    const res = await fetch(`/api/medicines/${medicineId}/pause`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paused: !paused }),
    }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      toast(t(lang, "result.error"));
      return;
    }
    toast(t(lang, paused ? "edit.resumedToast" : "edit.pausedToast", { name }));
    if (back) {
      router.push("/medicines");
      router.refresh();
    } else {
      startTransition(() => router.refresh());
    }
  }

  return (
    <button onClick={go} disabled={busy} className={`pill ${paused ? "pill-solid" : "pill-soft"} ${className}`}>
      {paused ? t(lang, "medicines.resume") : t(lang, "edit.pause")}
    </button>
  );
}
