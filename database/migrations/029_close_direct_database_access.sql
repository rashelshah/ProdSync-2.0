-- Migration 029: close ways around the API.
--
-- The browser only uses Supabase for sign-in. Every read and write of project data goes through the
-- backend, which uses the service role and ignores these rules. So tightening them cannot break the app;
-- it only closes direct access with the public key.

-- 1. Join requests: a requester could mark their own request approved, and the trigger below would then
--    make them a member with the role they asked for. Only managers may review, and the trigger enforces it too.
drop policy if exists project_join_requests_update_requester_or_manager on public.project_join_requests;
drop policy if exists project_join_requests_update_manager on public.project_join_requests;
create policy project_join_requests_update_manager
on public.project_join_requests
for update
using (public.can_manage_project(project_id))
with check (public.can_manage_project(project_id));

drop policy if exists project_join_requests_insert_requester on public.project_join_requests;
create policy project_join_requests_insert_requester
on public.project_join_requests
for insert
with check (
  user_id = auth.uid()
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
  and not public.is_project_member(project_id)
);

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

  -- auth.uid() is null for the backend (service role) and for SQL run by an admin.
  if auth.uid() is not null and not public.can_manage_project(new.project_id) then
    raise exception 'Only project managers can review join requests.' using errcode = '42501';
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

-- 2. Money requests: the person who asked could also approve it. People may still read their own
--    requests; only managers (and transport leads, for fuel) may change them.
drop policy if exists approvals_insert_scoped on public.approvals;
create policy approvals_insert_scoped
on public.approvals
for insert
with check (
  requested_by = auth.uid()
  and public.is_project_member(project_id)
  and status = 'pending'
  and approved_by is null
);

drop policy if exists approvals_update_scoped on public.approvals;
create policy approvals_update_scoped
on public.approvals
for update
using (public.can_approve(auth.uid(), project_id))
with check (public.can_approve(auth.uid(), project_id));

drop policy if exists expenses_manage_scoped on public.expenses;
drop policy if exists expenses_select_scoped on public.expenses;
drop policy if exists expenses_write_manager on public.expenses;
create policy expenses_select_scoped
on public.expenses
for select
using (
  public.can_manage_project(project_id)
  or requested_by = auth.uid()
  or public.can_access_department(project_id, department)
);
create policy expenses_write_manager
on public.expenses
for all
using (public.can_manage_project(project_id))
with check (public.can_manage_project(project_id));

drop policy if exists batta_requests_manage_scoped on public.batta_requests;
drop policy if exists batta_requests_select_scoped on public.batta_requests;
drop policy if exists batta_requests_write_manager on public.batta_requests;
create policy batta_requests_select_scoped
on public.batta_requests
for select
using (
  public.can_manage_project(project_id)
  or requested_by = auth.uid()
  or public.can_access_department(
    project_id,
    (select cm.department from public.crew_members cm where cm.id = batta_requests.crew_member_id)
  )
);
create policy batta_requests_write_manager
on public.batta_requests
for all
using (public.can_manage_project(project_id))
with check (public.can_manage_project(project_id));

drop policy if exists fuel_logs_manage_transport_scope on public.fuel_logs;
drop policy if exists fuel_logs_select_scoped on public.fuel_logs;
drop policy if exists fuel_logs_write_transport_lead on public.fuel_logs;
create policy fuel_logs_select_scoped
on public.fuel_logs
for select
using (
  public.can_manage_project(project_id)
  or public.can_access_department(project_id, 'transport')
  or logged_by = auth.uid()
);
create policy fuel_logs_write_transport_lead
on public.fuel_logs
for all
using (public.can_manage_project(project_id) or public.can_access_department(project_id, 'transport'))
with check (public.can_manage_project(project_id) or public.can_access_department(project_id, 'transport'));

-- 3. Tables that had no row protection at all. Protection on with no policy means only the backend can use them.
alter table if exists public.art_expenses enable row level security;
alter table if exists public.budget_allocations enable row level security;
alter table if exists public.budget_tracking enable row level security;
alter table if exists public.budgets enable row level security;
alter table if exists public.camera_requests enable row level security;
alter table if exists public.camera_wishlist enable row level security;
alter table if exists public.damage_reports enable row level security;
alter table if exists public.food_beverage_activity_logs enable row level security;
alter table if exists public.food_beverage_dietary_profiles enable row level security;
alter table if exists public.food_beverage_forecasts enable row level security;
alter table if exists public.food_beverage_invoices enable row level security;
alter table if exists public.food_beverage_meal_logs enable row level security;
alter table if exists public.food_beverage_variance_alerts enable row level security;
alter table if exists public.food_beverage_vendors enable row level security;
alter table if exists public.hotel_allocations enable row level security;
alter table if exists public.hotel_reminders enable row level security;
alter table if exists public.hotels enable row level security;
alter table if exists public.project_phase_history enable row level security;
alter table if exists public.project_planning_sections enable row level security;
alter table if exists public.report_alerts enable row level security;
alter table if exists public.set_construction enable row level security;
alter table if exists public.stay_logs enable row level security;

-- Row protection does not cover materialized views; these hold every project's spending.
revoke all on public.view_daily_burn_rate from anon, authenticated;
revoke all on public.view_ot_liability from anon, authenticated;
