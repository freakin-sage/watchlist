-- Watchlist database setup.
-- Run this once: Supabase dashboard → SQL Editor → New query → paste → Run.
-- Every table is locked so each account can only see and change its own rows.

-- ---------- tables ----------

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.statuses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  icon        text not null default 'circle',
  color       text not null default 'muted',
  -- Links the built-in statuses to their sidebar tabs. Custom statuses leave it empty.
  key         text check (key in ('unwatched', 'partial', 'watching', 'watched')),
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (user_id, key)
);

create table if not exists public.items (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 300),
  description  text,
  image_url    text,  -- poster from TMDB
  image_path   text,  -- your own uploaded photo (in the "covers" storage bucket)
  category_id  uuid references public.categories(id) on delete set null,
  status_id    uuid references public.statuses(id) on delete set null,
  rating       numeric(3,1) check (rating >= 0.5 and rating <= 10 and rating * 2 = round(rating * 2)),
  note         text,
  favorite     boolean not null default false,
  tmdb_id      integer,
  tmdb_type    text,
  watched_at   timestamptz,  -- when it was marked Watched
  next_season  integer check (next_season >= 1),   -- where to continue a show from
  next_episode integer check (next_episode >= 1),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists items_user_id_idx on public.items (user_id);

create table if not exists public.settings (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name  text check (char_length(display_name) <= 40),
  accent        text not null default '#e5484d' check (accent ~* '^#[0-9a-f]{6}$'),
  tabs          jsonb,  -- sidebar tabs (which statuses/categories get a tab, and their order)
  episode_tracker boolean not null default true,  -- season and episode counters under shows
  updated_at    timestamptz not null default now()
);

-- For databases created before tabs existed.
alter table public.settings add column if not exists tabs jsonb;
alter table public.settings add column if not exists hidden_recs jsonb;
alter table public.settings add column if not exists watch_links jsonb;
alter table public.settings add column if not exists episode_tracker boolean not null default true;
alter table public.items add column if not exists watched_at timestamptz;
alter table public.items add column if not exists next_season integer check (next_season >= 1);
alter table public.items add column if not exists next_episode integer check (next_episode >= 1);

-- Keep items.updated_at current.
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists items_touch_updated_at on public.items;
create trigger items_touch_updated_at
  before update on public.items
  for each row execute function public.touch_updated_at();

-- ---------- access rules ----------

alter table public.categories enable row level security;
alter table public.statuses   enable row level security;
alter table public.items      enable row level security;
alter table public.settings   enable row level security;

revoke all on public.categories, public.statuses, public.items, public.settings from anon;
grant select, insert, update, delete
  on public.categories, public.statuses, public.items, public.settings to authenticated;

drop policy if exists "own categories" on public.categories;
create policy "own categories" on public.categories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own statuses" on public.statuses;
create policy "own statuses" on public.statuses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own items" on public.items;
create policy "own items" on public.items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------- photo storage (private) ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Photos live in a folder named after your user id; only you can touch that folder.
drop policy if exists "covers read own" on storage.objects;
create policy "covers read own" on storage.objects for select to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "covers insert own" on storage.objects;
create policy "covers insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "covers update own" on storage.objects;
create policy "covers update own" on storage.objects for update to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "covers delete own" on storage.objects;
create policy "covers delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
