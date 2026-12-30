-- Run once: saves the season and episode to continue a show from.
-- Until this runs, the app can't save them and says so.
alter table public.items add column if not exists next_season integer check (next_season >= 1);
alter table public.items add column if not exists next_episode integer check (next_episode >= 1);

-- Lets the app see the new columns right away.
notify pgrst, 'reload schema';
