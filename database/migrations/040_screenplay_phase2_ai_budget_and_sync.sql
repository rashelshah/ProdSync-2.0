-- 040_screenplay_phase2_ai_budget_and_sync.sql
-- Direction & Screenplay Phase 2:
--   - budget_rate_cards (project-scoped unit pricing for AI estimates)
--   - ai_budget_proposals (EP / Line Producer verification queue)
--   - script_scenes delta-tracking columns (content_hash, last_ai_analyzed_at)
--   - Multi-scene scene_ids UUID[] across cross-department tables (backward-compatible with scene_id)
--   - Strict RLS & RBAC helper functions

-- 1. Script Scenes Delta Tracking Columns
alter table if exists public.script_scenes
  add column if not exists content_hash text,
  add column if not exists last_ai_analyzed_at timestamptz;

create index if not exists idx_script_scenes_project_hash
  on public.script_scenes (project_id, content_hash)
  where content_hash is not null;

-- 2. Project Budget Rate Cards
create table if not exists public.budget_rate_cards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  department text not null check (
    department in (
      'Locations',
      'Wardrobe',
      'Transport',
      'Cast & Extras',
      'Props & Art',
      'Equipment & Grip',
      'VFX & Stunts'
    )
  ),
  item_key text not null,
  label text not null,
  unit_label text not null,
  currency text not null default 'INR' check (currency in ('INR', 'USD')),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (project_id, item_key)
);

create index if not exists idx_budget_rate_cards_project
  on public.budget_rate_cards (project_id, department, label);

drop trigger if exists trg_budget_rate_cards_set_updated_at on public.budget_rate_cards;
create trigger trg_budget_rate_cards_set_updated_at
  before update on public.budget_rate_cards
  for each row
  execute function public.set_updated_at();

-- 3. AI Budget Proposals (EP / Line Producer Verification Queue)
create table if not exists public.ai_budget_proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  script_id uuid references public.scripts (id) on delete set null,
  scene_ids uuid[] not null default '{}'::uuid[],
  department text not null check (
    department in (
      'Locations',
      'Wardrobe',
      'Transport',
      'Cast & Extras',
      'Props & Art',
      'Equipment & Grip',
      'VFX & Stunts'
    )
  ),
  item_name text not null,
  quantity numeric(10,2) not null default 1 check (quantity >= 0),
  unit_label text not null,
  unit_price numeric(12,2) not null check (unit_price >= 0),
  estimated_total numeric(14,2) generated always as (quantity * unit_price) stored,
  currency text not null default 'INR' check (currency in ('INR', 'USD', 'EUR')),
  ai_reasoning text,
  source_hash text,
  status text not null default 'pending_review' check (
    status in ('pending_review', 'approved', 'rejected')
  ),
  approved_budget_item_id uuid,
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_ai_budget_proposals_project_status
  on public.ai_budget_proposals (project_id, status, created_at desc);

create index if not exists idx_ai_budget_proposals_scene_ids
  on public.ai_budget_proposals using gin (scene_ids);

create index if not exists idx_ai_budget_proposals_source_hash
  on public.ai_budget_proposals (project_id, source_hash)
  where source_hash is not null;

-- 4. Multi-Scene Cross-Department Linking Columns (nullable/array backward-compatible)
do $$
declare
  tbl text;
  tbls text[] := array[
    'locations',
    'trips',
    'vehicles',
    'expenses',
    'costumes',
    'continuity_logs',
    'call_sheets',
    'actor_looks',
    'set_construction',
    'camera_requests',
    'camera_wishlist',
    'art_expenses'
  ];
begin
  foreach tbl in array tbls loop
    if to_regclass('public.' || tbl) is not null then
      execute format(
        'alter table public.%I add column if not exists scene_ids uuid[] not null default ''{}''::uuid[]',
        tbl
      );
      execute format(
        'create index if not exists %I on public.%I using gin (scene_ids)',
        'idx_' || tbl || '_scene_ids',
        tbl
      );
      if exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = tbl
          and column_name = 'scene_id'
      ) then
        execute format(
          'update public.%I set scene_ids = array[scene_id] where scene_id is not null and cardinality(scene_ids) = 0',
          tbl
        );
      end if;
    end if;
  end loop;
end $$;

-- 5. RBAC Helper Functions for Phase 2 AI Budget & Rate Cards
create or replace function public.can_trigger_screenplay_ai_budget(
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
         and pm.role::text in ('executive_producer', 'line_producer', 'director', 'EP', 'LINE_PRODUCER')
     );
$$;

create or replace function public.can_manage_project_budget_proposals(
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
         and pm.role::text in ('executive_producer', 'line_producer', 'EP', 'LINE_PRODUCER')
     );
$$;

-- 6. Strict RLS Policies
alter table public.budget_rate_cards enable row level security;
alter table public.ai_budget_proposals enable row level security;

drop policy if exists budget_rate_cards_select_project_member on public.budget_rate_cards;
create policy budget_rate_cards_select_project_member
  on public.budget_rate_cards
  for select
  to authenticated
  using (public.is_project_member(project_id));

drop policy if exists budget_rate_cards_insert_authorized on public.budget_rate_cards;
create policy budget_rate_cards_insert_authorized
  on public.budget_rate_cards
  for insert
  to authenticated
  with check (public.can_manage_project_budget_proposals(project_id));

drop policy if exists budget_rate_cards_update_authorized on public.budget_rate_cards;
create policy budget_rate_cards_update_authorized
  on public.budget_rate_cards
  for update
  to authenticated
  using (public.can_manage_project_budget_proposals(project_id))
  with check (public.can_manage_project_budget_proposals(project_id));

drop policy if exists budget_rate_cards_delete_authorized on public.budget_rate_cards;
create policy budget_rate_cards_delete_authorized
  on public.budget_rate_cards
  for delete
  to authenticated
  using (public.can_manage_project_budget_proposals(project_id));

drop policy if exists ai_budget_proposals_select_project_member on public.ai_budget_proposals;
create policy ai_budget_proposals_select_project_member
  on public.ai_budget_proposals
  for select
  to authenticated
  using (public.is_project_member(project_id));

drop policy if exists ai_budget_proposals_insert_authorized on public.ai_budget_proposals;
create policy ai_budget_proposals_insert_authorized
  on public.ai_budget_proposals
  for insert
  to authenticated
  with check (
    public.can_trigger_screenplay_ai_budget(project_id)
    or public.can_manage_project_budget_proposals(project_id)
  );

drop policy if exists ai_budget_proposals_update_authorized on public.ai_budget_proposals;
create policy ai_budget_proposals_update_authorized
  on public.ai_budget_proposals
  for update
  to authenticated
  using (public.can_manage_project_budget_proposals(project_id))
  with check (public.can_manage_project_budget_proposals(project_id));

drop policy if exists ai_budget_proposals_delete_authorized on public.ai_budget_proposals;
create policy ai_budget_proposals_delete_authorized
  on public.ai_budget_proposals
  for delete
  to authenticated
  using (public.can_manage_project_budget_proposals(project_id));

revoke all on public.budget_rate_cards, public.ai_budget_proposals from anon;
grant select on public.budget_rate_cards, public.ai_budget_proposals to authenticated;
