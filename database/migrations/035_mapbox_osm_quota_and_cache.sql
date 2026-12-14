-- 035_mapbox_osm_quota_and_cache.sql
-- Per-service Mapbox 50K monthly / 45K (90%) safe-fail circuit breaker,
-- ODbL-compliant OSM Nominatim response cache, and Overpass nearby amenities cache metadata.

-- 1. Upgrade api_quota_usage for independent per-service Mapbox metering
CREATE TABLE IF NOT EXISTS public.api_quota_usage (
  provider VARCHAR(64) NOT NULL,
  period_ym VARCHAR(7) NOT NULL,
  request_count BIGINT NOT NULL DEFAULT 0,
  monthly_limit BIGINT NOT NULL DEFAULT 50000,
  safe_limit BIGINT NOT NULL DEFAULT 45000,
  circuit_open BOOLEAN NOT NULL DEFAULT FALSE,
  tripped_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (provider, period_ym)
);

ALTER TABLE IF EXISTS public.api_quota_usage
  ALTER COLUMN provider TYPE VARCHAR(64),
  ALTER COLUMN monthly_limit SET DEFAULT 50000,
  ADD COLUMN IF NOT EXISTS safe_limit BIGINT NOT NULL DEFAULT 45000,
  ADD COLUMN IF NOT EXISTS tripped_at TIMESTAMPTZ;

-- Calibrate any legacy combined 200K seed rows down to strict 50K / 45K (90%) caps
UPDATE public.api_quota_usage
SET
  monthly_limit = 50000,
  safe_limit = 45000,
  circuit_open = (request_count >= 45000),
  tripped_at = CASE
    WHEN request_count >= 45000 AND tripped_at IS NULL THEN timezone('utc', now())
    ELSE tripped_at
  END,
  updated_at = timezone('utc', now())
WHERE provider LIKE 'mapbox%'
  AND (monthly_limit > 50000 OR safe_limit > 45000 OR safe_limit IS NULL);

-- Seed current UTC month meters independently
INSERT INTO public.api_quota_usage (provider, period_ym, request_count, monthly_limit, safe_limit, circuit_open)
SELECT
  meter_name,
  to_char(timezone('utc', now()), 'YYYY-MM'),
  0,
  50000,
  45000,
  FALSE
FROM (
  VALUES
    ('mapbox_web_loads'),
    ('mapbox_static_images'),
    ('mapbox_search_box'),
    ('mapbox_geocoding'),
    ('mapbox_directions')
) AS meters(meter_name)
ON CONFLICT (provider, period_ym) DO NOTHING;

