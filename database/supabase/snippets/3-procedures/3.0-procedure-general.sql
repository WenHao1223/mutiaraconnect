-- =============================================================================
-- 3.0 GENERAL HELPERS
--    Shared functions used by the triggers / procedures in 3.1 to 3.6.
--    Run order: 1-create-tables -> 2-create-indexes -> 3.0 -> 3.1 -> ... -> 3.6
--
--    Naming:
--      FN_*  function (callable from the app with supabase.rpc('fn_...'))
--      TF_*  trigger function
--      TR_*  trigger
--    Unquoted names are stored lowercase, e.g. FN_SUBMIT_TICKET -> fn_submit_ticket.
--
--    Security rules used by every function below:
--      * SET search_path = public on every function (stops search_path hijacking).
--      * SECURITY DEFINER only where the caller could not do the work through RLS;
--        such functions check the caller's role themselves first.
--      * EXECUTE is revoked from PUBLIC and anon, then granted back one by one.
-- =============================================================================

-- Project time zone: closure hours, "today" and display dates are Penang time, not the
-- server's UTC.
CREATE OR REPLACE FUNCTION FN_APP_TZ()
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT 'Asia/Kuala_Lumpur'::TEXT;
$$;

CREATE OR REPLACE FUNCTION FN_APP_TODAY()
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT (NOW() AT TIME ZONE FN_APP_TZ())::DATE;
$$;

-- Keeps UPDATED_AT current. Attach with
--   CREATE TRIGGER ... BEFORE UPDATE ON <table> FOR EACH ROW EXECUTE FUNCTION TF_SET_UPDATED_AT();
CREATE OR REPLACE FUNCTION TF_SET_UPDATED_AT()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.UPDATED_AT := NOW();
    RETURN NEW;
END;
$$;

-- Great-circle distance in metres between two points (haversine). Used to find the
-- businesses near a road closure; it is worked out on read, never stored.
CREATE OR REPLACE FUNCTION FN_DISTANCE_M(
    P_LAT1 DOUBLE PRECISION, P_LNG1 DOUBLE PRECISION,
    P_LAT2 DOUBLE PRECISION, P_LNG2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
    SELECT 2 * 6371000 * asin(sqrt(
        power(sin(radians(P_LAT2 - P_LAT1) / 2), 2)
        + cos(radians(P_LAT1)) * cos(radians(P_LAT2)) * power(sin(radians(P_LNG2 - P_LNG1) / 2), 2)
    ));
$$;

-- Is a daily window (HOURS_FROM..HOURS_TO, overnight when TO < FROM) open at this instant?
-- NULL window = all day.
CREATE OR REPLACE FUNCTION FN_IN_DAILY_WINDOW(P_AT TIMESTAMPTZ, P_FROM TIME, P_TO TIME)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT CASE
        WHEN P_FROM IS NULL OR P_TO IS NULL THEN TRUE
        WHEN P_FROM <= P_TO THEN (P_AT AT TIME ZONE FN_APP_TZ())::TIME >= P_FROM
                             AND (P_AT AT TIME ZONE FN_APP_TZ())::TIME <  P_TO
        ELSE (P_AT AT TIME ZONE FN_APP_TZ())::TIME >= P_FROM
          OR (P_AT AT TIME ZONE FN_APP_TZ())::TIME <  P_TO
    END;
$$;


