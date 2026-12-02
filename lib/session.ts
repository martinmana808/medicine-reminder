import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { getSettings } from "./repo";
import { isLang, type Lang } from "./i18n";
import type { UserSettings } from "./types";

export interface SessionUser extends UserSettings {
  id: string;
  email: string;
  name: string;
}

/** The signed-in user (with their settings), or null. For server components. */
export async function getUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const settings = await getSettings(session.user.id);
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    ...settings,
  };
}

/** Pages behind sign-in call this; it redirects to /sign-in when signed out. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect("/sign-in");
  return user;
}

/** The signed-in user id for an API request, or null. */
export async function apiUserId(req: Request): Promise<string | null> {
  const session = await auth.api.getSession({ headers: req.headers });
  return session?.user.id ?? null;
}

/** Language before sign-in: the `lang` cookie, else the phone's language. */
export async function guestLang(): Promise<Lang> {
  const c = (await cookies()).get("lang")?.value;
  if (isLang(c)) return c;
  const accept = (await headers()).get("accept-language") ?? "";
  return accept.trim().toLowerCase().startsWith("es") ? "es" : "en";
}
