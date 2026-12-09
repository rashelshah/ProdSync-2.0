-- Migration 030: nobody writes to the database with the public key.
--
-- The browser only uses Supabase for sign-in. Every read and write of project data goes through the
-- backend, which uses the service role and ignores these rules. So removing direct write access cannot
-- break the app; it only closes the door for someone using the public key from the browser console.
--
-- Found by testing as an ordinary Driver: they could change or delete their own attendance logs (overtime
-- hours), receipts (amounts) and continuity logs, and could add rows to trips, approvals, receipts and more.
-- Migration 029 fixed the tables where that mattered most; this closes the rest in one sweep, including
-- any table added later.

-- 1. Remove every policy that allows writing for signed-in or anonymous users. A policy that covered
--    "all" commands keeps its read part as a select-only policy, so any direct read access stays as it was.
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual
    from pg_policies
    where schemaname = 'public'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and roles && array['authenticated', 'anon', 'public']::name[]
  loop
    if p.cmd = 'ALL' and p.qual is not null then
      execute format('drop policy if exists %I on %I.%I', left(p.policyname, 54) || '_read', p.schemaname, p.tablename);
      execute format(
        'create policy %I on %I.%I for select to authenticated using (%s)',
        left(p.policyname, 54) || '_read', p.schemaname, p.tablename, p.qual
      );
    end if;

    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end
$$;

-- 2. Take the write privileges away as well, so a policy added by mistake later does not reopen the door.
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- 3. Signed-out visitors have no reason to read project tables at all.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- 4. Make sure no table was left without row-level security (extension tables are skipped).
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and not c.relrowsecurity
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('alter table public.%I enable row level security', t.relname);
  end loop;
end
$$;
