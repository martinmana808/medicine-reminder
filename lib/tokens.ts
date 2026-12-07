import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed, single-dose tokens carried in each reminder, so the notification's
 * "Taken" / "Snooze" buttons work even if the session cookie is gone.
 */
export interface ActionClaims {
  u: string; // user id
  m: number; // medicine id
  d: number; // dose id
  ds?: number[]; // all doses in a grouped reminder ("Took them all")
  e: number; // expiry (ms since epoch)
}

const TTL_MS = 3 * 24 * 60 * 60 * 1000;

function secret(): string {
  const s = process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("BETTER_AUTH_SECRET is not set");
  return s;
}

function sign(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function makeActionToken(c: Omit<ActionClaims, "e">, now = Date.now()): string {
  const data = Buffer.from(JSON.stringify({ ...c, e: now + TTL_MS })).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function readActionToken(token: unknown, now = Date.now()): ActionClaims | null {
  if (typeof token !== "string") return null;
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const c = JSON.parse(Buffer.from(data, "base64url").toString()) as ActionClaims;
    if (typeof c.u !== "string" || typeof c.m !== "number" || typeof c.d !== "number") return null;
    if (typeof c.e !== "number" || c.e < now) return null;
    if (c.ds !== undefined && !(Array.isArray(c.ds) && c.ds.every((x) => typeof x === "number"))) return null;
    return c;
  } catch {
    return null;
  }
}
