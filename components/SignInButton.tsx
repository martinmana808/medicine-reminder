"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.65 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.57-2.47C16.68 3.7 14.55 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25c5.33 0 8.87-3.75 8.87-9.02 0-.6-.07-1.06-.15-1.13z" />
    </svg>
  );
}

/** `next`: where to go after signing in (e.g. a caregiver's code link); else the first-run screen. */
export function SignInButton({ label, errorLabel, next = null }: { label: string; errorLabel: string; next?: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <div className="space-y-3">
      <button
        className="pill pill-solid w-full !py-4 !text-base"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(false);
          const res = await authClient.signIn.social({ provider: "google", callbackURL: next ?? "/welcome" });
          if (res?.error) {
            setError(true);
            setBusy(false);
          }
        }}
      >
        <GoogleG />
        {label}
      </button>
      {error && <p className="text-center text-sm text-alert">{errorLabel}</p>}
    </div>
  );
}
