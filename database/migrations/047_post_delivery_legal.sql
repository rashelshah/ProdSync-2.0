-- 047_post_delivery_legal.sql
-- Post Production Phase 3: deliverables, QC, executive sign-off, clearances and music cue sheets.
-- Run after 046, and before deploying the matching backend. Safe to run more than once.

-- 1. The delivery checklist. What each kind and status means is in backend/src/utils/postDelivery.ts.
create table if not exists public.post_deliverables (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  unit_id uuid not null references public.post_units (id) on delete restrict,
  kind text not null,
  name text not null,
  spec text not null default '',
  due_date date,
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  status text not null default 'waiting' check (status in ('waiting', 'uploaded', 'in_qc', 'changes', 'passed')),
  version integer not null default 0 check (version >= 0),
  -- Whoever uploaded or submitted this version may not pass it.
  uploaded_by uuid references public.users (id) on delete set null,
  submitted_by uuid references public.users (id) on delete set null,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists uq_post_deliverables_name
  on public.post_deliverables (unit_id, lower(name))
  where deleted_at is null;

create index if not exists idx_post_deliverables_project
  on public.post_deliverables (project_id)
  where deleted_at is null;

drop trigger if exists trg_post_deliverables_set_updated_at on public.post_deliverables;
create trigger trg_post_deliverables_set_updated_at
  before update on public.post_deliverables
  for each row execute function public.set_updated_at();

-- Versions and QC decisions. vendor_id is the vendor who had the item at that moment.
create table if not exists public.post_deliverable_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  project_id uuid not null references public.projects (id) on delete restrict,
  deliverable_id uuid not null references public.post_deliverables (id) on delete restrict,
  kind text not null check (kind in ('version', 'submitted', 'passed', 'rejected', 'reopened')),
  version integer not null check (version > 0),
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  body text not null default '',
  link text,
  checksum text,
  author_id uuid,
  author_name text not null,
  author_role text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_post_deliverable_events_version
  on public.post_deliverable_events (deliverable_id, version)
  where kind = 'version';

create index if not exists idx_post_deliverable_events_item
  on public.post_deliverable_events (deliverable_id, seq desc);

-- 2. QC issues, by timecode.
create table if not exists public.post_qc_issues (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  project_id uuid not null references public.projects (id) on delete restrict,
  deliverable_id uuid not null references public.post_deliverables (id) on delete restrict,
  version integer not null check (version > 0),
  timecode text not null check (timecode ~ '^\d{2}:[0-5]\d:[0-5]\d([:;]\d{2})?$'),
  severity text not null check (severity in ('critical', 'major', 'minor')),
  note text not null,
  logged_by uuid,
  logged_by_name text not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by_name text,
  closed_version integer,
  close_note text not null default '',
  constraint post_qc_issues_closed check ((closed_at is null) = (closed_by_name is null))
);

create index if not exists idx_post_qc_issues_open
  on public.post_qc_issues (project_id, deliverable_id)
  where closed_at is null;

-- The rules that must hold even when two people act at the same moment.
-- An issue can only be logged against the version QC is looking at. Locking the item makes a pass wait for it, and the
-- other way round. Afterwards an issue can only be closed, once: what was found is never rewritten.
create or replace function public.guard_post_qc_issue()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.post_deliverables
      where id = new.deliverable_id and project_id = new.project_id
        and status = 'in_qc' and version = new.version and deleted_at is null
      for update;
    if not found then
      raise exception 'This version is no longer with QC.' using errcode = 'PT409';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and old.closed_at is null and new.closed_at is not null
     and (to_jsonb(new) - array['closed_at', 'closed_by_name', 'closed_version', 'close_note'])
       = (to_jsonb(old) - array['closed_at', 'closed_by_name', 'closed_version', 'close_note']) then
    return new;
  end if;
  raise exception 'QC issues can only be closed, not changed or deleted.';
end;
$$;

drop trigger if exists trg_post_qc_issues_guard on public.post_qc_issues;
create trigger trg_post_qc_issues_guard
  before insert or update or delete on public.post_qc_issues
  for each row execute function public.guard_post_qc_issue();

create or replace function public.guard_post_deliverable_pass()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1 from public.post_qc_issues
    where deliverable_id = new.id and closed_at is null and severity in ('critical', 'major')
  ) then
    raise exception 'Critical and Major issues are still open.' using errcode = 'PT409';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_post_deliverables_pass on public.post_deliverables;
create trigger trg_post_deliverables_pass
  before update of status on public.post_deliverables
  for each row when (new.status = 'passed' and old.status is distinct from 'passed')
  execute function public.guard_post_deliverable_pass();

