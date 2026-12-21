-- 039_direction_screenplay_module.sql
-- Direction & Screenplay Phase 1:
--   - scripts, script_scenes, scene_director_notes, script_audit_logs
--   - Director & Writer project roles
--   - Partial unique constraints (1 active script, at most 1 in_progress working scene per project)
--   - Atomic RPC transitions for working scene & script activation
--   - Strict RLS policies & immutable audit logs
--   - Cross-department nullable scene_id FKs (ON DELETE SET NULL)

-- 1. Extend project_member_role enum with director & writer (idempotent).
alter type public.project_member_role add value if not exists 'director';
alter type public.project_member_role add value if not exists 'writer';

-- 2. Scripts table (Script Uploads & Revisions)
create table if not exists public.scripts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  uploaded_by uuid not null references auth.users (id),
  title text not null,
  draft_label text not null,
  revision_color text not null default 'white' check (
    revision_color in ('white', 'blue', 'pink', 'yellow', 'green', 'goldenrod')
  ),
  file_format text not null check (
    file_format in ('pdf', 'fdx', 'fountain', 'docx')
  ),
  storage_path text not null,
  file_size_bytes bigint not null check (file_size_bytes >= 0),
  total_pages numeric(6,2),
  total_scenes integer not null default 0 check (total_scenes >= 0),
  is_active boolean not null default true,
  is_locked boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_scripts_project_created
  on public.scripts (project_id, created_at desc);

create unique index if not exists uq_scripts_one_active_per_project
  on public.scripts (project_id)
  where is_active = true;

-- 3. Canonical Synced Scenes table
create table if not exists public.script_scenes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  script_id uuid references public.scripts (id) on delete set null,
  scene_number text not null,
  sort_order integer not null,
  slugline text not null,
  int_ext text not null default 'UNKNOWN' check (
    int_ext in ('INT', 'EXT', 'INT/EXT', 'EST', 'UNKNOWN')
  ),
  location_name text,
  time_of_day text,
  act_label text,
  shoot_day text,
  characters text[] not null default '{}'::text[],
  page_eighths integer not null default 1 check (page_eighths >= 0),
  synopsis text,
  encrypted_body text,
  status text not null default 'drafted' check (
    status in ('drafted', 'breakdown_ready', 'scheduled', 'in_progress', 'wrapped', 'reshoot', 'omitted')
  ),
  wrapped_at timestamptz,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_script_scenes_project_sort
  on public.script_scenes (project_id, sort_order asc);

create index if not exists idx_script_scenes_project_status
  on public.script_scenes (project_id, status);

create unique index if not exists uq_script_scenes_one_in_progress_per_project
  on public.script_scenes (project_id)
  where status = 'in_progress';

drop trigger if exists trg_script_scenes_set_updated_at on public.script_scenes;
create trigger trg_script_scenes_set_updated_at
  before update on public.script_scenes
  for each row
  execute function public.set_updated_at();

-- 4. Director's Notes & Shot List table
create table if not exists public.scene_director_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  scene_id uuid not null references public.script_scenes (id) on delete cascade,
  shot_number text,
  shot_type text check (
    shot_type is null or shot_type in ('Wide', 'Medium', 'Close-Up', 'Tracking', 'Handheld', 'Drone', 'Insert', 'Note')
  ),
  lens_notes text,
  encrypted_note text not null,
  is_completed boolean not null default false,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_scene_director_notes_project_scene
  on public.scene_director_notes (project_id, scene_id, created_at asc);

-- 5. Script Audit Logs (append-only)
create table if not exists public.script_audit_logs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid references auth.users (id),
  action text not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_script_audit_logs_project_created
  on public.script_audit_logs (project_id, created_at desc);

do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'prevent_audit_mutation'
  ) then
    drop trigger if exists trg_script_audit_logs_immutable on public.script_audit_logs;
    create trigger trg_script_audit_logs_immutable
      before update or delete on public.script_audit_logs
      for each row
      execute function public.prevent_audit_mutation();
  end if;
