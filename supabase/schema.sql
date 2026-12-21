-- ─────────────────────────────────────────────────────────────
--  Premier Studio FL — Booking system database
--  Paste this whole file into Supabase → SQL Editor → Run.
--  Safe to run again: it only creates what is missing.
-- ─────────────────────────────────────────────────────────────

-- 1. STAFF — the only people who can open the studio calendar.
--    Add your own and your son's login emails at the bottom of this file.
create table if not exists public.staff (
  email       text primary key,
  name        text not null,
  created_at  timestamptz not null default now()
);

create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.staff
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 2. BOOKINGS — every session, including pending requests from the website.
create table if not exists public.bookings (
  id             uuid primary key default gen_random_uuid(),
  status         text not null default 'pending'
                 check (status in ('pending','confirmed','completed','cancelled','declined')),
  source         text not null default 'studio' check (source in ('studio','website')),
  date           date not null,
  start_time     time,
  end_time       time,
  title          text,                       -- e.g. "Palmar Elite U14 vs. Tampa"
  client_name    text not null,
  client_email   text,
  client_phone   text,
  sport          text,
  team           text,
  location       text,
  services       jsonb not null default '[]'::jsonb,  -- [{ "id": "individual", "qty": 1 }]
  players        jsonb not null default '[]'::jsonb,  -- [{ "name": "Alex #9", "amount": 100, "paid": true }]
  amount         numeric(10,2),             -- total earned for this booking
  paid           boolean not null default false,
  photographer   text,                       -- who shoots it
  notes          text,                       -- private studio notes
  client_message text,                       -- what the visitor wrote
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists bookings_date_idx on public.bookings (date);
create index if not exists bookings_status_idx on public.bookings (status);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings
for each row execute function public.touch_updated_at();

-- 3. BLOCKED DAYS — vacations, tournaments you're already at, etc.
create table if not exists public.blocked_days (
  date        date primary key,
  reason      text,
  created_at  timestamptz not null default now()
);

-- 4. SECURITY (Row Level Security)
alter table public.staff        enable row level security;
alter table public.bookings     enable row level security;
alter table public.blocked_days enable row level security;

drop policy if exists "staff read staff" on public.staff;
create policy "staff read staff" on public.staff
  for select to authenticated using (public.is_staff());

drop policy if exists "staff manage bookings" on public.bookings;
create policy "staff manage bookings" on public.bookings
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staff manage blocked days" on public.blocked_days;
create policy "staff manage blocked days" on public.blocked_days
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Table access for logged-in users (the rules above still decide which rows).
-- Visitors (anon) get no table access at all.
revoke all on public.staff, public.bookings, public.blocked_days from anon;
grant select on public.staff to authenticated;
grant select, insert, update, delete on public.bookings, public.blocked_days to authenticated;

-- Visitors never touch the tables directly. They can only call the two
-- functions below, which expose nothing private.

-- 4a. Which days can a visitor pick? Returns only dates, never names or money.
create or replace function public.public_unavailable_days(from_date date, to_date date)
returns table (date date, reason text)
language sql stable security definer set search_path = public
as $$
  select b.date, 'blocked'::text from public.blocked_days b
   where b.date between from_date and to_date
  union
  -- a day with 4+ confirmed sessions counts as fully booked
  select x.date, 'full'::text from public.bookings x
   where x.date between from_date and to_date and x.status = 'confirmed'
   group by x.date having count(*) >= 4;
$$;

-- 4b. Send a booking request. Always lands as "pending" with no price set.
create or replace function public.request_booking(payload jsonb)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare
  new_id uuid;
  d date := (payload ->> 'date')::date;
begin
  if length(payload::text) > 8000 then
    raise exception 'Request is too long.';
  end if;
  if d is null or d < current_date or d > current_date + 365 then
    raise exception 'Please choose a date within the next year.';
  end if;
  if exists (select 1 from public.public_unavailable_days(d, d)) then
    raise exception 'That day is no longer available. Please pick another day.';
  end if;
  if length(coalesce(payload ->> 'client_name','')) < 2
     or coalesce(payload ->> 'client_email','') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Please add your name and a valid email.';
  end if;
  if length(regexp_replace(coalesce(payload ->> 'client_phone',''), '\D', '', 'g')) < 10 then
    raise exception 'Please add a phone number so we can reach you at the field.';
  end if;
  if length(coalesce(payload ->> 'location','')) < 2 then
    raise exception 'Please tell us the park and field.';
  end if;
  -- simple flood guard: max 5 requests per email per day
  if (select count(*) from public.bookings
       where lower(client_email) = lower(payload ->> 'client_email')
         and created_at > now() - interval '1 day') >= 5 then
    raise exception 'We already have your requests. We''ll be in touch soon!';
  end if;

  insert into public.bookings
    (status, source, date, start_time, client_name, client_email, client_phone,
     sport, team, location, services, players, client_message, title)
  values
    ('pending', 'website', d,
     nullif(payload ->> 'start_time','')::time,
     left(payload ->> 'client_name', 120),
     left(payload ->> 'client_email', 200),
     left(nullif(payload ->> 'client_phone',''), 40),
     left(nullif(payload ->> 'sport',''), 60),
     left(nullif(payload ->> 'team',''), 120),
     left(nullif(payload ->> 'location',''), 200),
     coalesce(payload -> 'services', '[]'::jsonb),
     coalesce((select jsonb_agg(jsonb_build_object('name', left(p #>> '{}', 80)))
                 from jsonb_array_elements(coalesce(payload -> 'players','[]'::jsonb)) p
                 where length(p #>> '{}') > 0), '[]'::jsonb),
     left(nullif(payload ->> 'message',''), 2000),
     left(nullif(payload ->> 'title',''), 160))
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.request_booking(jsonb) from public;
revoke all on function public.public_unavailable_days(date, date) from public;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.request_booking(jsonb) to anon, authenticated;
grant execute on function public.public_unavailable_days(date, date) to anon, authenticated;

-- 5. LIVE UPDATES — so both of you see changes instantly.
do $$ begin
  alter publication supabase_realtime add table public.bookings;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.blocked_days;
exception when duplicate_object then null; end $$;

-- 6. YOUR TEAM — change these to the emails you'll log in with.
insert into public.staff (email, name) values
  ('premierstudiofl@gmail.com', 'Henrik')
  -- , ('your-son@example.com', 'Son')
on conflict (email) do nothing;
