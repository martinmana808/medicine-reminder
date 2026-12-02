"use client";

/** Show a short message at the bottom of the screen (see components/Toaster). */
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent("meds-toast", { detail: message }));
}
