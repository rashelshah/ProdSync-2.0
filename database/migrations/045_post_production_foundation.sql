-- 045_post_production_foundation.sql
-- Post Production Phase 1: post roles, episodes/reels, vendor onboarding, audit trail and discrepancy flags.
-- Run after 044, and before deploying the matching backend. Safe to run more than once.

-- 1. The browser only uses Supabase for sign-in; every read goes through the backend (service role).
--    Until now a signed-in member could still read rows such as projects.budget and script_scenes with the
--    public key. Post Production brings outside vendors in as members, so direct reads are closed entirely.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- 2. People who are on the project only for Post Production. This role opens nothing by itself:
--    what they can do follows from post_role (backend/src/utils/postRoles.ts).
--    The new value cannot be used as an enum literal until this script commits.
alter type public.project_member_role add value if not exists 'post_member';

-- 3. Vendors reuse the project's vendor ledger. post_vendor_type is set while a vendor works on post.
alter table public.project_vendors
  add column if not exists post_vendor_type text;

alter table public.project_members
  add column if not exists post_role text,
  add column if not exists vendor_id uuid references public.project_vendors (id) on delete restrict;

create index if not exists idx_project_members_vendor
  on public.project_members (vendor_id)
  where vendor_id is not null;

-- A vendor role always belongs to a vendor, and nobody else does. Vendor role keys end in _vendor.
alter table public.project_members drop constraint if exists project_members_vendor_role_check;
alter table public.project_members add constraint project_members_vendor_role_check
  check (coalesce(post_role like '%\_vendor', false) = (vendor_id is not null));

-- One private link per person: it fixes the role (and vendor), works once and expires.
-- Only a hash of the link's token is kept, so reading this table does not let anyone in.
create table if not exists public.post_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  token_hash text not null unique,
  post_role text not null,
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid references public.users (id) on delete set null,
  used_at timestamptz,
  constraint post_invites_vendor_role_check check ((post_role like '%\_vendor') = (vendor_id is not null))
);

create index if not exists idx_post_invites_project
  on public.post_invites (project_id, created_at desc);

-- 4. Episodes (series) and reels (films), with the three milestones executives sign off.
create table if not exists public.post_units (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind text not null check (kind in ('episode', 'reel')),
  number integer not null check (number between 1 and 999),
  title text not null default '',
  picture_lock_date date,
  finishing_date date,
  delivery_date date,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint post_units_dates_in_order check (
    (picture_lock_date is null or finishing_date is null or picture_lock_date <= finishing_date)
    and (finishing_date is null or delivery_date is null or finishing_date <= delivery_date)
    and (picture_lock_date is null or delivery_date is null or picture_lock_date <= delivery_date)
  )
);

create unique index if not exists uq_post_units_number
  on public.post_units (project_id, kind, number)
  where deleted_at is null;

drop trigger if exists trg_post_units_set_updated_at on public.post_units;
create trigger trg_post_units_set_updated_at
  before update on public.post_units
  for each row execute function public.set_updated_at();

-- 5. Audit trail. The person's name and role are copied in, so an entry reads the same after they leave,
--    and there is no foreign key to users that would have to change an entry later.
create table if not exists public.post_audit_logs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  actor_id uuid,
  actor_name text not null,
  actor_role text not null,
  area text not null check (area in ('setup', 'media', 'pipeline', 'deliverables', 'legal', 'finance', 'overheads', 'audit')),
  department text,
  action text not null,
  entity text not null,
  entity_id uuid,
  entity_label text not null default '',
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists idx_post_audit_logs_project_created
  on public.post_audit_logs (project_id, created_at desc, id);

drop trigger if exists trg_post_audit_logs_immutable on public.post_audit_logs;
create trigger trg_post_audit_logs_immutable
  before update or delete on public.post_audit_logs
  for each row execute function public.prevent_audit_mutation();

drop trigger if exists trg_post_audit_logs_no_truncate on public.post_audit_logs;
create trigger trg_post_audit_logs_no_truncate
  before truncate on public.post_audit_logs
  for each statement execute function public.prevent_audit_mutation();

-- 6. Discrepancies an auditor raises and an admin resolves.
create table if not exists public.post_flags (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  area text not null check (area in ('setup', 'media', 'pipeline', 'deliverables', 'legal', 'finance', 'overheads', 'audit')),
  audit_log_id uuid references public.post_audit_logs (id) on delete restrict,
  note text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  raised_by uuid references public.users (id) on delete set null,
  raised_by_name text not null,
  resolution_note text,
  resolved_by uuid references public.users (id) on delete set null,
  resolved_by_name text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_post_flags_project_status
  on public.post_flags (project_id, status, created_at desc);

-- Row protection on with no policy: only the backend can use these tables.
alter table public.post_invites enable row level security;
alter table public.post_units enable row level security;
alter table public.post_audit_logs enable row level security;
alter table public.post_flags enable row level security;
revoke all on public.post_invites, public.post_units, public.post_audit_logs, public.post_flags from anon, authenticated;

notify pgrst, 'reload schema';
