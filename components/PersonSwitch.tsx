"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";

/**
 * For caregivers, at the top of Today and History: whose day to look at,
 * "Me" or someone they look after. The choice sticks (cookie) across tabs.
 */
export function PersonSwitch({ people, current }: { people: { id: string; name: string }[]; current: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState(current);
  if (picked !== current && !people.some((p) => p.id === picked)) setPicked(current);

  async function pick(id: string) {
    if (id === picked) return;
    setPicked(id);
    const res = await fetch("/api/care/viewing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (!res?.ok) {
      setPicked(current);
      return;
    }
    startTransition(() => router.refresh());
  }

  return (
    <div className="flex flex-wrap gap-2" role="group">
      {people.map((p) => (
        <button
          key={p.id}
          className={`pill !px-5 ${picked === p.id ? "pill-solid" : "pill-soft"}`}
          aria-pressed={picked === p.id}
          onClick={() => pick(p.id)}
        >
          {p.name}
        </button>
      ))}
    </div>
  );
}
