# Medicine Reminder v2: accounts, clear dose rules, reminders that keep working

**Date:** 2026-12-02
**Status:** Draft, waiting on Martin's approval
**Replaces parts of:** `2026-05-29-medicine-reminder-design.md` (single user, no auth, separate copy per person)

## Why

The app didn't work for Martin's auntie. Two causes, both confirmed:

1. **Reminders stop after a missed "every X hours" dose (code bug).** `recomputeNextDue` in
   `lib/schedule.ts` sets the next interval dose to `last taken + X hours`, or
   `start + X hours` if nothing was ever taken, and ignores slots that already fired. Once a
   slot fires and nobody marks it taken, the next call returns the same slot. The unique
   `(medicine_id, scheduled_at)` constraint swallows it, so no new reminder is ever sent for
   that medicine. Introduced in commit `65892c6` (2026-05-30). The auntie's copy went live
   2026-05-31, so she had the bug from day one.
2. **The reminder clock stopped silently.** The QStash schedules that ping `/api/cron`
   paused themselves or disappeared (2026-06-17 → 2026-07-30), and both were then paused
   on purpose on 2026-07-30. The apps stayed healthy while no reminders went out.

Separately, setting up a new person meant deploying a whole new copy (own Vercel project, own
database, own QStash schedule). That doesn't scale and is part of why the auntie's copy was
fragile.

## What it is (Martin's words)

A reminder and a medicine log. Nothing more. It answers "did I take it or not?" and "when's
the next one?", sends a notification when it's time, and lets you check even if you missed
the notification. Anyone can use it: they sign in with Google and see only their own
medicines. Everyone adds their own medicines. English or Spanish.

Main user to design for: Martin's auntie. She uses an Android phone, takes her own medicines
and adds them herself.

## Goals

- One app, one address (`https://medicine-reminder-pink.vercel.app`), for everyone.
- Sign in with Google. Each person sees only their own medicines, log and settings.
- Signing in and turning on reminders takes under a minute on Android.
- Reminders keep firing whether or not doses get marked, and don't depend on one clock.
- The dose rules below apply everywhere (notification, Today screen, History).
- English and Spanish, switchable at any time.

## Non-goals

- A carer managing someone else's medicines, or shared accounts.
- Dose amounts, pill counts, refills, stock, doctor or pharmacy info.
- Email/password sign-in, or any sign-in other than Google.
- iPhone-specific polish. It must still work on iPhone, but Android comes first.
- Native app store apps.
- A Life data export to Drive (not now).

## Anti-goals (would make it a failure even if it technically works)

- Reminders quietly stopping, for any reason, without anyone noticing.
- The auntie getting signed out and not knowing why her reminders stopped.
- A "Taken" tap from a notification getting lost.
- Setup steps she can't do alone.

## Dose rules (decided with Martin)

Two kinds of medicine, same as today:

- **Fixed times:** one or more clock times a day (e.g. 08:00 and 20:00).
- **Every X hours:** e.g. every 8 hours.

Either kind runs **for N days** or **ongoing (for life)**.

### Every-X-hours medicines: rule C

| What happens | Next dose |
|---|---|
| Plain **Taken** (from the notification or the app), on time, late or early | Stays on the plan. Due 09:00, tapped at 10:00 → next is **17:00**. |
| **Taken at…** with a time entered | Plan moves: next = entered time + X. "Took it at 10:00" → next is **18:00**, then 02:00, 10:00… |
| Never marked | Next reminder still comes on the plan (17:00). The 09:00 dose shows as **missed**. |

Details:

- Early works the same way. A plain tap at 08:30 for the 09:00 dose counts as the 09:00
  dose, and the plan stays. "Taken at 08:30" moves the plan to 16:30.
- Only the **most recent** dose can move the plan. Filling in an old missed dose afterwards
  ("I took the 09:00 one at 10:00", entered at 20:00 after the 17:00 dose already fired)
  updates the log but doesn't shift future doses.
