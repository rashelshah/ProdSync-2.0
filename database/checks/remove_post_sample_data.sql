-- Removes the sample Post Production data from "Manasa the Cobra". Run it in the Supabase SQL editor.
-- It takes the sample records, and whatever was added to them since (a version on a sample shot, a claim by a sample vendor).
-- Your own records stay. If one of them still uses a sample episode or vendor, nothing at all is removed and the error names it.
-- Leaves behind: a few small PDFs in storage under <project>/post-sample, and old lines in the dashboard's activity list.
begin;

do $$
declare
  p constant uuid := '84a29123-ac30-4d6d-aa3a-559401bf1b9f';
  s constant text := 'dec0de00-%';
  t text;
  guarded constant text[] := array['post_audit_logs', 'post_drive_moves', 'post_roll_checks', 'post_task_events', 'post_deliverable_events', 'post_qc_issues',
    'post_sign_offs', 'post_clearance_files', 'post_quotes', 'post_orders', 'post_invoices', 'post_claims'];
begin
  -- These tables refuse deletion, which is right for real records. The locks go back on below, in the same transaction.
  foreach t in array guarded loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;

  -- What was done to the sample records since, while they are still there to be found.
  delete from public.post_audit_logs where project_id = p and entity_id in (
    select id from public.post_sign_offs where project_id = p and unit_id::text like s
    union all select id from public.post_qc_issues where project_id = p and deliverable_id::text like s
    union all select id from public.post_invoices where project_id = p and order_id::text like s
    union all select id from public.post_flags where project_id = p and audit_log_id::text like s);

  delete from public.vendor_payments where project_id = p and id in (select id from public.post_invoices where project_id = p and order_id::text like s);
  delete from public.expenses where project_id = p and id in (select id from public.post_claims where project_id = p and id::text like s);
  delete from public.post_flags where project_id = p and (id::text like s or audit_log_id::text like s);
  delete from public.post_sign_offs where project_id = p and unit_id::text like s;
  delete from public.post_cues where project_id = p and id::text like s;
  delete from public.post_clearance_files where project_id = p and clearance_id::text like s;
  delete from public.post_clearances where project_id = p and id::text like s;
  delete from public.post_qc_issues where project_id = p and deliverable_id::text like s;
  delete from public.post_deliverable_events where project_id = p and deliverable_id::text like s;
  delete from public.post_deliverables where project_id = p and id::text like s;
  delete from public.post_task_events where project_id = p and task_id::text like s;
  delete from public.post_tasks where project_id = p and id::text like s;
  delete from public.post_roll_checks where project_id = p and roll_id::text like s;
  delete from public.post_rolls where project_id = p and id::text like s;
  delete from public.post_drive_moves where project_id = p and drive_id::text like s;
  delete from public.post_drives where project_id = p and id::text like s;
  delete from public.post_storages where project_id = p and id::text like s;
  delete from public.post_invoices where project_id = p and order_id::text like s;
  delete from public.post_quotes where project_id = p and order_id::text like s;
  delete from public.post_orders where project_id = p and id::text like s;
  delete from public.post_claims where project_id = p and id::text like s;
  delete from public.post_audit_logs where project_id = p and (id::text like s or entity_id::text like s);
  delete from public.post_invites where project_id = p and vendor_id::text like s;
  delete from public.post_units where project_id = p and id::text like s;
  delete from public.project_vendors where project_id = p and id::text like s;

  foreach t in array guarded loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;

commit;
