-- ============================================================================
-- Migration 032: Accommodation & Transport Hardening
-- Idempotent additive schema upgrades for directory-backed rooms, twin groups,
-- deduplicated accommodation alerts, driver static GPS presence, vehicle types,
-- fuel receipt SHA-256 hashing, OCR JSON audit trail, and mileage validation.
-- ============================================================================

-- 1. Accommodation: Hotel directory enhancements
ALTER TABLE IF EXISTS public.hotels
  ADD COLUMN IF NOT EXISTS nightly_rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS phone VARCHAR(32),
  ADD COLUMN IF NOT EXISTS contact_person VARCHAR(120),
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Accommodation: Directory linkage, occupancy, twin grouping & stay telemetry
ALTER TABLE IF EXISTS public.hotel_allocations
  ADD COLUMN IF NOT EXISTS hotel_id UUID REFERENCES public.hotels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS occupancy_type VARCHAR(20) NOT NULL DEFAULT 'single',
  ADD COLUMN IF NOT EXISTS room_group_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS nightly_rate NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS linked_trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'hotel_allocations'
  ) THEN
    ALTER TABLE public.hotel_allocations
      DROP CONSTRAINT IF EXISTS chk_hotel_allocations_occupancy_type;
    ALTER TABLE public.hotel_allocations
      ADD CONSTRAINT chk_hotel_allocations_occupancy_type
      CHECK (occupancy_type IN ('single', 'twin', 'suite'));
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_hotel_allocations_hotel_id
  ON public.hotel_allocations (project_id, hotel_id)
  WHERE hotel_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_hotel_allocations_room_group
  ON public.hotel_allocations (project_id, room_group_id)
  WHERE room_group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_hotel_allocations_linked_trip
  ON public.hotel_allocations (project_id, linked_trip_id)
  WHERE linked_trip_id IS NOT NULL;

-- 3. Accommodation: Deduplicated stay alerts
CREATE TABLE IF NOT EXISTS public.accommodation_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  allocation_id UUID REFERENCES public.hotel_allocations(id) ON DELETE CASCADE,
  alert_type VARCHAR(48) NOT NULL,
  alert_date DATE NOT NULL DEFAULT CURRENT_DATE,
  severity VARCHAR(16) NOT NULL DEFAULT 'warning',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_accommodation_alerts_dedup
  ON public.accommodation_alerts (
    project_id,
    COALESCE(allocation_id, '00000000-0000-0000-0000-000000000000'::uuid),
    alert_type,
    alert_date
  );

-- 4. Transport: Custom vehicle types, passive driver presence & odometer baseline
ALTER TABLE IF EXISTS public.vehicles
  ADD COLUMN IF NOT EXISTS vehicle_type VARCHAR(32) NOT NULL DEFAULT 'car',
  ADD COLUMN IF NOT EXISTS last_known_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_known_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_heading DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_speed_kmh DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_ping_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS gps_status VARCHAR(24) NOT NULL DEFAULT 'offline',
  ADD COLUMN IF NOT EXISTS last_odometer INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_vehicles_project_gps_status
  ON public.vehicles (project_id, gps_status, last_ping_at DESC);

-- 5. Transport: Fuel OCR extraction, SHA-256 fraud hashing & mileage audit trail
ALTER TABLE IF EXISTS public.fuel_logs
  ADD COLUMN IF NOT EXISTS receipt_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS ocr_extracted_json JSONB,
  ADD COLUMN IF NOT EXISTS ocr_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS odometer_reading INTEGER,
  ADD COLUMN IF NOT EXISTS calculated_mileage NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS anomaly_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_fuel_logs_project_receipt_hash
  ON public.fuel_logs (project_id, receipt_hash)
  WHERE receipt_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fuel_logs_vehicle_date_amount
  ON public.fuel_logs (vehicle_id, log_date, cost_amount);
