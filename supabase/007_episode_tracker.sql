-- Run once: syncs the "Episode counter" setting between your devices.
-- Until this runs, the app keeps it on each device separately.
alter table public.settings add column if not exists episode_tracker boolean not null default true;

-- Lets the app see the new column right away.
notify pgrst, 'reload schema';
