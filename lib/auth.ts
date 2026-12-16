import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getPool } from "./db";

/** The longest a browser keeps a cookie (and Better Auth refuses more). */
const MAX_COOKIE_S = 60 * 60 * 24 * 400;

export const auth = betterAuth({
  database: getPool(),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  // Local testing only (never in production builds): email + password, so the
  // app can be exercised without Google. Requires DEV_PASSWORD_LOGIN=1.
  emailAndPassword: {
    enabled: process.env.NODE_ENV !== "production" && process.env.DEV_PASSWORD_LOGIN === "1",
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      prompt: "select_account",
    },
  },
  session: {
    // Nobody gets signed out (older people, caregivers): a session lasts 400
    // days, the most a browser allows, and starts over once a day while the
    // app is used. So opening Meds once a year is enough to stay in forever.
    expiresIn: MAX_COOKIE_S,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  plugins: [nextCookies()], // keep last
});
