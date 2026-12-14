-- 036_grouped_continuity_and_media_sets.sql
-- Additive schema support for grouped multi-image entries (up to 5 angles/frames)
-- in Wardrobe Continuity Logs and Locations Scouting Media Sets.
-- Fully backward-compatible with legacy single-image rows.

alter table public.continuity_logs
  add column if not exists images jsonb not null default '[]'::jsonb;

alter table public.location_media
  add column if not exists images jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'continuity_logs_images_is_array'
      and conrelid = 'public.continuity_logs'::regclass
  ) then
    alter table public.continuity_logs
      add constraint continuity_logs_images_is_array check (jsonb_typeof(images) = 'array');
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'location_media_images_is_array'
      and conrelid = 'public.location_media'::regclass
  ) then
    alter table public.location_media
      add constraint location_media_images_is_array check (jsonb_typeof(images) = 'array');
  end if;
end $$;
