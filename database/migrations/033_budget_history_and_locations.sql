-- ============================================================================
-- Migration 033: Project Budget History Audit & Production Locations Upgrades
-- Idempotent additive migration for:
--   1. project_budget_history immutable financial audit trail
--   2. locations cover media linkage for Play-Card thumbnails
--   3. location_permissions permit fee tracking
--   4. location_amenities multi-spot storage, 'hotel' category & call-sheet pin
-- ============================================================================

-- 1. Project Budget History Audit Trail
CREATE TABLE IF NOT EXISTS public.project_budget_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  event_type VARCHAR(32) NOT NULL,
  department VARCHAR(64),
  previous_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  new_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  delta_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  reason TEXT,
  changed_by UUID REFERENCES public.users (id) ON DELETE SET NULL,
  changed_by_name TEXT,
  changed_by_role VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT project_budget_history_event_type_check CHECK (
    event_type IN (
      'total_budget_updated',
      'dept_allocation_updated',
      'expense_logged',
      'expense_approved',
      'expense_removed'
    )
  )
);

CREATE INDEX IF NOT EXISTS project_budget_history_project_created_idx
  ON public.project_budget_history (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS project_budget_history_project_event_idx
  ON public.project_budget_history (project_id, event_type);

ALTER TABLE IF EXISTS public.project_budget_history
  ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  REVOKE ALL ON public.project_budget_history FROM anon;
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.project_budget_history FROM authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;

-- 2. Locations Cover Photo / Media Linkage
ALTER TABLE IF EXISTS public.locations
  ADD COLUMN IF NOT EXISTS cover_media_id UUID REFERENCES public.location_media (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cover_photo_url TEXT;

-- 3. Location Permissions Permit Fee Support
ALTER TABLE IF EXISTS public.location_permissions
  ADD COLUMN IF NOT EXISTS fee_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;

-- 4. Location Amenities: Multiple Spots per Category, Hotels & Call Sheet Pinning
ALTER TABLE IF EXISTS public.location_amenities
  ADD COLUMN IF NOT EXISTS pinned_to_call_sheet BOOLEAN NOT NULL DEFAULT FALSE;

DROP INDEX IF EXISTS public.idx_location_amenities_location_type;

CREATE INDEX IF NOT EXISTS idx_location_amenities_location_type_lookup
  ON public.location_amenities (location_id, amenity_type, distance_km);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'location_amenities'
  ) THEN
    ALTER TABLE public.location_amenities
      DROP CONSTRAINT IF EXISTS location_amenities_type_check;
    ALTER TABLE public.location_amenities
      ADD CONSTRAINT location_amenities_type_check
      CHECK (amenity_type IN ('hospital', 'police_station', 'petrol_bunk', 'hotel'));
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
