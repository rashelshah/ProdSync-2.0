-- 046_post_media_pipeline.sql
-- Post Production Phase 2: camera reports, shuttle drive custody, checksums, SAN storage, and the
-- Editorial / VFX / DI / Sound pipeline.
-- Run after 045, and before deploying the matching backend. Safe to run more than once.

-- 1. SAN volumes. Every reading is also kept in post_audit_logs.
create table if not exists public.post_storages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  capacity_tb numeric(10, 2) not null check (capacity_tb > 0),
  used_tb numeric(10, 2) not null default 0 check (used_tb >= 0),
  read_at timestamptz not null default now(),
  read_by_name text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint post_storages_used_fits check (used_tb <= capacity_tb)
);

create unique index if not exists uq_post_storages_name
  on public.post_storages (project_id, lower(name))
  where deleted_at is null;

-- 2. Shuttle drives. Who has a drive is not stored here: it is the last line of its custody log.
create table if not exists public.post_drives (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  label text not null,
  serial text not null default '',
  capacity_tb numeric(10, 2) check (capacity_tb > 0),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_post_drives_label
  on public.post_drives (project_id, lower(label));

-- Custody log. number counts up per drive and is unique, so two people can never both log "the next" handover.
-- Names are copied in, so a line reads the same after someone leaves.
create table if not exists public.post_drive_moves (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  drive_id uuid not null references public.post_drives (id) on delete restrict,
  number integer not null check (number > 0),
  kind text not null check (kind in ('handover', 'received', 'missing', 'retired')),
  from_name text,
  to_user_id uuid,
  to_vendor_id uuid references public.project_vendors (id) on delete restrict,
  to_name text not null,
  -- False until the person it was handed to confirms they have it.
  confirmed boolean not null,
  location text not null default '',
  condition text not null default 'good' check (condition in ('good', 'damaged')),
  note text not null default '',
  logged_by uuid,
  logged_by_name text not null,
  created_at timestamptz not null default now(),
  constraint post_drive_moves_one_holder check (to_user_id is null or to_vendor_id is null),
  constraint uq_post_drive_moves_number unique (drive_id, number)
);

create index if not exists idx_post_drive_moves_project
  on public.post_drive_moves (project_id, drive_id, number desc);

create or replace view public.post_drive_custody
with (security_invoker = true) as
  select distinct on (drive_id) *
  from public.post_drive_moves
  order by drive_id, number desc;

-- 3. Camera reports: one line per card or roll that came off a camera.
create table if not exists public.post_rolls (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  roll text not null,
  shoot_date date not null,
  camera text not null default '',
  scenes text not null default '',
  clip_count integer check (clip_count >= 0),
  size_gb numeric(12, 2) check (size_gb >= 0),
  notes text not null default '',
  drive_id uuid references public.post_drives (id) on delete restrict,
  proxy_status text not null default 'not_started' check (proxy_status in ('not_started', 'in_progress', 'done', 'failed')),
  created_by uuid references public.users (id) on delete set null,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists uq_post_rolls_roll
  on public.post_rolls (project_id, lower(roll))
  where deleted_at is null;

create index if not exists idx_post_rolls_drive
  on public.post_rolls (drive_id)
  where deleted_at is null;

drop trigger if exists trg_post_rolls_set_updated_at on public.post_rolls;
create trigger trg_post_rolls_set_updated_at
  before update on public.post_rolls
  for each row execute function public.set_updated_at();

-- Every checksum ever logged: the one taken on set, then each copy on the SAN and on LTO tape.
-- matched is what the server found when it compared the copy with the set's checksum.
create table if not exists public.post_roll_checks (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  project_id uuid not null references public.projects (id) on delete restrict,
  roll_id uuid not null references public.post_rolls (id) on delete restrict,
  target text not null check (target in ('set', 'san', 'lto')),
  copy_label text not null default '',
  algorithm text not null check (algorithm in ('xxh64', 'xxh128', 'md5', 'sha1', 'sha256')),
  checksum text not null,
  matched boolean,
  logged_by uuid,
  logged_by_name text not null,
  created_at timestamptz not null default now(),
  constraint post_roll_checks_matched check ((target = 'set') = (matched is null))
);

create index if not exists idx_post_roll_checks_latest
  on public.post_roll_checks (project_id, roll_id, target, seq desc);

create or replace view public.post_roll_checks_latest
with (security_invoker = true) as
  select distinct on (roll_id, target) *
  from public.post_roll_checks
  order by roll_id, target, seq desc;

-- 4. Pipeline. Department and stage follow from kind (backend/src/modules/post/post.pipeline.routes.ts).
create table if not exists public.post_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind text not null,
  code text not null,
  title text not null default '',
  brief text not null default '',
  unit_id uuid references public.post_units (id) on delete restrict,
  -- Replacing a script deletes its scenes, so the number is kept beside the link.
  scene_id uuid references public.script_scenes (id) on delete set null,
  scene_number text,
  status text not null default 'not_started' check (
    status in ('not_started', 'in_progress', 'in_review', 'changes_requested', 'approved', 'on_hold', 'omitted')
  ),
  version integer not null default 0 check (version >= 0),
  assignee_id uuid references public.users (id) on delete set null,
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  due_date date,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_tasks_one_owner check (assignee_id is null or vendor_id is null)
);

create unique index if not exists uq_post_tasks_code
  on public.post_tasks (project_id, lower(code));

create index if not exists idx_post_tasks_vendor
  on public.post_tasks (vendor_id)
  where vendor_id is not null;

create index if not exists idx_post_tasks_unit on public.post_tasks (unit_id);
create index if not exists idx_post_tasks_scene on public.post_tasks (scene_id);

drop trigger if exists trg_post_tasks_set_updated_at on public.post_tasks;
create trigger trg_post_tasks_set_updated_at
  before update on public.post_tasks
  for each row execute function public.set_updated_at();

-- A shot's timeline: notes, versions and status changes. vendor_id is the vendor who had the shot at that moment,
-- so when a shot moves from one vendor to another, neither sees the other's part.
create table if not exists public.post_task_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  project_id uuid not null references public.projects (id) on delete restrict,
  task_id uuid not null references public.post_tasks (id) on delete restrict,
  kind text not null check (kind in ('note', 'version', 'status')),
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  internal boolean not null default false,
  body text not null default '',
  version integer check (version > 0),
  link text,
  checksum text,
  from_status text,
  to_status text,
  author_id uuid,
  author_name text not null,
  author_role text not null,
  created_at timestamptz not null default now(),
  constraint post_task_events_version check ((kind = 'version') = (version is not null)),
  constraint uq_post_task_events_version unique (task_id, version)
);

create index if not exists idx_post_task_events_task
  on public.post_task_events (task_id, seq desc);

-- 5. Custody, checksums and timelines can be added to, never changed.
do $$
declare
  t text;
begin
  foreach t in array array['post_drive_moves', 'post_roll_checks', 'post_task_events'] loop
    execute format('drop trigger if exists trg_%s_immutable on public.%I', t, t);
    execute format('create trigger trg_%s_immutable before update or delete on public.%I for each row execute function public.prevent_audit_mutation()', t, t);
    execute format('drop trigger if exists trg_%s_no_truncate on public.%I', t, t);
    execute format('create trigger trg_%s_no_truncate before truncate on public.%I for each statement execute function public.prevent_audit_mutation()', t, t);
  end loop;

  -- Row protection on with no policy: only the backend can use these tables.
  foreach t in array array['post_storages', 'post_drives', 'post_drive_moves', 'post_rolls', 'post_roll_checks', 'post_tasks', 'post_task_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

revoke all on public.post_drive_custody, public.post_roll_checks_latest from anon, authenticated;

notify pgrst, 'reload schema';
