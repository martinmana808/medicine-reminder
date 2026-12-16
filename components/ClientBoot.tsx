"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { flushOutbox, pendingActions } from "@/lib/outbox";

/**
 * Turns off pinch zoom on iPhone. Registers the service worker and keeps the
 * offline queue moving: sends
 * anything queued when the app opens and whenever the phone comes back online,
 * then refreshes the screen.
 */
export function ClientBoot() {
  const router = useRouter();
  // No pinch zoom: Safari ignores user-scalable=no, but obeys these.
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    const names = ["gesturestart", "gesturechange", "gestureend"];
    for (const n of names) document.addEventListener(n, stop, { passive: false });
    return () => {
      for (const n of names) document.removeEventListener(n, stop);
    };
  }, []);
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
      const onMsg = (e: MessageEvent) => {
        if (e.data?.type === "outbox-flushed") router.refresh();
      };
      navigator.serviceWorker.addEventListener("message", onMsg);
      const flush = async () => {
        const queued = (await pendingActions().catch(() => [])).length;
        if (!queued) return;
        const left = await flushOutbox().catch(() => queued);
        if (left < queued) router.refresh();
      };
      flush();
      window.addEventListener("online", flush);
      return () => {
        navigator.serviceWorker.removeEventListener("message", onMsg);
        window.removeEventListener("online", flush);
      };
    }
  }, [router]);
  return null;
}
