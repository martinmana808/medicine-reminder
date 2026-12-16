import { cookies } from "next/headers";
import { listPatients } from "./care";
import { getSettings } from "./repo";
import { query } from "./db";
import type { SessionUser } from "./session";
import type { CarePerson } from "./types";

/** Cookie: whose Today and History a caregiver is looking at ("me" or a patient's id). */
export const VIEWING_COOKIE = "viewing";

export interface View {
  /** Whose medicines are shown. */
  userId: string;
  /** Their time zone: a patient's day is their own day. */
  timezone: string;
  /** Looking at someone else's day (read only). */
  other: CarePerson | null;
  /** Everyone this person looks after (empty for most people). */
  patients: CarePerson[];
}

async function hasMedicines(userId: string): Promise<boolean> {
  const r = await query("select 1 from medicines where user_id = $1 limit 1", [userId]);
  return r.length > 0;
}

/**
 * Whose day Today and History show. A caregiver picks with the switch at the
 * top (kept in a cookie); someone who only looks after others, with no
 * medicines of their own, sees the first person they look after.
 */
export async function resolveView(user: SessionUser): Promise<View> {
  const patients = await listPatients(user.id);
  const self: View = { userId: user.id, timezone: user.timezone, other: null, patients };
  if (!patients.length) return self;
  const picked = (await cookies()).get(VIEWING_COOKIE)?.value;
  let other = patients.find((p) => p.id === picked) ?? null;
  if (!other && !picked && !(await hasMedicines(user.id))) other = patients[0];
  if (!other) return self;
  const { timezone } = await getSettings(other.id);
  return { userId: other.id, timezone, other, patients };
}

export const viewingCookieOptions = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 400,
};
