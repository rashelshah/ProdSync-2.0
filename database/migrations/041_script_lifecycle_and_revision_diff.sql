-- 041_script_lifecycle_and_revision_diff.sql
-- Direction & Screenplay Script Lifecycle & Revision Diff Tracking:
--   - revision_state, last_revised_draft, revised_after_wrap on script_scenes
--   - Verify ON DELETE SET NULL on department scene_id FKs referencing script_scenes(id)

alter table if exists public.script_scenes
  add column if not exists revision_state text not null default 'unchanged'
    check (revision_state in ('unchanged', 'new', 'revised', 'omitted')),
  add column if not exists last_revised_draft text,
  add column if not exists revised_after_wrap boolean not null default false;

create index if not exists idx_script_scenes_revision_state
  on public.script_scenes (project_id, revision_state)
  where revision_state <> 'unchanged';

-- Ensure all cross-department scene_id FKs referencing script_scenes(id) use ON DELETE SET NULL
-- so resetting or deleting scenes never deletes department records or approved budget items.
do $$
declare
  rec record;
begin
  for rec in
    select
      c.conname,
      cls.relname as table_name,
      att.attname as column_name,
      c.confdeltype
    from pg_constraint c
    join pg_class cls on cls.oid = c.conrelid
    join pg_namespace nsp on nsp.oid = cls.relnamespace
    join pg_class ref_cls on ref_cls.oid = c.confrelid
    join pg_attribute att on att.attrelid = cls.oid and att.attnum = c.conkey[1]
    where nsp.nspname = 'public'
      and ref_cls.relname = 'script_scenes'
      and c.contype = 'f'
      and cls.relname in (
        'locations',
        'continuity_logs',
        'costumes',
        'trips',
        'call_sheets',
        'actor_looks',
        'art_expenses',
        'set_construction',
        'expenses',
        'camera_requests',
        'camera_wishlist'
      )
      and c.confdeltype <> 'n' -- 'n' = SET NULL
  loop
    execute format('alter table public.%I drop constraint if exists %I', rec.table_name, rec.conname);
    execute format(
      'alter table public.%I add constraint %I foreign key (%I) references public.script_scenes(id) on delete set null',
      rec.table_name,
      rec.conname,
      rec.column_name
    );
  end loop;
end $$;
