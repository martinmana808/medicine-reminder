"use client";

import { useEffect, useState } from "react";
import { pendingActions } from "@/lib/outbox";
import { t, type Lang } from "@/lib/i18n";
import { Reveal, useLast } from "@/components/Reveal";

/** Small note when offline or when changes are waiting to sync. */
export function SyncStatus({ lang }: { lang: Lang }) {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      pendingActions().then((a) => setPending(a.length)).catch(() => {});
    };
    update();
    const timer = setInterval(update, 5000);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const text =
    online && pending === 0
      ? null
      : [!online && t(lang, "today.offline"), pending > 0 && t(lang, "today.pending", { n: pending })]
          .filter(Boolean)
          .join(" ");
  const shown = useLast(text);
  return (
    <Reveal show={!!text}>
      <p className="text-sm text-ink/60">{shown}</p>
    </Reveal>
  );
}
