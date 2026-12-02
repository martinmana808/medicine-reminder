import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getPool } from "./db";

const YEAR_S = 60 * 60 * 24 * 365;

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
    // Nobody should get quietly signed out: sessions last a year and are
    // extended at most once a day while the app is used.
    expiresIn: YEAR_S,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  plugins: [nextCookies()], // keep last
});