-- 3. Executive sign-off. state is a fingerprint of the exact versions that were signed: once any of them changes, the
-- sign-off no longer counts and has to be given again. network marks an OTT executive's, which is kept beside the
-- production's own and does not replace it.
create table if not exists public.post_sign_offs (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  project_id uuid not null references public.projects (id) on delete restrict,
  unit_id uuid not null references public.post_units (id) on delete restrict,
  milestone text not null check (milestone in ('picture_lock', 'finishing', 'final_delivery')),
  decision text not null check (decision in ('approved', 'declined')),
  network boolean not null,
  state text not null,
  note text not null default '',
  author_id uuid,
  author_name text not null,
  author_role text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_post_sign_offs_unit
  on public.post_sign_offs (project_id, unit_id, seq desc);

-- 4. Clearances. Without a unit, one covers the whole project.
create table if not exists public.post_clearances (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  unit_id uuid references public.post_units (id) on delete restrict,
  kind text not null,
  title text not null,
  licensor text not null default '',
  usage text not null default '',
  expires_on date,
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  status text not null default 'needed' check (status in ('needed', 'submitted', 'cleared', 'rejected')),
  version integer not null default 0 check (version >= 0),
  submitted_by uuid references public.users (id) on delete set null,
  decided_by_name text,
  decided_at timestamptz,
  decision_note text not null default '',
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_post_clearances_project
  on public.post_clearances (project_id)
  where deleted_at is null;

drop trigger if exists trg_post_clearances_set_updated_at on public.post_clearances;
create trigger trg_post_clearances_set_updated_at
  before update on public.post_clearances
  for each row execute function public.set_updated_at();

-- Licence documents. The files themselves are in the private storage bucket. vendor_id is set when a vendor uploaded it.
create table if not exists public.post_clearance_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  clearance_id uuid not null references public.post_clearances (id) on delete cascade,
  name text not null,
  storage_path text not null,
  size_bytes bigint not null,
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  uploaded_by uuid references public.users (id) on delete set null,
  uploaded_by_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_post_clearance_files_clearance
  on public.post_clearance_files (project_id, clearance_id);

-- Documents are fixed while S&P has the clearance and after it is granted. An upload can take a while, so this is checked
-- as the document lands and not only when the upload starts.
create or replace function public.guard_post_clearance_file()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  item public.post_clearance_files := case when tg_op = 'DELETE' then old else new end;
begin
  perform 1 from public.post_clearances where id = item.clearance_id for share;
  -- Deleting a whole project takes everything with it.
  if exists (
    select 1 from public.post_clearances c join public.projects p on p.id = c.project_id
    where c.id = item.clearance_id and (c.status not in ('needed', 'rejected') or c.deleted_at is not null)
  ) then
    raise exception 'This is with S&P or already cleared. Reopen it first.' using errcode = 'PT409';
  end if;
  return item;
end;
$$;

drop trigger if exists trg_post_clearance_files_guard on public.post_clearance_files;
create trigger trg_post_clearance_files_guard
  before insert or update or delete on public.post_clearance_files
  for each row execute function public.guard_post_clearance_file();

-- 5. Music cue sheets. Times are HH:MM:SS, so they also sort as text.
create table if not exists public.post_cues (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  unit_id uuid not null references public.post_units (id) on delete restrict,
  starts_at text not null check (starts_at ~ '^\d{2}:[0-5]\d:[0-5]\d$'),
  ends_at text not null check (ends_at ~ '^\d{2}:[0-5]\d:[0-5]\d$'),
  title text not null,
  composer text not null default '',
  publisher text not null default '',
  usage text not null,
  clearance_id uuid references public.post_clearances (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint post_cues_order check (ends_at collate "C" > starts_at collate "C")
);

create index if not exists idx_post_cues_unit
  on public.post_cues (project_id, unit_id, starts_at);

-- 6. Decisions and sign-offs can be added to, never changed. Only the backend can use any of these tables.
do $$
declare
  t text;
begin
  foreach t in array array['post_deliverable_events', 'post_sign_offs'] loop
    execute format('drop trigger if exists trg_%s_immutable on public.%I', t, t);
    execute format('create trigger trg_%s_immutable before update or delete on public.%I for each row execute function public.prevent_audit_mutation()', t, t);
  end loop;

  foreach t in array array['post_deliverable_events', 'post_sign_offs', 'post_qc_issues'] loop
    execute format('drop trigger if exists trg_%s_no_truncate on public.%I', t, t);
    execute format('create trigger trg_%s_no_truncate before truncate on public.%I for each statement execute function public.prevent_audit_mutation()', t, t);
  end loop;

  foreach t in array array['post_deliverables', 'post_deliverable_events', 'post_qc_issues', 'post_sign_offs', 'post_clearances', 'post_clearance_files', 'post_cues'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
