-- Field-level encryption (see backend/src/utils/fieldEncryption.ts).
-- The API now stores private columns as AES-256-GCM ciphertext ("enc:v1:..."), which is longer than the
-- original value, so short VARCHAR columns become TEXT. Nothing else in the schema changes.
--
-- Rollout, in order:
--   1. Run this migration.
--   2. Set DATA_ENCRYPTION_KEY (openssl rand -base64 32) on the backend: the same key in Render and in
--      backend/.env, and keep a copy in a password manager. Deploy. New writes are encrypted from here on;
--      old plain rows keep reading fine.
--   3. Encrypt the rows that already exist. The audit logs are append-only, so open them for the backfill:
--        alter table public.activity_logs disable trigger trg_activity_logs_immutable;
--        alter table public.location_audit_logs disable trigger trg_location_audit_logs_immutable;
--      then, in backend/:  npm run encrypt-existing-data
--      then close them again:
--        alter table public.activity_logs enable trigger trg_activity_logs_immutable;
--        alter table public.location_audit_logs enable trigger trg_location_audit_logs_immutable;

do $$
declare
  col record;
begin
  -- Every column the API stores as encrypted text (backend/src/utils/fieldEncryption.ts, the 'text' entries).
  for col in
    select c.table_name, c.column_name
    from information_schema.columns c
    join (values
      ('vendor_payments', 'payment_reference'),
      ('project_vendors', 'phone'), ('project_vendors', 'gstin'), ('project_vendors', 'bank_upi_ref'),
      ('vendor_settlements', 'utr_reference'),
      ('hotels', 'contact_person'), ('hotels', 'contact_number'), ('hotels', 'phone'),
      ('food_beverage_vendors', 'contact_name'), ('food_beverage_vendors', 'email'), ('food_beverage_vendors', 'phone'),
      ('food_beverage_dietary_profiles', 'contact_name'), ('food_beverage_dietary_profiles', 'contact_phone'),
      ('food_beverage_dietary_profiles', 'allergen_notes'),
      ('food_beverage_forecasts', 'vendor_contact_number'),
      ('food_beverage_invoices', 'vendor_contact_number'),
      ('food_beverage_meal_logs', 'vendor_contact_number'),
      ('location_permissions', 'authority_contact'),
      ('art_expenses', 'ocr_text')
    ) as wanted (table_name, column_name)
      on wanted.table_name = c.table_name and wanted.column_name = c.column_name
    where c.table_schema = 'public' and c.data_type <> 'text'
  loop
    execute format('alter table public.%I alter column %I type text', col.table_name, col.column_name);
  end loop;
end $$;
