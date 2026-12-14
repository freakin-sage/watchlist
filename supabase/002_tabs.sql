-- Run once if you already ran schema.sql before tabs were added.
alter table public.settings add column if not exists tabs jsonb;