- The log always records a time. For a plain tap it's the tap time; for "Taken at…" it's the
  time entered. The log also records whether the time was entered by hand, because that's
  what decides whether the plan moved.
- Undo goes back to exactly what the plan would be without that tap.

### Fixed-time medicines

They never move. "Taken" and "Taken at…" only go into the log.

### Which dose a plain "Taken" counts for (decided with Martin)

A plain **Taken** counts for the dose whose time is **closest to now**:

- Every 8 h, 09:00 not marked, Taken tapped at 16:30 → closest is **17:00**, so it counts as
  the 17:00 dose taken early (plan stays, 17:00 reminder won't fire). 09:00 becomes missed.
- Same medicine, tapped at 10:00 → closest is **09:00**, so it counts as the 09:00 dose.
- If the closest dose is already taken → nothing is logged, and the app says
  "Already taken at 09:00". This prevents double doses from stray or repeat taps.
- The same rule applies to fixed-time medicines.

"Taken at…" with a time entered uses the same closest-dose rule, measured from the entered
time rather than now.

### Missed doses (Martin's rule)

When a medicine's next dose comes due (or a tap counts for it, per the rule above), any
earlier dose that's still not taken is **closed as missed**. It's logged as "didn't take it",
and Today no longer offers a Taken button for it: it's already time for the next pill. History
can still correct the record ("I did take it, forgot to tap"). That fills in the log but
never moves the plan.

### Catching up and past start dates (builder's call, marked as such)

- **After a gap** (a clock was down, or data was paused for months): the sweep jumps
  straight to the most recent slot at or before now and sends **one** reminder for it.
  Slots skipped during the gap are not created and not shown as missed. They never sent a
  reminder, so a wall of red would only be noise.
- **Start date in the past** when adding or editing: the plan grid still starts at the start
  date, but the first reminder is the next slot after now. Nothing is back-filled. If the
  first dose was already taken, log it with "Taken at…".

### Engine change that follows from this

The plan is derived from the latest dose slot, not from the latest intake:

- Each dose has a **plan anchor**: `taken_at` if the time was entered by hand and the dose
  was taken, otherwise `scheduled_at`.
- Every X hours: next = anchor of the most recent dose slot + X (or `start_at` if there are
  no doses yet).
- Fixed times: unchanged (next clock slot after the latest dose slot).

This also fixes the bug from "Why": a missed slot's anchor is its own `scheduled_at`, so the
plan always moves forward. The single "derive the next dose" function stays the only place
`next_due_at` is set. Test it first, including the stuck-after-missed-dose case.

## Sign-in and accounts (approach A, chosen by Martin)

### Approaches considered

| | Approach | Trade-off | Picked? |
|---|---|---|---|
| A | **Better Auth** in the app, Google sign-in only, users stored in the existing Neon database | Free, works on the current `vercel.app` address, no new service. Needs a one-time Google Cloud OAuth client created by Martin. | **Yes** |
| B | Clerk (hosted sign-in, Vercel Marketplace) | Ready-made screens, but a production instance needs a domain Martin owns, plus one more vendor to look after. | No |
| — | Keep one deployment per person | Already failed in practice. Every new person is a deploy. | No |

### How it works

- Sign-in screen: app name, one **Continue with Google** button, an EN/ES switch. Language
  defaults to the phone's language (Spanish if it starts with `es`, otherwise English).
- On first sign-in, set the person's timezone from the browser (`Intl`), keeping the language
  they picked.
- **Sessions last a long time** (about a year, refreshed on use) so nobody gets signed out
  quietly. Signing out is in Settings.
- Every medicine, dose, push subscription and setting belongs to a user. Every query is
  filtered by the signed-in user. No route returns another user's data.
- **Notification buttons work without a session.** Each push includes a signed, single-dose
  token. The "Taken" / "Snooze" buttons send it, so a notification tap still works if the
  session cookie is gone.
- Google Cloud setup (Martin, one time, in the browser): OAuth consent screen
  (External, basic scopes `openid email profile`, published to production), and a web
  client with these redirect URIs:
  `https://medicine-reminder-pink.vercel.app/api/auth/callback/google` and
  `http://localhost:3000/api/auth/callback/google`. The builder stops and asks Martin to do
  this, then continues.

## Reminders that keep working

- **One sweep for everyone.** The existing `/api/cron` logic becomes one sweep over all
  users' due medicines. Each push goes to that user's own devices, in that user's language.
  Firing stays idempotent on `(medicine_id, scheduled_at)`.
- **Two independent clocks run the same sweep:**
  1. **Primary:** the existing QStash schedule, every 5 minutes, at the main app.
     288 messages/day, inside the 500/day free tier now that the auntie's separate schedule
     is gone.
  2. **Backup:** a Vercel static schedule (Vercel Schedules, private `function` target)
     every 15 minutes. On Hobby it has up to 15 minutes of jitter, so if QStash stops,
     reminders arrive at most about 30 minutes late instead of never.
- **Stopped-clock alert:** each sweep records which clock ran it and when. If the backup
  sweep sees the primary hasn't run for 30 minutes, it sends Martin (the account set in an
  `ADMIN_EMAIL` env var) one push, at most once a day: "Main reminder clock stopped".
