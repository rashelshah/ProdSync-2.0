-- 049_post_formats_and_cross_module_sync.sql
-- Post Production Phase 5: production format adaptiveness, Direction & Screenplay <-> Post sync,
-- intra-post relational links, and Post Finance <-> Main Budget live sync.
-- Run after 048, and before deploying the matching backend. Safe to run more than once.

-- 1. Production format & Post budget cap on projects.
alter table public.projects
  add column if not exists production_format text not null default 'ott_series',
  add column if not exists post_budget_cap numeric(14, 2);

alter table public.projects drop constraint if exists projects_production_format_check;
alter table public.projects add constraint projects_production_format_check
  check (production_format in ('ott_series', 'feature_film', 'ad_commercial', 'short_reels'));

alter table public.projects drop constraint if exists projects_post_budget_cap_check;
alter table public.projects add constraint projects_post_budget_cap_check
  check (post_budget_cap is null or post_budget_cap >= 0);

-- 2. Direction & Screenplay <-> Post Production sync on pipeline tasks and camera reports.
alter table public.post_tasks
  add column if not exists scene_ids uuid[] not null default '{}'::uuid[],
  add column if not exists flagged_for_reshoot_at timestamptz;

create index if not exists idx_post_tasks_scene_ids
  on public.post_tasks using gin (scene_ids);

update public.post_tasks
  set scene_ids = array[scene_id]
  where scene_id is not null and cardinality(scene_ids) = 0;

alter table public.post_rolls
  add column if not exists scene_id uuid references public.script_scenes (id) on delete set null,
  add column if not exists scene_ids uuid[] not null default '{}'::uuid[];

create index if not exists idx_post_rolls_scene
  on public.post_rolls (scene_id)
  where scene_id is not null;

create index if not exists idx_post_rolls_scene_ids
  on public.post_rolls using gin (scene_ids);

-- 3. Intra-post relational links (cue -> clearance, deliverable -> source pipeline item, QC issue category).
alter table public.post_cues
  add column if not exists clearance_id uuid references public.post_clearances (id) on delete set null;

create index if not exists idx_post_cues_clearance
  on public.post_cues (clearance_id)
  where clearance_id is not null;

alter table public.post_deliverables
  add column if not exists source_pipeline_item_id uuid references public.post_tasks (id) on delete set null;

create index if not exists idx_post_deliverables_source_task
  on public.post_deliverables (source_pipeline_item_id)
  where source_pipeline_item_id is not null;

alter table public.post_qc_issues
  add column if not exists category text;

alter table public.post_qc_issues drop constraint if exists post_qc_issues_category_check;
alter table public.post_qc_issues add constraint post_qc_issues_category_check
  check (category is null or category in ('Video', 'Audio', 'Subtitles', 'Sync', 'S&P', 'Other'));

-- 4. Post Finance <-> Main Project Budget (public.expenses) sync columns & duplicate prevention.
alter table public.expenses
  add column if not exists source text,
  add column if not exists source_ref_id uuid;

create unique index if not exists uq_expenses_source_ref
  on public.expenses (source, source_ref_id)
  where source is not null and source_ref_id is not null;

alter table public.post_invoices
  add column if not exists budget_expense_id uuid references public.expenses (id) on delete set null;

alter table public.post_claims
  add column if not exists budget_expense_id uuid references public.expenses (id) on delete set null;

-- Allow backend to record budget_expense_id alongside status transitions in guarded tables.
create or replace function public.guard_post_invoice()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  worth numeric;
  moving constant text[] := array[
    'status', 'submitted_by', 'verified_by', 'verified_by_name',
    'approved_by_name', 'approved_at', 'paid_on', 'tds',
    'payment_reference', 'note', 'budget_expense_id', 'updated_at'
  ];
begin
  if tg_op = 'DELETE' then
    raise exception 'Invoices cannot be deleted.';
  end if;

  if tg_op = 'INSERT' then
    select amount into worth from public.post_orders
      where id = new.order_id and project_id = new.project_id and vendor_id = new.vendor_id and status = 'approved'
      for update;
    if not found then
      raise exception 'This PO is not open for invoices.' using errcode = 'PT409';
    end if;
    if new.status <> 'submitted' then
      raise exception 'An invoice starts as submitted.';
    end if;
    if worth < new.amount + (select coalesce(sum(amount), 0) from public.post_invoices where order_id = new.order_id and status not in ('rejected', 'withdrawn')) then
      raise exception 'This is more than is left to bill on the PO.' using errcode = 'PT409';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - moving) <> (to_jsonb(old) - moving) then
    raise exception 'An invoice cannot be changed once it is sent.' using errcode = 'PT409';
  end if;
  if new.status <> old.status and not (
    (old.status = 'submitted' and new.status in ('verified', 'rejected', 'withdrawn'))
    or (old.status = 'verified' and new.status in ('approved', 'rejected'))
    or (old.status = 'approved' and new.status in ('paid', 'rejected'))
  ) then
    raise exception 'Someone else just changed this. Reload and try again.' using errcode = 'PT409';
  end if;
  if old.status = 'paid' and (new.paid_on, new.tds) is distinct from (old.paid_on, old.tds) then
    raise exception 'A paid invoice cannot be changed.' using errcode = 'PT409';
  end if;
  return new;
