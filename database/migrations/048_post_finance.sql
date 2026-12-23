-- 048_post_finance.sql
-- Post Production Phase 4: vendor quotes, purchase orders, invoices, daily claims and shift logs.
-- Run after 047, and before deploying the matching backend. Safe to run more than once.

-- 1. POs above this amount need the Executive Producer. Zero means every PO does.
alter table public.projects
  add column if not exists post_po_limit numeric(14,2) not null default 0;
alter table public.projects drop constraint if exists projects_post_po_limit_check;
alter table public.projects add constraint projects_post_po_limit_check check (post_po_limit >= 0);

-- 2. One request to one vendor. It becomes a purchase order when approved. amount is before tax, from the latest quote.
create table if not exists public.post_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  vendor_id uuid not null references public.project_vendors (id) on delete restrict,
  -- The vendor's department at the time, so its head still sees the order after the vendor has left.
  department text,
  unit_id uuid references public.post_units (id) on delete restrict,
  title text not null,
  brief text not null default '',
  due_date date,
  status text not null default 'requested' check (status in ('requested', 'quoted', 'pending', 'approved', 'cancelled')),
  version integer not null default 0 check (version >= 0),
  amount numeric(14,2) check (amount > 0),
  valid_until date,
  po_number integer check (po_number > 0),
  requested_by uuid references public.users (id) on delete set null,
  requested_by_name text not null,
  quoted_by uuid references public.users (id) on delete set null,
  sent_by uuid references public.users (id) on delete set null,
  approved_by_name text,
  approved_at timestamptz,
  -- The last message to the vendor. Why an order was cancelled is only in the audit trail.
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_orders_approved check ((status <> 'approved') or (po_number is not null and amount is not null and approved_at is not null))
);

create unique index if not exists uq_post_orders_po_number on public.post_orders (project_id, po_number);
create index if not exists idx_post_orders_project on public.post_orders (project_id, created_at desc);

drop trigger if exists trg_post_orders_set_updated_at on public.post_orders;
create trigger trg_post_orders_set_updated_at
  before update on public.post_orders
  for each row execute function public.set_updated_at();

create table if not exists public.post_quotes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  order_id uuid not null references public.post_orders (id) on delete restrict,
  version integer not null check (version > 0),
  amount numeric(14,2) not null check (amount > 0),
  valid_until date,
  note text not null default '',
  file_name text,
  file_path text,
  author_id uuid,
  author_name text not null,
  author_role text not null,
  created_at timestamptz not null default now(),
  unique (order_id, version)
);

-- 3. Invoices against a purchase order. amount is before tax; the vendor is owed amount + gst.
create table if not exists public.post_invoices (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  order_id uuid not null references public.post_orders (id) on delete restrict,
  vendor_id uuid not null references public.project_vendors (id) on delete restrict,
  number text not null,
  invoice_date date not null,
  due_date date,
  amount numeric(14,2) not null check (amount > 0),
  gst numeric(14,2) not null default 0 check (gst >= 0),
  file_name text not null,
  file_path text not null,
  status text not null default 'submitted' check (status in ('submitted', 'verified', 'approved', 'paid', 'rejected', 'withdrawn')),
  submitted_by uuid references public.users (id) on delete set null,
  submitted_by_name text not null,
  verified_by uuid references public.users (id) on delete set null,
  verified_by_name text,
  approved_by_name text,
  approved_at timestamptz,
  paid_on date,
  tds numeric(14,2) not null default 0,
  -- Encrypted by the backend, like the other payment references.
  payment_reference text,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint post_invoices_tds check (tds >= 0 and tds <= amount + gst),
  constraint post_invoices_paid check ((status = 'paid') = (paid_on is not null))
);

-- One bill cannot be sent twice. A rejected or withdrawn one can be sent again.
create unique index if not exists uq_post_invoices_number
  on public.post_invoices (vendor_id, lower(number))
  where status not in ('rejected', 'withdrawn');
create index if not exists idx_post_invoices_project on public.post_invoices (project_id, created_at desc);
create index if not exists idx_post_invoices_order on public.post_invoices (order_id);

drop trigger if exists trg_post_invoices_set_updated_at on public.post_invoices;
create trigger trg_post_invoices_set_updated_at
  before update on public.post_invoices
  for each row execute function public.set_updated_at();

