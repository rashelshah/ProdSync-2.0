-- ============================================================================
-- Migration 034: Security Hardening, Audit Immutability, Vendor Settlements,
-- Unified Receipt Hashing, Call Sheet Location Spine & Mapbox Quota Guard
-- Idempotent additive migration; safe to run repeatedly.
-- ============================================================================

-- 1. API Idempotency Keys
CREATE TABLE IF NOT EXISTS public.api_idempotency_keys (
  idempotency_key VARCHAR(128) NOT NULL,
  user_id UUID NOT NULL,
  project_id UUID,
  route_key VARCHAR(128) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  response_status INT NOT NULL,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc', now()) + INTERVAL '24 hours'),
  PRIMARY KEY (idempotency_key, user_id, route_key)
);

CREATE INDEX IF NOT EXISTS idx_api_idempotency_keys_expires_at
  ON public.api_idempotency_keys (expires_at);

ALTER TABLE IF EXISTS public.api_idempotency_keys ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  REVOKE ALL ON public.api_idempotency_keys FROM anon, authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;

-- 2. Soft Deletes & Partial Indexes on Core Transactional Tables
DO $$
DECLARE
  tbl TEXT;
  idx_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hotel_allocations',
    'hotels',
    'expenses',
    'art_expenses',
    'fuel_logs',
    'trips',
    'food_beverage_invoices',
    'call_sheets',
    'assets',
    'location_permissions'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_by UUID', tbl);
      idx_name := format('idx_%s_active_not_deleted', tbl);
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (project_id) WHERE deleted_at IS NULL', idx_name, tbl);
    END IF;
  END LOOP;
EXCEPTION
  WHEN undefined_column THEN NULL;
END $$;

-- 3. Immutable Audit Triggers (Prevent UPDATE/DELETE on Append-Only Audit Tables)
CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit log records in % are immutable and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$;

DO $$
DECLARE
  audit_tbl TEXT;
  trig_name TEXT;
BEGIN
  FOREACH audit_tbl IN ARRAY ARRAY[
    'project_budget_history',
    'approval_actions',
    'activity_logs',
    'location_audit_logs'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = audit_tbl
    ) THEN
      trig_name := format('trg_%s_immutable', audit_tbl);
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', trig_name, audit_tbl);
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation()',
        trig_name,
        audit_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 4. Project Guardrails & Invite Code Rotation / Expiry Controls
ALTER TABLE IF EXISTS public.projects
  ADD COLUMN IF NOT EXISTS auto_approve_threshold NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS approval_sla_hours INT NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS invite_code_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS invite_code_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invite_code_rotated_at TIMESTAMPTZ;

-- Extend budget_allocations department support (backward compatible)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'budget_allocations'
  ) THEN
    ALTER TABLE public.budget_allocations
      DROP CONSTRAINT IF EXISTS budget_allocations_department_check;
    ALTER TABLE public.budget_allocations
      ADD CONSTRAINT budget_allocations_department_check CHECK (
        department IN (
          'transport', 'crew', 'camera', 'art', 'wardrobe', 'post', 'production',
          'locations', 'actors', 'accommodation', 'food'
        )
      );
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5. Unified Vendor & Payout Settlement Ledger
CREATE TABLE IF NOT EXISTS public.project_vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(64) NOT NULL DEFAULT 'general',
  phone VARCHAR(32),
  gstin VARCHAR(32),
  bank_upi_ref VARCHAR(128),
  default_rate NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID
);

CREATE INDEX IF NOT EXISTS idx_project_vendors_project_active
  ON public.project_vendors (project_id, name)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.vendor_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  vendor_id UUID REFERENCES public.project_vendors (id) ON DELETE SET NULL,
  vendor_name VARCHAR(160),
  department VARCHAR(64) NOT NULL DEFAULT 'production',
  source_type VARCHAR(48),
  source_id UUID,
  committed_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  approved_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  advance_paid NUMERIC(14, 2) NOT NULL DEFAULT 0,
  balance_settled NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tds_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(24) NOT NULL DEFAULT 'committed',
  payment_mode VARCHAR(32),
  utr_reference VARCHAR(128),
  is_refundable_deposit BOOLEAN NOT NULL DEFAULT FALSE,
  deposit_refunded_at TIMESTAMPTZ,
  settled_by UUID,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_vendor_settlements_status CHECK (
    payment_status IN ('committed', 'approved', 'advance_paid', 'settled')
  )
);

CREATE INDEX IF NOT EXISTS idx_vendor_settlements_project_dept
  ON public.vendor_settlements (project_id, department, created_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE IF EXISTS public.project_vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vendor_settlements ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  REVOKE ALL ON public.project_vendors FROM anon, authenticated;
  REVOKE ALL ON public.vendor_settlements FROM anon, authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;

-- 6. Call Sheet Location Linkage & Unified Receipts SHA-256 Registry
ALTER TABLE IF EXISTS public.call_sheets
  ADD COLUMN IF NOT EXISTS location_id UUID;

CREATE TABLE IF NOT EXISTS public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  uploaded_by UUID,
  storage_path TEXT,
  file_url TEXT,
  sha256_hash VARCHAR(64),
  source_department VARCHAR(32),
  source_record_id UUID,
  ocr_extracted_json JSONB,
  ocr_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  amount NUMERIC(14, 2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE IF EXISTS public.receipts
  ADD COLUMN IF NOT EXISTS sha256_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS source_department VARCHAR(32),
  ADD COLUMN IF NOT EXISTS source_record_id UUID,
  ADD COLUMN IF NOT EXISTS ocr_extracted_json JSONB,
  ADD COLUMN IF NOT EXISTS ocr_status VARCHAR(24) NOT NULL DEFAULT 'pending';

CREATE INDEX IF NOT EXISTS idx_receipts_project_sha256
  ON public.receipts (project_id, sha256_hash)
  WHERE sha256_hash IS NOT NULL;

ALTER TABLE IF EXISTS public.receipts ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  REVOKE ALL ON public.receipts FROM anon, authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;

-- 7. Mapbox Monthly Quota Counter & Circuit Breaker State
CREATE TABLE IF NOT EXISTS public.api_quota_usage (
  provider VARCHAR(32) NOT NULL,
  period_ym VARCHAR(7) NOT NULL,
  request_count BIGINT NOT NULL DEFAULT 0,
  monthly_limit BIGINT NOT NULL DEFAULT 200000,
  circuit_open BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (provider, period_ym)
);

ALTER TABLE IF EXISTS public.api_quota_usage ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  REVOKE ALL ON public.api_quota_usage FROM anon, authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;
