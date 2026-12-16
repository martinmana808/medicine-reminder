"use client";

import { useEffect, useState } from "react";
import { Reveal } from "@/components/Reveal";

/** First-run hint: shown until the History screen has been opened three times. */
export function HistoryHint({ text }: { text: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const seen = Number(localStorage.getItem("meds.historyHint") ?? "0");
    localStorage.setItem("meds.historyHint", String(seen + 1));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(seen < 3);
  }, []);
  return (
    <Reveal show={show}>
      <p className="text-sm text-ink/60">{text}</p>
    </Reveal>
  );
}
