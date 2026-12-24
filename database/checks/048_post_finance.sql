-- Checks the rules migrations 048 and 049 put in the database. Run on a test copy that has at least one project, and no spending on it yet:
--   psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/checks/048_post_finance.sql
-- Everything is rolled back at the end. It stops at the first rule that does not hold.
begin;

create function pg_temp.refuses(statement text, words text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm not like '%' || words || '%' then raise exception 'Refused for another reason: % (%)', sqlerrm, statement; end if;
    return;
  end;
  raise exception 'Was not refused: %', statement;
end $$;

do $$
declare
  p uuid; v uuid; o uuid; i uuid; c uuid;
  invoice text := 'insert into post_invoices(project_id, order_id, vendor_id, number, invoice_date, amount, gst, file_name, file_path, submitted_by_name) values (%L, %L, %L, %L, current_date, %s, 18, ''f'', ''f'', ''V'')';
begin
  select id into strict p from projects limit 1;
  insert into project_vendors(project_id, name) values (p, 'Check vendor') returning id into v;
  insert into post_orders(project_id, vendor_id, title, requested_by_name, status, amount, version) values (p, v, 'Check', 'S', 'pending', 100, 1) returning id into o;

  -- Invoices need an issued PO, and never add up to more than it.
  perform pg_temp.refuses(format(invoice, p, o, v, 'A', 10), 'not open for invoices');
  perform pg_temp.refuses(format('update post_orders set status = ''approved'' where id = %L', o), 'post_orders_approved');
  update post_orders set status = 'approved', po_number = 987654, approved_at = now() where id = o;
  execute format(invoice, p, o, v, 'A', 60);
  perform pg_temp.refuses(format(invoice, p, o, v, 'B', 40.01), 'left to bill');
  perform pg_temp.refuses(format(invoice, p, o, v, 'a', 1), 'uq_post_invoices_number');
  select id into strict i from post_invoices where order_id = o;

  -- An issued PO is fixed, and stays while something is billed on it.
  perform pg_temp.refuses(format('update post_orders set amount = 1000 where id = %L', o), 'cannot be changed');
  perform pg_temp.refuses(format('update post_orders set status = ''cancelled'' where id = %L', o), 'invoices on this PO');
  perform pg_temp.refuses(format('delete from post_orders where id = %L', o), 'cannot be deleted');

  -- Steps cannot be skipped, and only approved money reaches the budget, once.
  perform pg_temp.refuses(format('update post_invoices set status = ''approved'' where id = %L', i), 'just changed');
  perform pg_temp.refuses(format('update post_invoices set amount = 1 where id = %L', i), 'cannot be changed');
  update post_invoices set status = 'verified' where id = i;
  assert not exists (select 1 from vendor_payments where id = i), 'verified is not yet spent';
  update post_invoices set status = 'approved' where id = i;
  assert (select amount = 78 and status = 'approved' and department = 'post' and vendor_name = 'Check vendor' from vendor_payments where id = i), 'approved money is in the ledger, tax included';
  update post_invoices set status = 'paid', paid_on = '2026-12-20' where id = i;
  -- Since migration 049 the settled bill is an expense, and what was waiting to be paid is closed.
  assert (select status = 'cancelled' from vendor_payments where id = i), 'nothing is left to pay';
  assert (select amount = 78 and status = 'paid' and department = 'post' and incurred_on = '2026-12-20' from expenses where id = i), 'paid, tax included, on the day it was paid';
  refresh materialized view view_daily_burn_rate;
  assert (select coalesce(sum(grand_total_daily_spend), 0) = 78 and coalesce(sum(total_post_cost), 0) = 78 from view_daily_burn_rate where project_id = p), 'and counted once';
  perform pg_temp.refuses(format('update post_invoices set status = ''rejected'', paid_on = null where id = %L', i), 'just changed');
  perform pg_temp.refuses(format('update post_invoices set tds = 5 where id = %L', i), 'paid invoice');

  -- Taking an approval back takes the money out of the budget, and frees the PO.
  execute format(invoice, p, o, v, 'C', 40);
  select id into strict i from post_invoices where number = 'C' and order_id = o;
  update post_invoices set status = 'verified' where id = i;
  update post_invoices set status = 'approved' where id = i;
  update post_invoices set status = 'rejected' where id = i;
  assert (select status = 'cancelled' from vendor_payments where id = i), 'a rejected invoice leaves the ledger';
  execute format(invoice, p, o, v, 'C', 40);

  -- Claims: locked ones are in the budget and fixed; shift logs never are.
  perform pg_temp.refuses(format('insert into post_claims(project_id, kind, claimed_on, description, amount, submitted_by_name) values (%L, ''food'', current_date, ''x'', 5, ''C'')', p), 'post_claims_receipt');
  insert into post_claims(project_id, kind, claimed_on, description, amount, no_receipt_reason, submitted_by_name) values (p, 'food', '2026-12-01', 'Dinner', 850.5, 'Lost', 'C') returning id into c;
  update post_claims set status = 'verified' where id = c;
  perform pg_temp.refuses(format('update post_claims set amount = 9 where id = %L', c), 'already verified');
  update post_claims set status = 'locked' where id = c;
  assert (select amount = 850.5 and status = 'approved' and department = 'post' and incurred_on = '2026-12-01' from expenses where id = c), 'a locked claim is in the ledger';
  perform pg_temp.refuses(format('update post_claims set amount = 9 where id = %L', c), 'already verified');
  perform pg_temp.refuses(format('update post_claims set deleted_at = now() where id = %L', c), 'already verified');
  perform pg_temp.refuses(format('update post_claims set status = ''submitted'' where id = %L', c), 'locked for accounting');
  update post_claims set status = 'returned' where id = c;
  assert (select status = 'cancelled' from expenses where id = c), 'an unlocked claim leaves the ledger';
  update post_claims set amount = 580, status = 'submitted' where id = c;
  update post_claims set status = 'locked' where id = c;
  assert (select amount = 580 and status = 'approved' from expenses where id = c), 'and comes back with the new amount';
  insert into post_claims(project_id, kind, claimed_on, description, starts_at, ends_at, submitted_by_name) values (p, 'shift', current_date, 'Night', '22:00', '06:00', 'C') returning id into c;
  update post_claims set status = 'locked' where id = c;
  assert not exists (select 1 from expenses where id = c), 'hours are not money';

  insert into post_quotes(project_id, order_id, version, amount, author_name, author_role) values (p, o, 1, 100, 'V', 'V');
  perform pg_temp.refuses(format('update post_quotes set amount = 1 where order_id = %L', o), 'immutable');

  -- Forgetting who uploaded a licence document is allowed at any time; changing the document is not.
  insert into post_clearances(project_id, kind, title, status) values (p, 'music', 'Check song', 'needed') returning id into c;
  insert into post_clearance_files(project_id, clearance_id, name, storage_path, size_bytes, uploaded_by, uploaded_by_name) values (p, c, 'x', 'x', 1, (select id from users limit 1), 'x') returning id into i;
  update post_clearances set status = 'cleared' where id = c;
  perform pg_temp.refuses(format('update post_clearance_files set name = ''y'', uploaded_by = null where id = %L', i), 'already cleared');
  perform pg_temp.refuses(format('delete from post_clearance_files where id = %L', i), 'already cleared');
  update post_clearance_files set uploaded_by = null where id = i;
  raise notice 'All Post finance rules hold.';
end $$;

rollback;