-- 4. Daily claims and shift logs. A shift log has hours and no amount.
create table if not exists public.post_claims (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  kind text not null check (kind in ('food', 'conveyance', 'runner', 'outdoor', 'shift')),
  claimed_on date not null,
  department text,
  vendor_id uuid references public.project_vendors (id) on delete restrict,
  description text not null,
  from_place text not null default '',
  to_place text not null default '',
  starts_at text check (starts_at ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  ends_at text check (ends_at ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  amount numeric(14,2) not null default 0,
  file_name text,
  file_path text,
  file_hash text,
  no_receipt_reason text not null default '',
  status text not null default 'submitted' check (status in ('submitted', 'verified', 'locked', 'returned')),
  version integer not null default 1 check (version > 0),
  submitted_by uuid references public.users (id) on delete set null,
  submitted_by_name text not null,
  verified_by_name text,
  locked_by_name text,
  locked_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint post_claims_amount check (case when kind = 'shift' then amount = 0 and starts_at is not null and ends_at is not null else amount > 0 end),
  constraint post_claims_receipt check (kind = 'shift' or file_path is not null or no_receipt_reason <> '')
);

create index if not exists idx_post_claims_month on public.post_claims (project_id, claimed_on) where deleted_at is null;
create index if not exists idx_post_claims_receipt on public.post_claims (project_id, file_hash) where file_hash is not null and deleted_at is null;

drop trigger if exists trg_post_claims_set_updated_at on public.post_claims;
create trigger trg_post_claims_set_updated_at
  before update on public.post_claims
  for each row execute function public.set_updated_at();

-- 5. The rules that must hold even when two people act at the same moment.

-- An approved order is fixed. It can only be cancelled, and only while nothing is billed on it.
create or replace function public.guard_post_order()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Orders cannot be deleted, only cancelled.';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'This was cancelled.' using errcode = 'PT409';
  end if;
  if old.status = 'approved' then
    if new.status not in ('approved', 'cancelled')
       or (new.vendor_id, new.version, new.po_number, new.title, new.brief) is distinct from (old.vendor_id, old.version, old.po_number, old.title, old.brief)
       or new.amount is distinct from old.amount then
      raise exception 'An issued PO cannot be changed.' using errcode = 'PT409';
    end if;
    if new.status = 'cancelled' and exists (select 1 from public.post_invoices where order_id = old.id and status not in ('rejected', 'withdrawn')) then
      raise exception 'There are invoices on this PO. Reject them first.' using errcode = 'PT409';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_post_orders_guard on public.post_orders;
create trigger trg_post_orders_guard
  before update or delete on public.post_orders
  for each row execute function public.guard_post_order();

-- Invoices lock their PO while they land, so two at once cannot bill more than it is worth between them.
create or replace function public.guard_post_invoice()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  worth numeric;
  moving constant text[] := array['status', 'submitted_by', 'verified_by', 'verified_by_name', 'approved_by_name', 'approved_at', 'paid_on', 'tds', 'payment_reference', 'note', 'updated_at'];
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

drop trigger if exists trg_post_invoices_guard on public.post_invoices;
create trigger trg_post_invoices_guard
  before insert or update or delete on public.post_invoices
  for each row execute function public.guard_post_invoice();

-- What was claimed can change until it is verified. A locked claim can only be unlocked.
create or replace function public.guard_post_claim()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  moving constant text[] := array['status', 'submitted_by', 'verified_by_name', 'locked_by_name', 'locked_at', 'note', 'updated_at'];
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

drop trigger if exists trg_post_claims_guard on public.post_claims;
create trigger trg_post_claims_guard
  before update or delete on public.post_claims
  for each row execute function public.guard_post_claim();

-- 6. Approved costs go to the ledgers the project's budget is added up from, in the same step as the approval itself.
-- The ledger row has the id of the invoice or claim, so nothing is ever counted twice.
create or replace function public.post_invoice_to_ledger()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('approved', 'paid') then
    insert into public.vendor_payments (id, project_id, department, vendor_name, amount, currency_code, due_date, paid_at, status, notes, metadata)
    select new.id, new.project_id, 'post', v.name, new.amount + new.gst, p.currency_code, new.due_date,
      -- Midday, so the day stays the same in every time zone.
      case when new.status = 'paid' then new.paid_on + time '12:00' end,
      new.status::public.payment_status, 'Invoice ' || new.number || ', PO-' || lpad(o.po_number::text, greatest(3, length(o.po_number::text)), '0'),
      jsonb_build_object('source', 'post_invoice', 'orderId', new.order_id)
    from public.projects p, public.project_vendors v, public.post_orders o
    where p.id = new.project_id and v.id = new.vendor_id and o.id = new.order_id
    on conflict (id) do update set status = excluded.status, paid_at = excluded.paid_at;
  else
    update public.vendor_payments set status = 'cancelled' where id = new.id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_post_invoices_ledger on public.post_invoices;
create trigger trg_post_invoices_ledger
  after update of status on public.post_invoices
  for each row when (new.status is distinct from old.status)
  execute function public.post_invoice_to_ledger();

create or replace function public.post_claim_to_ledger()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'locked' and new.kind <> 'shift' then
    insert into public.expenses (id, project_id, department, category, title, vendor_name, incurred_on, amount, currency_code, requested_by, status, metadata)
    select new.id, new.project_id, 'post', new.kind, new.description, v.name, new.claimed_on, new.amount, p.currency_code, coalesce(new.submitted_by, p.owner_id), 'approved',
      jsonb_build_object('source', 'post_claim')
    from public.projects p left join public.project_vendors v on v.id = new.vendor_id
    where p.id = new.project_id
    on conflict (id) do update set status = excluded.status, category = excluded.category, title = excluded.title, incurred_on = excluded.incurred_on, amount = excluded.amount;
  elsif old.status = 'locked' then
    update public.expenses set status = 'cancelled' where id = new.id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_post_claims_ledger on public.post_claims;
create trigger trg_post_claims_ledger
  after update of status on public.post_claims
  for each row when (new.status is distinct from old.status)
  execute function public.post_claim_to_ledger();

-- 7. Quotes can be added to, never changed. Only the backend can use any of these tables.
do $$
declare
  t text;
begin
  drop trigger if exists trg_post_quotes_immutable on public.post_quotes;
  create trigger trg_post_quotes_immutable before update or delete on public.post_quotes for each row execute function public.prevent_audit_mutation();

  foreach t in array array['post_orders', 'post_quotes', 'post_invoices', 'post_claims'] loop
    execute format('drop trigger if exists trg_%s_no_truncate on public.%I', t, t);
    execute format('create trigger trg_%s_no_truncate before truncate on public.%I for each statement execute function public.prevent_audit_mutation()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- A fix to 047: someone who uploaded a licence document could not have their account deleted once S&P had it,
-- because forgetting who uploaded it counted as changing the document.
create or replace function public.guard_post_clearance_file()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  item public.post_clearance_files := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'uploaded_by' = to_jsonb(old) - 'uploaded_by' and new.uploaded_by is null then
    return new;
  end if;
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
