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
