-- Migration 028: roles exist only per project (project_members.role). There is no account role.
--
-- users.role and users.department are left in place but no longer drive anything.

-- Offered by the app since launch but missing from the enum, so joining as one failed.
-- The new value cannot be used as an enum literal until this script commits (hence role::text below).
alter type public.project_member_role add value if not exists 'production_coordinator';

-- Approving a join request used to overwrite the requester's account-wide role. It now only
-- creates the membership.
create or replace function public.apply_join_request_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = old.status then
    return new;
  end if;

  if new.status in ('approved', 'rejected') and new.reviewed_at is null then
    new.reviewed_at := timezone('utc', now());
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    insert into public.project_members (
      user_id,
      project_id,
      role,
      access_role,
      department,
      permissions,
      approved_at,
      approved_by
    )
    values (
      new.user_id,
      new.project_id,
      new.role_requested,
      new.access_role_requested,
      new.department,
      case
        when new.access_role_requested in ('EP', 'LINE_PRODUCER') then '["project:*","budget:approve","member:approve"]'::jsonb
        else '["project:read","request:create"]'::jsonb
      end,
      coalesce(new.reviewed_at, timezone('utc', now())),
      new.reviewed_by
    )
    on conflict (user_id, project_id) do update
      set role        = excluded.role,
          access_role = excluded.access_role,
          department  = excluded.department,
          status      = 'active',
          approved_at = excluded.approved_at,
          approved_by = excluded.approved_by,
          updated_at  = timezone('utc', now());
  end if;

  return new;
end;
$$;

-- A project's creator is its Executive Producer, whatever they are on other projects.
create or replace function public.ensure_project_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.project_members (
    user_id,
    project_id,
    role,
    access_role,
    department,
    permissions,
    is_owner,
    approved_at,
    approved_by
  )
  values (
    new.owner_id,
    new.id,
    'executive_producer',
    'EP',
    'production',
    '["project:*","budget:approve","member:approve"]'::jsonb,
    true,
    timezone('utc', now()),
    new.owner_id
  )
  on conflict (user_id, project_id) do update
    set role = excluded.role,
        access_role = excluded.access_role,
        department = excluded.department,
        is_owner = true,
        permissions = excluded.permissions,
        status = 'active',
        approved_at = timezone('utc', now()),
        approved_by = new.owner_id,
        updated_at = timezone('utc', now());

  insert into public.project_settings (project_id, base_location, ot_rules_label)
  values (new.id, new.location, 'Standard OT with producer approval')
  on conflict (project_id) do nothing;

  insert into public.project_departments (project_id, department, enabled)
  values
    (new.id, 'production', true),
    (new.id, 'camera', true),
    (new.id, 'art', false),
    (new.id, 'transport', false),
    (new.id, 'wardrobe', false),
    (new.id, 'post', false)
  on conflict (project_id, department) do nothing;

  return new;
end;
$$;

create or replace function public.get_user_department(
  p_project_id uuid,
  p_user_id uuid default auth.uid()
)
returns public.department_code
language sql
stable
security definer
set search_path = public
as $$
  select pm.department
  from public.project_members pm
  where pm.project_id = p_project_id
    and pm.user_id = p_user_id
    and pm.status = 'active'
  limit 1;
$$;

-- Anyone signed in may start a project; they become its producer.
drop policy if exists projects_insert_producer_only on public.projects;
drop policy if exists projects_insert_own on public.projects;
create policy projects_insert_own
on public.projects
for insert
with check (owner_id = auth.uid());

-- Repair existing rows. Owners first, then make access level and department agree with the role
-- (same table as backend/src/utils/projectRoles.ts).
update public.project_members pm
set role = 'executive_producer',
    is_owner = true,
    updated_at = timezone('utc', now())
from public.projects p
where p.id = pm.project_id
  and p.owner_id = pm.user_id
  and pm.role::text not in ('executive_producer', 'line_producer');

create temporary table project_role_map (role text primary key, access_role text, department text);
insert into project_role_map values
  ('executive_producer', 'EP', 'production'),
  ('line_producer', 'LINE_PRODUCER', 'production'),
  ('production_manager', 'SUPERVISOR', 'production'),
  ('first_ad', 'SUPERVISOR', 'production'),
  ('dop', 'HOD', 'camera'),
  ('first_ac', 'SUPERVISOR', 'camera'),
  ('camera_operator', 'CREW', 'camera'),
  ('data_wrangler', 'DATA_WRANGLER', 'camera'),
  ('art_director', 'HOD', 'art'),
  ('art_assistant', 'CREW', 'art'),
  ('transport_captain', 'HOD', 'transport'),
  ('driver', 'DRIVER', 'transport'),
  ('editor', 'HOD', 'post'),
  ('colorist', 'SUPERVISOR', 'post'),
  ('costume_supervisor', 'HOD', 'wardrobe'),
  ('wardrobe_stylist', 'CREW', 'wardrobe'),
  ('actor_coordinator', 'HOD', 'actors'),
  ('junior_artist_coordinator', 'CREW', 'actors'),
  ('crew_member', 'CREW', 'production');

update public.project_members pm
set access_role = m.access_role::public.user_role,
    department = m.department::public.department_code,
    updated_at = timezone('utc', now())
from project_role_map m
where pm.role::text = m.role
  and (pm.access_role::text, pm.department::text) is distinct from (m.access_role, m.department);

update public.project_join_requests r
set access_role_requested = m.access_role::public.user_role,
    department = m.department::public.department_code
from project_role_map m
where r.status = 'pending'
  and r.role_requested::text = m.role
  and (r.access_role_requested::text, r.department::text) is distinct from (m.access_role, m.department);

drop table project_role_map;
