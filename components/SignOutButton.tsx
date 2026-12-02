"use client";

import { authClient } from "@/lib/auth-client";

/**
 * Sign out. Also stops this phone's reminders for this account (so the next
 * person to sign in here doesn't get them) and clears the offline page copies.
 */
export function SignOutButton({ label }: { label: string }) {
  return (
    <button
      className="pill pill-soft"
      onClick={async () => {
        try {
          const reg = await navigator.serviceWorker?.getRegistration();
          const sub = await reg?.pushManager.getSubscription();
          if (sub) {
            await fetch("/api/subscribe", {
              method: "DELETE",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ endpoint: sub.endpoint }),
            });
            await sub.unsubscribe();
          }
          reg?.active?.postMessage({ type: "clear-cache" });
        } catch {}
        await authClient.signOut();
        window.location.href = "/sign-in";
      }}
    >
      {label}
    </button>
  );
}
