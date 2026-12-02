"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitAction } from "@/lib/outbox";
import { toast } from "@/lib/toast";
import { t, type Lang } from "@/lib/i18n";

export function UndoLastTakeButton({ medicineId, lang }: { medicineId: number; lang: Lang }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function undo() {
    setBusy(true);
    const r = await submitAction({ kind: "undoLast", medicineId });
    toast(r.sent ? (r.message ?? t(lang, "edit.undone")) : t(lang, "result.queued"));
    if (r.sent) router.refresh();
    setBusy(false);
  }
  return (
    <button onClick={undo} disabled={busy} className="pill pill-soft">
      {t(lang, "edit.undo")}
    </button>
  );
}
