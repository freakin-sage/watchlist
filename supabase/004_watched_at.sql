-- Run once: saves the date you mark a title as Watched ("Last watched" in Statistics).
-- Until this runs, the app uses the date the title was last saved.
begin;

alter table public.items add column if not exists watched_at timestamptz;

-- Titles already marked Watched get the date they were last saved, the closest one known.
-- The trigger is paused so this doesn't change their updated_at.
alter table public.items disable trigger items_touch_updated_at;
update public.items i
   set watched_at = i.updated_at
  from public.statuses s
 where s.id = i.status_id and s.key = 'watched' and i.watched_at is null;
alter table public.items enable trigger items_touch_updated_at;

commit;

-- Lets the app see the new column right away.
notify pgrst, 'reload schema';
