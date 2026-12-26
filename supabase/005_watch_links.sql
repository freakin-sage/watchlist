-- Run once: syncs the "Watch on" button's sites between your devices.
-- Until this runs, the app keeps them on each device separately.
alter table public.settings add column if not exists watch_links jsonb;

-- Lets the app see the new column right away.
notify pgrst, 'reload schema';