- **No outside uptime monitor for now** (builder's call). The backup-clock alert covers the
  failure that actually happened (the scheduler stopping). If the app or database itself goes
  down, both clocks fail together and nothing alerts. Accepted for now to avoid another
  service.
- **Snooze** ("in 10 min") re-sends the same dose's reminder 10 minutes later. It doesn't
  create a new dose or move the plan.
- Remove the GitHub Actions heartbeat (it never ran reliably) and the auntie's QStash
  schedule.

## Turning on reminders (first run)

- Straight after the first sign-in: one big **Turn on reminders** button, plus a one-line
  hint. Tapping it asks for notification permission, subscribes, and sends a test
  notification right away so she sees it works.
- On Android, Chrome also offers "Install app". Show that as a secondary hint, not a
  requirement.
- If permission is denied or reminders are off on this device, Today shows a small banner
  with a button to turn them on. The hint is first-run only; the banner only appears when
  reminders are actually off.
- Subscriptions are stored per user, de-duplicated by endpoint. Dead ones (404/410) are
  removed.

## Screens (behaviour; look follows Martin's app standards)

Footer with three icons: **Today**, **History**, **Settings**.

- **Today**
  - Hero: **next dose**, i.e. medicine name(s) and time, very large ("Next: Amoxicillin
    17:00").
  - Due doses at the top: at most **one per medicine** (the current one), each with
    **Taken** and **Taken at…**, overdue marked in red, small (a dot or a word), per the
    standards. Doses closed as missed in the last 24 hours show as a small red "missed
    09:00" line under their medicine, with no Taken button (builder's call on the 24 h;
    older ones live in History).
  - Then each active medicine: name, schedule in words ("Every 8 h · until 9 Dec" /
    "08:00 and 20:00 · ongoing"), last taken, next dose, plus Taken / Taken at… so you
    can take one early.
  - **+** to add a medicine. Empty state: "Add your first medicine".
- **History:** the log, newest first, grouped by day. Each row: medicine, scheduled time,
  status (taken at h:mm / missed). Long-press or tap to change: mark taken (now or at a
  time), mark not taken, delete. Same rules as above.
- **Add / Edit medicine:** name; "At fixed times" or "Every X hours"; the times or the
  hours; start (date and time, defaults to now); "For N days" or "Ongoing". Delete lives in
  Edit. Undo the last take lives in Edit.
- **Settings:** language (EN/ES), timezone (auto-detected, can be changed), reminders on
  this device (on/off, send test), signed in as (email), sign out.

Times shown as h:mm in the user's timezone, never with raw decimals.

## Look (Martin's app standards, `~/.claude/STANDARDS.md`)

The current UI breaks the standards (teal, yellow, blue, red cards; header nav; Geist).
Rebuilding the screens is the time to fix it:

- Two colours only (Martin's pick): **`--ink: #1D2623`** (near-black green) on
  **`--bg: #D9FED2`** (pale mint). Every grey is the ink at lower opacity.
- Red only for overdue/missed and delete. Green only for small confirmations ("Taken ✓").
- Inter, heavy and tight for the hero; small uppercase section labels; tabular figures.
- Pill buttons; hairline dividers; 24px margins; no shadows.
- Fixed icon footer; "‹ Back" text link on drill-in screens (Add/Edit).
- Mobile first; desktop is the same layout in a centred column, max 720px.

## Offline (Martin's app standards: offline-first, never lose an entry)

- Taken / Taken at… / Undo / Snooze, from the app or a notification, are saved in a local
  queue on the phone (IndexedDB) first, then sent. If there's no connection, they're sent
  when it comes back. The service worker drains the queue on `online`, on app open and on
  the next push.
- Today and History show the last synced copy when offline, with a small "offline" note.
- The server applies queued actions idempotently (each action carries a client id), so a
  retry never double-logs.
- Adding or editing a medicine needs a connection. The form says so if offline and keeps
  what was typed.

## Existing data: start from scratch (decided with Martin)

- Nothing is carried over, for anyone. Everyone signs in and adds their medicines fresh.
- **Back up both databases first** (`pg_dump` of the main and the auntie's Neon DBs, stored
  locally, not committed). Then the main DB's old single-user rows can be cleared as part of
  the migration.
- Run migrations against a Neon branch or local Postgres first. Never test against
  production data.
- **Auntie's old copy** (`medicine-reminder-auntie.vercel.app`) gets replaced by a single
  "We've moved, tap here" page (EN/ES) linking to the main address. Its QStash schedule is
  deleted. Her Neon DB is kept, not deleted, until Martin says so.
- **Moving her:** Martin does it with her once, in person or on a call: open the new
  address, sign in, tap "Turn on reminders", install, add her medicines.

## Data model changes (outline; the builder finalises)

- Better Auth tables: `user`, `session`, `account`, `verification`.
- `user_id` on `medicines`, `push_subscriptions` (and settings move to per-user: timezone,
  language).
- `doses`: add `time_entered boolean` (whether "Taken at…" was used) and `client_action_id`
  for idempotent offline replay. Remove `prev_next_due_at` if nothing still uses it.
- `heartbeat` table: last run time per clock (`qstash`, `vercel`), plus last admin alert.
- Drop the `settings` singleton once per-user settings exist.

## Constraints

- Free tiers only: Vercel Hobby, Neon free, QStash free (500 msgs/day).
- Next.js 16.2: read `node_modules/next/dist/docs/` before writing Next code (`proxy.ts`
  instead of `middleware.ts`, etc.). `npm install` first; `node_modules` is currently
  missing.
- Deploys are manual (`vercel deploy --prod`); the GitHub repo isn't connected for
  auto-deploy.
- Done = deployed at the live URL, sign-in → add medicine → reminder → Taken checked on a
  real Android phone, and the changed routes return 200.

## Build order (one evening each)

1. Dose rule C plus the stuck-reminder fix, test-first in `lib/schedule.ts`.
2. Accounts: Better Auth + Google, `user_id` everywhere, signed notification tokens. Back
   up and clear the old single-user data.
3. Reminders: one multi-user sweep, QStash primary, Vercel backup, stopped-clock alert, remove
   GitHub Actions.
4. Screens restyled to the standards, footer icons, first-run "Turn on reminders".
5. Offline queue.
6. The auntie's old copy becomes the "We've moved" page and its schedule is deleted. Martin
   sets her up on the new app.

## Left to the builder

- Exact table and column names, and the migration approach.
- How the signed notification token is built (HMAC over dose id + user id + expiry is fine).
- Icon set for the footer.
- How the service worker and the page share the IndexedDB queue.
- Wording of hints, banners and empty states, in both languages.

## Open

Nothing. All of Martin's decisions are in.
