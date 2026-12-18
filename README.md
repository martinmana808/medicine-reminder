# Meds — medicine reminders and log

An installable web app (PWA). Anyone signs in with Google, adds their own
medicines, gets a notification when it's time, and can always check "did I take
it?" and "when's the next one?". English and Spanish. Free to host and run.

- **Live:** https://medicine-reminder-pink.vercel.app
- **Design:** [`docs/superpowers/specs/2026-12-02-accounts-and-dose-rules-design.md`](docs/superpowers/specs/2026-12-02-accounts-and-dose-rules-design.md)
  (v1 single-user design: `2026-05-29-medicine-reminder-design.md`)

## Moments of the day

Each person has an ordered list of moments: clock times (`6:00`, with
reminders) and labels with no exact time (`Con la comida`, `Antes de dormir`: a
tick on Today, no reminder, but a rough time such as 13:00). Daily medicines are attached to moments; Today shows
the day moment by moment, the current one outlined, with "Mark taken" per
medicine and "Mark all taken"; after the tap the row says "Taken 22:05", with
Undo. Buttons say what they do, states say what happened. Moments are managed
in Settings (move up/down, change a time — every medicine at that time moves —
rename, delete if unused).

**The day starts at 04:00, not midnight.** Both aunties stay up very late, so
from 00:00 to 03:59 Today still shows the evening's day, a dose or tick from
then counts for it, and History files it there; a moment at 1:00 is the end of
its day. Reminders still go off at their real clock times. All of it comes from
`lib/day.ts`.

One reminder per dose time lists every medicine due then; if nothing is
marked, it repeats after 15 and 30 minutes, then stops. Two hours past a dose's
time (a label's rough time) with no tick, it shows as **not taken**; it can
still be ticked.

## Caregivers

Anyone can look after someone else. The person's phone shows a code in
Settings → Caregivers: a QR and 6 numbers (one use, 24 hours). The caregiver
taps **Look after someone** (on an empty Today, or in Settings) and scans it with
the camera inside Meds, or types the 6 numbers if they're apart. From then on:

- Today, History and Medicines get a switch at the top (`Me · Rosa`). Today
  and History show that person's day read-only (only she ticks her doses).
  Someone with no medicines of their own sees the person they look after
  straight away.
- On Medicines the caregiver can add, change, pause and delete that person's
  medicines (and add a time or moment for her while adding one). The API
  checks the link on every change (`canManage` / `ownerFor` in `lib/care.ts`).
- The caregiver chooses what they're told about each person: **taken and not
  taken** (one notification per medicine taken, one per moment not taken),
  **only not taken**, or **nothing**. "Not taken" goes out two hours late, once,
  from the reminder clocks.
- Either side can end it in Settings. A person can have several caregivers and
  a caregiver can look after several people.

Code: `lib/care.ts`, `lib/view.ts`, `app/care`, `app/api/care`.

Sign-ins last 400 days (the most a browser keeps a cookie) and renew every day
the app is opened, so nobody gets signed out.

## Pausing a medicine

A medicine can be paused without deleting it (e.g. no aspirin the week before
surgery): Medicines → the medicine → **Pause**. While paused it sends no
reminders, isn't on Today (a quiet "Paused: …" line is), and caregivers aren't
told about it. A dose that came due in the last two hours is dropped (she was
told not to take it). **Turn back on** (on the list or the medicine's page)
starts the plan again from now; the paused days aren't caught up and don't show
as not taken in History. `medicines.paused_at` is the current pause;
`medicine_pauses` keeps finished ones. Logic: `pauseMedicine` /
`resumeMedicine` in `lib/repo.ts`, `pausedAt` in `lib/pause.ts`.

## Dose rules

- **Fixed times** (e.g. 08:00 and 20:00) never move.
- **Every X hours**: a plain **Taken** keeps the plan; **Taken at…** with a time
  moves it (next = that time + X). A dose never marked keeps the plan.
- A plain **Taken** counts for the dose whose time is closest. If that one is
  already taken, nothing is logged ("Already taken at 09:00").
- When the next dose comes due, an earlier unmarked dose is closed as missed.
- After a gap (clock down), one reminder for the latest slot, no backlog.

All of this lives in `lib/schedule.ts` (pure, unit-tested) and `lib/repo.ts`.

## Stack

Next.js 16 (App Router, `proxy.ts`) · Better Auth (Google) · Neon Postgres ·
Web Push (VAPID) · Vercel · Upstash QStash.

## Reminder clocks

The clock wakes the database only when something is due. Neon's free plan
gives 100 compute-hours a month and sleeps after 5 idle minutes; a clock every
5 minutes kept it awake all day (~160 h a month, cut off on the 19th in
December 2026).

All of them run the same idempotent sweep over every user's medicines:

1. **Wake-ups:** after every clock tick, and after every change in the app (a
   take, undo or snooze, a medicine added, changed, paused or deleted, a moment
   moved, a caregiver joining), the app asks QStash for ONE `GET /api/cron` at
   the next time something is due: a dose, a follow-up or snooze, a caregiver's
   "not taken" two hours late. `lib/wake.ts` (`nextWakeAt`, `armClock`).
2. **Primary:** QStash schedule every 3 hours → `GET /api/cron` (secret forwarded
   as `X-Cron-Secret`), in case a wake-up is ever lost.
3. **Backup:** Vercel Schedules (`vercel.json`) every 3 hours, at the same time
   → `GET /api/cron/backup` (`Authorization: Bearer $CRON_SECRET`). If QStash
   hasn't run for 4 hours, the backup pushes one alert a day to `ADMIN_EMAIL`'s
   devices.

Wake-ups are only sent from Vercel (`BETTER_AUTH_URL` must be the public https
address); locally nothing is armed.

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