end;
$$;

create or replace function public.guard_post_claim()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  moving constant text[] := array[
    'status', 'submitted_by', 'verified_by_name',
    'locked_by_name', 'locked_at', 'note', 'budget_expense_id', 'updated_at'
  ];
begin
  if tg_op = 'DELETE' then
    raise exception 'Claims cannot be deleted.';
  end if;
  if old.status in ('verified', 'locked') and (to_jsonb(new) - moving) <> (to_jsonb(old) - moving) then
    raise exception 'This was already verified. It has to be sent back before it can change.' using errcode = 'PT409';
  end if;
  if old.status = 'locked' and new.status not in ('locked', 'returned') then
    raise exception 'This is locked for accounting.' using errcode = 'PT409';
  end if;
  return new;
end;
$$;

-- Keep approved unpaid invoices in vendor_payments and sync paid invoices + locked claims cleanly into public.expenses
-- without double counting in view_daily_burn_rate.
create or replace function public.post_invoice_to_ledger()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'approved' then
    insert into public.vendor_payments (id, project_id, department, vendor_name, amount, currency_code, due_date, paid_at, status, notes, metadata)
    select new.id, new.project_id, 'post', v.name, new.amount + new.gst, p.currency_code, new.due_date,
      null,
      'approved'::public.payment_status, 'Invoice ' || new.number || ', PO-' || lpad(o.po_number::text, greatest(3, length(o.po_number::text)), '0'),
      jsonb_build_object('source', 'post_invoice', 'orderId', new.order_id)
    from public.projects p, public.project_vendors v, public.post_orders o
    where p.id = new.project_id and v.id = new.vendor_id and o.id = new.order_id
    on conflict (id) do update set status = excluded.status, paid_at = excluded.paid_at;
  elsif new.status = 'paid' then
    -- Mark pending vendor_payment cancelled so view_daily_burn_rate counts the settled expense row once.
    update public.vendor_payments set status = 'cancelled' where id = new.id;
    insert into public.expenses (
      id, project_id, department, category, title, vendor_name, incurred_on, amount, currency_code, requested_by, status, source, source_ref_id, metadata
    )
    select new.id, new.project_id, 'post', 'Post Production',
      'Invoice ' || new.number || ' · ' || o.title,
      v.name, coalesce(new.paid_on, new.invoice_date), new.amount + new.gst, p.currency_code,
      coalesce(new.submitted_by, p.owner_id), 'paid', 'post_invoice', new.id,
      jsonb_build_object('source', 'post_invoice', 'orderId', new.order_id, 'invoiceId', new.id)
    from public.projects p, public.project_vendors v, public.post_orders o
    where p.id = new.project_id and v.id = new.vendor_id and o.id = new.order_id
    on conflict (id) do update set
      status = excluded.status,
      category = excluded.category,
      title = excluded.title,
      incurred_on = excluded.incurred_on,
      amount = excluded.amount,
      source = excluded.source,
      source_ref_id = excluded.source_ref_id;
  else
    update public.vendor_payments set status = 'cancelled' where id = new.id;
    update public.expenses set status = 'cancelled' where id = new.id and source = 'post_invoice';
  end if;
  return null;
end;
$$;

create or replace function public.post_claim_to_ledger()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'locked' and new.kind <> 'shift' then
    insert into public.expenses (
      id, project_id, department, category, title, vendor_name, incurred_on, amount, currency_code, requested_by, status, source, source_ref_id, metadata
    )
    select new.id, new.project_id, 'post', 'Post Production', new.description, v.name, new.claimed_on, new.amount, p.currency_code,
      coalesce(new.submitted_by, p.owner_id), 'approved', 'post_claim', new.id,
      jsonb_build_object('source', 'post_claim', 'claimKind', new.kind)
    from public.projects p left join public.project_vendors v on v.id = new.vendor_id
    where p.id = new.project_id
    on conflict (id) do update set
      status = excluded.status,
      category = excluded.category,
      title = excluded.title,
      incurred_on = excluded.incurred_on,
      amount = excluded.amount,
      source = excluded.source,
      source_ref_id = excluded.source_ref_id;
  elsif old.status = 'locked' then
    update public.expenses set status = 'cancelled' where id = new.id;
  end if;
  return null;
end;
$$;

-- Re-verify strict zero-anon-access baseline on public schema.
revoke all on public.post_tasks, public.post_rolls, public.post_cues, public.post_deliverables, public.post_qc_issues, public.post_invoices, public.post_claims, public.expenses from anon, authenticated;

notify pgrst, 'reload schema';
