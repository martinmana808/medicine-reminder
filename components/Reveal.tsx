"use client";

import { useState, type ReactNode } from "react";

/**
 * Shows or hides its content with a transition: height and opacity move
 * together, so what's below slides instead of jumping. Hidden content stays
 * mounted (invisible, not focusable) so it can animate out.
 * Never put `required` on an input inside a closed Reveal.
 */
export function Reveal({ show, children, className = "" }: { show: boolean; children: ReactNode; className?: string }) {
  return (
    <div className="reveal" data-open={show} aria-hidden={!show} inert={!show}>
      <div>
        <div className={className}>{children}</div>
      </div>
    </div>
  );
}

/** The value, or while it's empty the last one it had: lets a message fade out with its words. */
export function useLast<T>(value: T | null | undefined): T | null {
  const [last, setLast] = useState<T | null>(value ?? null);
  if (value != null && value !== last) setLast(value);
  return value ?? last;
}
