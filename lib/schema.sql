-- Medicine Reminder v2 schema (multi-user). Applied after Better Auth's own
-- tables ("user", session, account, verification) exist. Idempotent.

-- v1 was single-user with no owner column. v2 starts from scratch (decided
-- 2026-12-02): if v1 tables are present, drop them. Back up before migrating.
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = current_schema() and table_name = 'medicines'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'medicines'
      and column_name = 'user_id'
  ) then
    drop table if exists doses, medicines, push_subscriptions, settings cascade;
  end if;
end $$;

create table if not exists user_settings (
  user_id text primary key references "user"(id) on delete cascade,
  timezone text not null default 'UTC',
  language text not null default 'en' check (language in ('en', 'es')),
  onboarded boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists medicines (
  id serial primary key,
  user_id text not null references "user"(id) on delete cascade,
  name text not null,
  type text not null check (type in ('interval', 'daily')),
  interval_hours numeric,
  daily_times text[],
  start_at timestamptz not null,
  end_at timestamptz,
  next_due_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists idx_medicines_user on medicines (user_id);
create index if not exists idx_medicines_due on medicines (active, next_due_at);

-- One row per dose slot that has come due (or was taken early).
-- time_entered: the person typed the time ("Taken at…") rather than a plain tap.
-- remind_at: snooze — re-send this dose's reminder at that time.
create table if not exists doses (
  id serial primary key,
  medicine_id int not null references medicines(id) on delete cascade,
  scheduled_at timestamptz not null,
  status text not null default 'due' check (status in ('due', 'taken', 'missed')),
  taken_at timestamptz,
  time_entered boolean not null default false,
  remind_at timestamptz,
  created_at timestamptz not null default now(),
  unique (medicine_id, scheduled_at)
);
create index if not exists idx_doses_medicine on doses (medicine_id, scheduled_at desc);
create index if not exists idx_doses_remind on doses (remind_at) where remind_at is not null;

create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id text not null references "user"(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_push_user on push_subscriptions (user_id);

-- Offline actions carry a client id; applying one twice is a no-op.
create table if not exists client_actions (
  id text primary key,
  user_id text not null,
  created_at timestamptz not null default now()
);

-- Last run of each reminder clock ('qstash', 'vercel') and last admin alert ('alert').
create table if not exists heartbeat (
  name text primary key,
  at timestamptz not null
);

-- Moments of the day (added 2026-12-07). Each person has an ordered list:
-- either a clock time ("06:00", reminders fire) or a label with no time
-- ("Con la comida": no reminder, a tick on Today). Daily medicines point at
-- moments; their daily_times are the times of their timed moments.
create table if not exists moments (
  id serial primary key,
  user_id text not null references "user"(id) on delete cascade,
  label text,
  time text,
  position int not null default 0,
  created_at timestamptz not null default now(),
  check ((label is null) <> (time is null))
);
create index if not exists idx_moments_user on moments (user_id, position);
create unique index if not exists uq_moments_time on moments (user_id, time) where time is not null;

alter table medicines add column if not exists moment_ids int[];

-- Repeat reminders: how many follow-ups a due dose has had (stops at 2).
alter table doses add column if not exists nudges int not null default 0;

-- A label moment has no time, so "taken" is a tick for medicine + moment + day.
create table if not exists checks (
  medicine_id int not null references medicines(id) on delete cascade,
  moment_id int not null references moments(id) on delete cascade,
  day date not null,
  taken_at timestamptz not null default now(),
  primary key (medicine_id, moment_id, day)
);

-- Label moments get a rough time ("lunch is usually around 13:00", added
-- 2026-12-10): still no reminder, but 2 hours past it an unticked medicine
-- shows as not taken and the person's caregivers are told.
alter table moments add column if not exists usual_time text;

-- Caregivers (added 2026-12-10). A caregiver follows a patient: sees their
-- Today and History (read only) and gets told about takes and/or misses.
create table if not exists care_links (
  patient_id text not null references "user"(id) on delete cascade,
  caregiver_id text not null references "user"(id) on delete cascade,
  notify text not null default 'all' check (notify in ('all', 'missed', 'none')),
  created_at timestamptz not null default now(),
  primary key (patient_id, caregiver_id),
  check (patient_id <> caregiver_id)
);
create index if not exists idx_care_caregiver on care_links (caregiver_id);

-- The code a patient's phone shows: a QR (long token) and 6 digits to read
-- out. One use, 24 hours.
create table if not exists care_invites (
  token text primary key,
  code text not null unique,
  patient_id text not null references "user"(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_care_invites_patient on care_invites (patient_id);

-- Wrong codes typed, to stop guessing (10 an hour per person).
create table if not exists care_tries (
  user_id text not null,
  at timestamptz not null default now()
);
create index if not exists idx_care_tries on care_tries (user_id, at);

-- "Not taken" alerts already sent, one key per caregiver and item, so the
-- two reminder clocks never send one twice.
create table if not exists care_alerts (
  key text primary key,
  at timestamptz not null default now()
);

-- Paused medicines (e.g. stop the aspirin the week before surgery): no
-- reminders, not on Today, nothing deleted. paused_at is the current pause;
-- finished pauses are kept so History doesn't count those days as missed.
alter table medicines add column if not exists paused_at timestamptz;
create table if not exists medicine_pauses (
  medicine_id int not null references medicines(id) on delete cascade,
  from_at timestamptz not null,
  to_at timestamptz not null
);
create index if not exists idx_medicine_pauses on medicine_pauses (medicine_id, to_at);
