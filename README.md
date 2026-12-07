# Meds — medicine reminders and log

An installable web app (PWA). Anyone signs in with Google, adds their own
medicines, gets a notification when it's time, and can always check "did I take
it?" and "when's the next one?". English and Spanish. Free to host and run.

- **Live:** https://medicine-reminder-pink.vercel.app
- **Design:** [`docs/superpowers/specs/2026-12-02-accounts-and-dose-rules-design.md`](docs/superpowers/specs/2026-12-02-accounts-and-dose-rules-design.md)
  (v1 single-user design: `2026-05-29-medicine-reminder-design.md`)

## Moments of the day

Each person has an ordered list of moments: clock times (`6:00`, with
reminders) and labels with no time (`Con la comida`, `Antes de dormir`: a tick
on Today, no reminder). Daily medicines are attached to moments; Today shows
the day moment by moment, the current one outlined, with "Taken" per medicine
and "I took them all". Moments are managed in Settings (move up/down, change a
time — every medicine at that time moves — rename, delete if unused).

One reminder per dose time lists every medicine due then; if nothing is
marked, it repeats after 15 and 30 minutes, then stops.

## Dose rules

- **Fixed times** (e.g. 08:00 and 20:00) never move.
- **Every X hours**: a plain **Taken** keeps the plan; **Taken at…** with a time
  moves it (next = that time + X). A dose never marked keeps the plan.
- A plain **Taken** counts for the dose whose time is closest. If that one is
  already taken, nothing is logged ("Already taken at 09:00").
- When the next dose comes due, an earlier unmarked dose is closed as missed.
- After a gap (clock down), one reminder for the latest slot, no backlog.

All of this lives in `lib/schedule.ts` (pure, unit-tested) and `lib/repo.ts`.

## Later (decided, not built)

- **Caregiver alert:** a family member links with a short code and gets a
  notification on their phone when a dose is missed (read-only access).

## Stack

Next.js 16 (App Router, `proxy.ts`) · Better Auth (Google) · Neon Postgres ·
Web Push (VAPID) · Vercel · Upstash QStash.

## Reminder clocks

Both run the same idempotent sweep over every user's medicines:

1. **Primary:** QStash schedule every 5 min → `GET /api/cron` (secret forwarded as
   `X-Cron-Secret`).
2. **Backup:** Vercel Schedules (`vercel.json`) every 15 min → `GET /api/cron/backup`
   (`Authorization: Bearer $CRON_SECRET`). If QStash hasn't run for 30 min, the
   backup pushes one alert a day to `ADMIN_EMAIL`'s devices.

## Offline

Every dose change (Taken, Taken at…, undo, history edits, snooze, notification
buttons) is saved on the phone first (IndexedDB outbox) and sent to
`POST /api/actions` with a client id; replays are ignored. Pages fall back to the
last copy seen when offline.

## Local development

Never point local work or tests at production. `.env.local` holds production
values; `.env.development.local` overrides them for `next dev`:

```
DATABASE_URL=postgres://<you>@localhost:5432/meds_dev
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=<openssl rand -base64 32>
DEV_PASSWORD_LOGIN=1        # email+password sign-in, dev only
GOOGLE_CLIENT_ID=...        # optional locally
GOOGLE_CLIENT_SECRET=...
```

```
createdb meds_dev && createdb meds_test
npm run migrate                                                    # meds_dev
DATABASE_URL=postgres://localhost:5432/meds_test npm run migrate   # test db
npm run dev
TEST_DATABASE_URL=postgres://localhost:5432/meds_test npm test    # 59 tests
```

## Deploy

Manual (the repo isn't connected for auto-deploy):

```
DATABASE_URL="<neon non-pooling url>" npm run migrate   # back up first
npx vercel@latest deploy --prod
```

Production env: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `VAPID_PUBLIC_KEY`,
`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
`CRON_SECRET`, `ADMIN_EMAIL`, `QSTASH_*`.

Google OAuth client (Google Cloud → Auth → Clients, Web application) redirect
URIs: `https://medicine-reminder-pink.vercel.app/api/auth/callback/google` and
`http://localhost:3000/api/auth/callback/google`.
