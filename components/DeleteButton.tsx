"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { t, type Lang } from "@/lib/i18n";

export function DeleteButton({ medicineId, name, lang }: { medicineId: number; name: string; lang: Lang }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!confirm(t(lang, "edit.confirmDelete", { name }))) return;
    setBusy(true);
    const res = await fetch(`/api/medicines/${medicineId}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      alert(t(lang, "result.error"));
      return;
    }
    router.push("/medicines");
    router.refresh();
  }
  return (
    <button onClick={remove} disabled={busy} className="pill pill-alert">
      {t(lang, "edit.delete")}
    </button>
  );
}
