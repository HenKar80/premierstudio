-- ─────────────────────────────────────────────────────────────
--  Premier Studio FL — overlap flag for new-request emails
--  Paste into Supabase → SQL Editor → Run. Safe to run again.
--  The booking page asks "does this time clash with a confirmed booking?"
--  and only ever gets yes or no back: no names, places or prices.
--  A booking with no end time counts as 2 hours; 30 minutes is kept free for travel.
-- ─────────────────────────────────────────────────────────────
create or replace function public.public_time_clash(on_date date, at_time time)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.bookings b
     where b.date = on_date and b.status = 'confirmed' and b.start_time is not null
       and at_time < coalesce(nullif(b.end_time, b.start_time), b.start_time + interval '2 hours') + interval '30 minutes'
       and b.start_time < at_time + interval '2 hours 30 minutes'
  );
$$;

revoke all on function public.public_time_clash(date, time) from public;
grant execute on function public.public_time_clash(date, time) to anon, authenticated;
