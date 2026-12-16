"use client";

import { useEffect, useState } from "react";

/** One short message above the tab bar. It rises in and fades out. */
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let hide: ReturnType<typeof setTimeout>;
    let gone: ReturnType<typeof setTimeout>;
    const on = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail);
      setLeaving(false);
      clearTimeout(hide);
      clearTimeout(gone);
      hide = setTimeout(() => setLeaving(true), 3500);
      gone = setTimeout(() => setMsg(null), 3700);
    };
    window.addEventListener("meds-toast", on);
    return () => {
      window.removeEventListener("meds-toast", on);
      clearTimeout(hide);
      clearTimeout(gone);
    };
  }, []);
  if (!msg) return null;
  return (
    <div
      key={msg}
      role="status"
      className={`fixed inset-x-0 bottom-24 z-30 mx-auto w-fit max-w-[90%] rounded-full bg-ink px-5 py-3 text-center text-sm font-semibold text-bg ${
        leaving ? "toast-out" : "toast-in"
      }`}
    >
      {msg}
    </div>
  );
}