end $$;

-- 6. RBAC Helper Functions (cast role::text to safely handle newly added enum values)
create or replace function public.can_manage_scripts(
  p_project_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_project_owner(p_project_id, p_user_id)
     or exists (
       select 1
       from public.project_members pm
       where pm.project_id = p_project_id
         and pm.user_id = p_user_id
         and pm.status = 'active'
         and pm.role::text in ('executive_producer', 'director', 'writer')
     );
$$;

create or replace function public.can_update_working_scene(
  p_project_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_project_owner(p_project_id, p_user_id)
     or exists (
       select 1
       from public.project_members pm
       where pm.project_id = p_project_id
         and pm.user_id = p_user_id
         and pm.status = 'active'
         and pm.role::text in ('executive_producer', 'director', 'first_ad')
     );
$$;

create or replace function public.can_manage_director_notes(
  p_project_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_project_owner(p_project_id, p_user_id)
     or exists (
       select 1
       from public.project_members pm
       where pm.project_id = p_project_id
         and pm.user_id = p_user_id
         and pm.status = 'active'
         and pm.role::text in ('executive_producer', 'director', 'first_ad', 'dop')
     );
$$;

-- 7. Strict Row-Level Security Policies
alter table public.scripts enable row level security;
alter table public.scripts force row level security;

alter table public.script_scenes enable row level security;
alter table public.script_scenes force row level security;

alter table public.scene_director_notes enable row level security;
alter table public.scene_director_notes force row level security;

alter table public.script_audit_logs enable row level security;
alter table public.script_audit_logs force row level security;

-- scripts policies
drop policy if exists scripts_select_project_member on public.scripts;
create policy scripts_select_project_member
  on public.scripts
  for select
  to authenticated
  using (public.is_project_member(project_id));

drop policy if exists scripts_insert_authorized on public.scripts;
create policy scripts_insert_authorized
  on public.scripts
  for insert
  to authenticated
  with check (public.can_manage_scripts(project_id));

drop policy if exists scripts_update_authorized on public.scripts;
create policy scripts_update_authorized
  on public.scripts
  for update
  to authenticated
  using (public.can_manage_scripts(project_id))
  with check (public.can_manage_scripts(project_id));

drop policy if exists scripts_delete_authorized on public.scripts;
create policy scripts_delete_authorized
  on public.scripts
  for delete
  to authenticated
  using (public.can_manage_scripts(project_id));

-- script_scenes policies
drop policy if exists script_scenes_select_project_member on public.script_scenes;
create policy script_scenes_select_project_member
  on public.script_scenes
  for select
  to authenticated
  using (public.is_project_member(project_id));

drop policy if exists script_scenes_insert_authorized on public.script_scenes;
create policy script_scenes_insert_authorized
  on public.script_scenes
  for insert
  to authenticated
  with check (public.can_manage_scripts(project_id));

drop policy if exists script_scenes_update_authorized on public.script_scenes;
create policy script_scenes_update_authorized
  on public.script_scenes
  for update
  to authenticated
  using (
    public.can_manage_scripts(project_id)
    or public.can_update_working_scene(project_id)
  )
  with check (
    public.can_manage_scripts(project_id)
    or public.can_update_working_scene(project_id)
  );

drop policy if exists script_scenes_delete_authorized on public.script_scenes;
create policy script_scenes_delete_authorized
  on public.script_scenes
  for delete
  to authenticated
  using (public.can_manage_scripts(project_id));

-- scene_director_notes policies
drop policy if exists scene_director_notes_select_project_member on public.scene_director_notes;
create policy scene_director_notes_select_project_member
  on public.scene_director_notes
  for select
  to authenticated
  using (public.is_project_member(project_id));

drop policy if exists scene_director_notes_insert_authorized on public.scene_director_notes;
create policy scene_director_notes_insert_authorized
  on public.scene_director_notes
  for insert
  to authenticated
  with check (public.can_manage_director_notes(project_id));

drop policy if exists scene_director_notes_update_authorized on public.scene_director_notes;
create policy scene_director_notes_update_authorized
  on public.scene_director_notes
  for update
  to authenticated
  using (public.can_manage_director_notes(project_id))
  with check (public.can_manage_director_notes(project_id));

drop policy if exists scene_director_notes_delete_authorized on public.scene_director_notes;
create policy scene_director_notes_delete_authorized
  on public.scene_director_notes
  for delete
  to authenticated
  using (public.can_manage_director_notes(project_id));

-- script_audit_logs policies
drop policy if exists script_audit_logs_select_authorized on public.script_audit_logs;
create policy script_audit_logs_select_authorized
  on public.script_audit_logs
  for select
  to authenticated
  using (
    public.can_manage_scripts(project_id)
    or public.can_update_working_scene(project_id)
  );

revoke all on public.scripts, public.script_scenes, public.scene_director_notes, public.script_audit_logs from anon;
grant select on public.scripts, public.script_scenes, public.scene_director_notes, public.script_audit_logs to authenticated;

-- 8. Atomic Transaction RPCs (invoked only by backend service_role)
create or replace function public.activate_project_script(
  p_project_id uuid,
  p_script_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform 1 from public.scripts where project_id = p_project_id for update;

  update public.scripts
  set is_active = false
  where project_id = p_project_id
    and is_active = true
    and id <> p_script_id;

  update public.scripts
  set is_active = true
  where project_id = p_project_id
    and id = p_script_id;
end;
$$;

create or replace function public.set_script_scene_status(
  p_project_id uuid,
  p_scene_id uuid,
  p_status text,
  p_user_id uuid,
  p_demote_status text default 'wrapped'
)
returns table (
  updated_scene_id uuid,
  demoted_scene_id uuid,
  demoted_previous_status text,
  target_previous_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_demote text := case when p_demote_status in ('wrapped', 'scheduled') then p_demote_status else 'wrapped' end;
  v_demoted_id uuid := null;
  v_demoted_prev text := null;
  v_target_prev text := null;
begin
  if p_status not in ('drafted', 'breakdown_ready', 'scheduled', 'in_progress', 'wrapped', 'reshoot', 'omitted') then
    raise exception 'Invalid scene status: %', p_status using errcode = '22023';
  end if;

  perform 1
  from public.script_scenes
  where project_id = p_project_id
  for update;

  select s.status
    into v_target_prev
  from public.script_scenes s
  where s.id = p_scene_id
    and s.project_id = p_project_id;

  if v_target_prev is null then
    raise exception 'Scene not found.' using errcode = 'P0002';
  end if;

  if p_status = 'in_progress' then
    select s.id, s.status
      into v_demoted_id, v_demoted_prev
    from public.script_scenes s
    where s.project_id = p_project_id
      and s.status = 'in_progress'
      and s.id <> p_scene_id
    limit 1;

    if v_demoted_id is not null then
      update public.script_scenes
      set status = v_demote,
          wrapped_at = case when v_demote = 'wrapped' then coalesce(wrapped_at, v_now) else null end,
          updated_by = p_user_id,
          updated_at = v_now
      where id = v_demoted_id
        and project_id = p_project_id;
    end if;
  end if;

  update public.script_scenes
  set status = p_status,
      wrapped_at = case
        when p_status = 'wrapped' then coalesce(wrapped_at, v_now)
        else null
      end,
      updated_by = p_user_id,
      updated_at = v_now
  where id = p_scene_id
    and project_id = p_project_id;

  return query select p_scene_id, v_demoted_id, v_demoted_prev, v_target_prev;
end;
$$;

create or replace function public.advance_working_scene(
  p_project_id uuid,
  p_user_id uuid,
  p_next_scene_id uuid default null
)
returns table (
  wrapped_scene_id uuid,
  next_scene_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_current_id uuid := null;
  v_current_sort integer := -1;
  v_next_id uuid := null;
begin
  perform 1
  from public.script_scenes
  where project_id = p_project_id
  for update;

  select s.id, s.sort_order
    into v_current_id, v_current_sort
  from public.script_scenes s
  where s.project_id = p_project_id
    and s.status = 'in_progress'
  limit 1;

  if v_current_id is not null then
    update public.script_scenes
    set status = 'wrapped',
        wrapped_at = v_now,
        updated_by = p_user_id,
        updated_at = v_now
    where id = v_current_id
      and project_id = p_project_id;
  end if;

  if p_next_scene_id is not null then
    select s.id
      into v_next_id
    from public.script_scenes s
    where s.project_id = p_project_id
      and s.id = p_next_scene_id
      and s.id <> coalesce(v_current_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and s.status <> 'omitted';
  else
    select s.id
      into v_next_id
    from public.script_scenes s
    where s.project_id = p_project_id
      and s.id <> coalesce(v_current_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and s.status not in ('wrapped', 'omitted')
      and s.sort_order > v_current_sort
    order by s.sort_order asc
    limit 1;

    if v_next_id is null then
      select s.id
        into v_next_id
      from public.script_scenes s
      where s.project_id = p_project_id
        and s.id <> coalesce(v_current_id, '00000000-0000-0000-0000-000000000000'::uuid)
        and s.status not in ('wrapped', 'omitted')
      order by s.sort_order asc
      limit 1;
    end if;
  end if;

  if v_next_id is not null then
    update public.script_scenes
    set status = 'in_progress',
        wrapped_at = null,
        updated_by = p_user_id,
        updated_at = v_now
    where id = v_next_id
      and project_id = p_project_id;
  end if;

  return query select v_current_id, v_next_id;
end;
$$;

revoke all on function public.activate_project_script(uuid, uuid) from public, anon, authenticated;
grant execute on function public.activate_project_script(uuid, uuid) to service_role;

revoke all on function public.set_script_scene_status(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.set_script_scene_status(uuid, uuid, text, uuid, text) to service_role;

revoke all on function public.advance_working_scene(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.advance_working_scene(uuid, uuid, uuid) to service_role;

-- 9. Cross-Department Global Scene Sync Foreign Keys (nullable, ON DELETE SET NULL)
alter table if exists public.continuity_logs
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null;
create index if not exists idx_continuity_logs_scene_id
  on public.continuity_logs (project_id, scene_id) where scene_id is not null;

alter table if exists public.costumes
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null;
create index if not exists idx_costumes_scene_id
  on public.costumes (project_id, scene_id) where scene_id is not null;

alter table if exists public.locations
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_locations_scene_id
  on public.locations (project_id, scene_id) where scene_id is not null;

alter table if exists public.trips
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_trips_scene_id
  on public.trips (project_id, scene_id) where scene_id is not null;

alter table if exists public.call_sheets
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_call_sheets_scene_id
  on public.call_sheets (project_id, scene_id) where scene_id is not null;

alter table if exists public.actor_looks
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_actor_looks_scene_id
  on public.actor_looks (project_id, scene_id) where scene_id is not null;

alter table if exists public.art_expenses
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_art_expenses_scene_id
  on public.art_expenses (project_id, scene_id) where scene_id is not null;

alter table if exists public.set_construction
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_set_construction_scene_id
  on public.set_construction (project_id, scene_id) where scene_id is not null;

alter table if exists public.expenses
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_expenses_scene_id
  on public.expenses (project_id, scene_id) where scene_id is not null;

alter table if exists public.camera_requests
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_camera_requests_scene_id
  on public.camera_requests (project_id, scene_id) where scene_id is not null;

alter table if exists public.camera_wishlist
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_label text;
create index if not exists idx_camera_wishlist_scene_id
  on public.camera_wishlist (project_id, scene_id) where scene_id is not null;
