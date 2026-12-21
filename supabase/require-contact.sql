-- ─────────────────────────────────────────────────────────────
--  Premier Studio FL — website requests must include a phone number and field
--  Optional. The booking page already asks for both; this makes the
--  database refuse a request that skips them too.
--  Paste into Supabase → SQL Editor → Run. Safe to run again.
-- ─────────────────────────────────────────────────────────────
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
