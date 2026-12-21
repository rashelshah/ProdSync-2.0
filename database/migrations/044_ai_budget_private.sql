-- 044_ai_budget_private.sql
-- Run after 043. Safe to run more than once.
-- Migration 040 let every project member read AI budget proposals and rate cards straight from the database.
-- Budgets are for the Executive Producer and Line Producer, and the app reads both tables through the backend,
-- so no direct access is needed. This follows migrations 029 and 030.

do $$
declare
  p record;
begin
  for p in
    select tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and tablename in ('ai_budget_proposals', 'budget_rate_cards')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end
$$;

alter table public.ai_budget_proposals enable row level security;
alter table public.budget_rate_cards enable row level security;
revoke all on public.ai_budget_proposals, public.budget_rate_cards from anon, authenticated;

-- Scripts, scenes and shot lists stay readable for project members, but are only changed through the backend.
revoke insert, update, delete, truncate
    on public.scripts, public.script_scenes, public.scene_director_notes, public.script_audit_logs
  from anon, authenticated;

notify pgrst, 'reload schema';
