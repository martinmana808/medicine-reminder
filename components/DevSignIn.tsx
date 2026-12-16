"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/**
 * Local development only: one tap signs in as a test user (made on first use).
 * Tuti takes her medicines; Cuidadora looks after someone. Never rendered in production.
 */
export const DEV_USERS = [
  { email: "tuti@test.local", password: "tuti-local-test-1", name: "Tuti" },
  { email: "cuidadora@test.local", password: "cuidadora-local-test-1", name: "Cuidadora" },
];

export function DevSignIn({ next = null }: { next?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enter(u: (typeof DEV_USERS)[number]) {
    setBusy(true);
    setError(null);
    const signIn = await authClient.signIn.email({ email: u.email, password: u.password });
    const res = signIn?.error ? await authClient.signUp.email({ email: u.email, password: u.password, name: u.name }) : signIn;
    if (res?.error) {
      setError(res.error.message ?? "Sign-in failed");
      setBusy(false);
      return;
    }
    router.push(next ?? "/");
    router.refresh();
  }

  return (
    <div className="space-y-2 rounded-3xl border-2 border-dashed border-ink/35 p-4">
      <p className="label">Local · test</p>
      {DEV_USERS.map((u) => (
        <button key={u.email} className="pill pill-soft w-full !py-3.5" disabled={busy} onClick={() => enter(u)}>
          Entrar como {u.name}
        </button>
      ))}
      {error && <p className="text-center text-sm text-alert">{error}</p>}
    </div>
  );
}