-- Atomic check-and-consume function preventing concurrent over-billing past 45,000
CREATE OR REPLACE FUNCTION public.consume_mapbox_quota(
  p_provider VARCHAR(64),
  p_period_ym VARCHAR(7),
  p_amount BIGINT DEFAULT 1,
  p_monthly_limit BIGINT DEFAULT 50000,
  p_safe_limit BIGINT DEFAULT 45000
)
RETURNS TABLE (
  allowed BOOLEAN,
  request_count BIGINT,
  monthly_limit BIGINT,
  safe_limit BIGINT,
  circuit_open BOOLEAN,
  tripped_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.api_quota_usage%ROWTYPE;
  v_increment BIGINT := GREATEST(0, COALESCE(p_amount, 1));
  v_limit BIGINT := LEAST(50000, GREATEST(1, COALESCE(p_monthly_limit, 50000)));
  v_safe BIGINT := LEAST(v_limit, GREATEST(1, COALESCE(p_safe_limit, 45000)));
BEGIN
  INSERT INTO public.api_quota_usage (provider, period_ym, request_count, monthly_limit, safe_limit, circuit_open)
  VALUES (p_provider, p_period_ym, 0, v_limit, v_safe, FALSE)
  ON CONFLICT (provider, period_ym) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.api_quota_usage q
  WHERE q.provider = p_provider
    AND q.period_ym = p_period_ym
  FOR UPDATE;

  IF v_row.circuit_open
    OR v_row.request_count >= LEAST(v_row.safe_limit, v_safe)
    OR (v_row.request_count + v_increment) > LEAST(v_row.safe_limit, v_safe) THEN
    UPDATE public.api_quota_usage q
    SET
      circuit_open = TRUE,
      tripped_at = COALESCE(q.tripped_at, timezone('utc', now())),
      updated_at = timezone('utc', now())
    WHERE q.provider = p_provider
      AND q.period_ym = p_period_ym
    RETURNING * INTO v_row;

    RETURN QUERY
    SELECT FALSE, v_row.request_count, v_row.monthly_limit, v_row.safe_limit, TRUE, v_row.tripped_at;
    RETURN;
  END IF;

  UPDATE public.api_quota_usage q
  SET
    request_count = q.request_count + v_increment,
    circuit_open = ((q.request_count + v_increment) >= LEAST(q.safe_limit, v_safe)),
    tripped_at = CASE
      WHEN (q.request_count + v_increment) >= LEAST(q.safe_limit, v_safe) THEN COALESCE(q.tripped_at, timezone('utc', now()))
      ELSE q.tripped_at
    END,
    updated_at = timezone('utc', now())
  WHERE q.provider = p_provider
    AND q.period_ym = p_period_ym
  RETURNING * INTO v_row;

  RETURN QUERY
  SELECT TRUE, v_row.request_count, v_row.monthly_limit, v_row.safe_limit, v_row.circuit_open, v_row.tripped_at;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_mapbox_quota(VARCHAR, VARCHAR, BIGINT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;

ALTER TABLE IF EXISTS public.api_quota_usage ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  REVOKE ALL ON public.api_quota_usage FROM anon, authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;

-- 2. OSM Nominatim Geocode & Reverse-Geocode Cache (ODbL compliant, 30-day TTL; Mapbox excluded)
CREATE TABLE IF NOT EXISTS public.osm_geocode_cache (
  cache_key VARCHAR(255) PRIMARY KEY,
  lookup_type VARCHAR(16) NOT NULL CHECK (lookup_type IN ('search', 'reverse')),
  response_json JSONB NOT NULL,
  source_provider VARCHAR(32) NOT NULL DEFAULT 'osm' CHECK (source_provider IN ('osm', 'nominatim')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_osm_geocode_cache_expires
  ON public.osm_geocode_cache (expires_at);

ALTER TABLE IF EXISTS public.osm_geocode_cache ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  REVOKE ALL ON public.osm_geocode_cache FROM anon, authenticated;
EXCEPTION
  WHEN undefined_object THEN NULL;
END $$;

-- 3. Nearby Amenities Cache Metadata & Widen Constraints for Overpass Hotels
ALTER TABLE IF EXISTS public.locations
  ADD COLUMN IF NOT EXISTS amenities_cached_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS amenities_source VARCHAR(32) DEFAULT 'osm_overpass',
  ADD COLUMN IF NOT EXISTS amenities_radius_m INT DEFAULT 5000;

ALTER TABLE IF EXISTS public.location_amenities
  ADD COLUMN IF NOT EXISTS amenities_cached_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS amenities_source VARCHAR(32) DEFAULT 'osm_overpass',
  ADD COLUMN IF NOT EXISTS amenities_radius_m INT DEFAULT 5000;

ALTER TABLE IF EXISTS public.location_amenities
  DROP CONSTRAINT IF EXISTS location_amenities_type_check;
ALTER TABLE IF EXISTS public.location_amenities
  ADD CONSTRAINT location_amenities_type_check
  CHECK (amenity_type IN ('hospital', 'police_station', 'petrol_bunk', 'hotel'));

ALTER TABLE IF EXISTS public.location_amenities
  DROP CONSTRAINT IF EXISTS location_amenities_source_check;
ALTER TABLE IF EXISTS public.location_amenities
  ADD CONSTRAINT location_amenities_source_check
  CHECK (source IN ('manual', 'osm_overpass', 'osm', 'mapbox'));
