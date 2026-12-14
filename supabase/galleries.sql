-- ─────────────────────────────────────────────────────────────
-- Premier Studio FL — photo galleries (run once in Supabase → SQL Editor)
-- Small watermarked previews live in the public "galleries" bucket.
-- Full-size photos stay in Dropbox. The Dropbox link (download_url) is only
-- handed out by the gallery-pay Edge Function after Stripe confirms payment.
-- ─────────────────────────────────────────────────────────────

create table if not exists public.galleries (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  booking_id  uuid references public.bookings(id) on delete set null,
  title       text not null,
  subtitle    text,
  price       numeric(10,2),
  pay_url     text,
  photos      jsonb not null default '[]'::jsonb,   -- [{ "path": "slug/001.jpg", "w": 1280, "h": 1600 }]
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists galleries_touch on public.galleries;
create trigger galleries_touch before update on public.galleries
for each row execute function public.touch_updated_at();

alter table public.galleries enable row level security;
revoke all on public.galleries from anon;
grant select, insert, update, delete on public.galleries to authenticated;

drop policy if exists "staff manage galleries" on public.galleries;
create policy "staff manage galleries" on public.galleries
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- Parents read exactly one gallery by its link, never the list.
create or replace function public.public_gallery(gallery_slug text)
returns table (slug text, title text, subtitle text, price numeric, pay_url text, photos jsonb)
language sql stable security definer set search_path = public
as $$
  select g.slug, g.title, g.subtitle, g.price, g.pay_url, g.photos
  from public.galleries g where g.slug = gallery_slug;
$$;
grant execute on function public.public_gallery(text) to anon, authenticated;

-- Photo bucket: anyone with a photo's address can view it; only staff can add or remove.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('galleries', 'galleries', true, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "staff read gallery files" on storage.objects;
create policy "staff read gallery files" on storage.objects
  for select to authenticated using (bucket_id = 'galleries' and public.is_staff());
drop policy if exists "staff add gallery files" on storage.objects;
create policy "staff add gallery files" on storage.objects
  for insert to authenticated with check (bucket_id = 'galleries' and public.is_staff());
drop policy if exists "staff change gallery files" on storage.objects;
create policy "staff change gallery files" on storage.objects
  for update to authenticated using (bucket_id = 'galleries' and public.is_staff());
drop policy if exists "staff remove gallery files" on storage.objects;
create policy "staff remove gallery files" on storage.objects
  for delete to authenticated using (bucket_id = 'galleries' and public.is_staff());

-- ── Automatic payments (gallery-pay Edge Function) ─────────────
-- The Dropbox link is stored here but never shown to the public;
-- only the gallery-pay function hands it out after Stripe confirms payment.
alter table public.galleries add column if not exists download_url text;
alter table public.galleries add column if not exists paid_at timestamptz;

drop function if exists public.public_gallery(text);
create or replace function public.public_gallery(gallery_slug text)
returns table (slug text, title text, subtitle text, price numeric, payable boolean, photos jsonb)
language sql stable security definer set search_path = public
as $$
  select g.slug, g.title, g.subtitle, g.price,
         (g.download_url is not null and coalesce(g.price, 0) > 0) as payable, g.photos
  from public.galleries g where g.slug = gallery_slug;
$$;
grant execute on function public.public_gallery(text) to anon, authenticated;

-- The gallery-pay Edge Function runs as service_role: let it read galleries and mark them (and their booking) paid.
grant select, update on public.galleries, public.bookings to service_role;
