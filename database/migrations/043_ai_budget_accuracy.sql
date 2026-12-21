-- 043_ai_budget_accuracy.sql
-- Run after 042. Safe to run more than once.
--   - Remembers how much of a proposal came from which scene, so a changed scene replaces its own share only.
--   - Approves proposals and writes the live budget in one transaction.
--   - Allows rate cards in EUR.

alter table public.ai_budget_proposals add column if not exists scene_breakdown jsonb;
alter table public.ai_budget_proposals add column if not exists item_key text;

comment on column public.ai_budget_proposals.scene_breakdown is 'Per scene: {"<scene id>": {"q": quantity, "why": reason}}';
comment on column public.ai_budget_proposals.source_hash is 'Set while the AI owns the row. Null once a person added or edited it: the AI then leaves it alone.';

alter table public.budget_rate_cards drop constraint if exists budget_rate_cards_currency_check;
alter table public.budget_rate_cards add constraint budget_rate_cards_currency_check check (currency in ('INR', 'USD', 'EUR'));

-- Older pending proposals have no per-scene split. Their scenes are read again on the next run, which replaces them.
update public.script_scenes s
   set last_ai_analyzed_at = null
  from public.ai_budget_proposals p
 where p.status = 'pending_review'
   and p.source_hash is not null
   and p.scene_breakdown is null
   and s.project_id = p.project_id
   and s.id = any (p.scene_ids);

-- PT409 means the budget or a proposal changed since it was read. The API reads again and retries.
create or replace function public.approve_ai_budget_proposals(
  p_project_id uuid,
  p_user_id uuid,
  p_items jsonb,
  p_payload jsonb,
  p_expected_updated_at timestamptz
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated_at timestamptz;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-budget-approval:' || p_project_id::text, 0));

  select updated_at into v_updated_at
    from public.project_planning_sections
   where project_id = p_project_id and section_type = 'expense_planning'
     for update;
  if v_updated_at is distinct from p_expected_updated_at then
    raise exception 'The budget changed.' using errcode = 'PT409';
  end if;

  update public.ai_budget_proposals p
     set status = 'approved',
         approved_budget_item_id = i.budget_item_id,
         reviewed_by = p_user_id,
         reviewed_at = timezone('utc', now())
    from jsonb_to_recordset(p_items) as i(proposal_id uuid, budget_item_id uuid, quantity numeric, unit_price numeric)
   where p.id = i.proposal_id
     and p.project_id = p_project_id
     and p.status = 'pending_review'
     and p.quantity = i.quantity
     and p.unit_price = i.unit_price;
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(p_items) then
    raise exception 'A proposal changed.' using errcode = 'PT409';
  end if;

  insert into public.project_planning_sections (project_id, section_type, payload, updated_by)
  values (p_project_id, 'expense_planning', p_payload, p_user_id)
  on conflict (project_id, section_type)
  do update set payload = excluded.payload, updated_by = excluded.updated_by;

  return v_count;
end;
$$;

revoke all on function public.approve_ai_budget_proposals(uuid, uuid, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.approve_ai_budget_proposals(uuid, uuid, jsonb, jsonb, timestamptz) to service_role;

notify pgrst, 'reload schema';
