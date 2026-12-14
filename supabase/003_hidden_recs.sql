-- Run once: lets "Don't show again" on Recommendations sync between your devices.
-- Until this runs, the app keeps that list on each device separately.
alter table public.settings add column if not exists hidden_recs jsonb;
