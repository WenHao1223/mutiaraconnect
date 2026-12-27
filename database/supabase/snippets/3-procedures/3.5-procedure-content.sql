-- =============================================================================
-- 3.5 CONTENT: CLOSURES, ANNOUNCEMENTS, SCHEDULE (audit + notices)
--
--    Admins (A, S) write these tables directly through RLS (4.5); the triggers below
--    stamp who did it and record the audit trail, so the app cannot forget to.
--    Public reading is open to everyone, see 4.5.
-- =============================================================================

-- Fill CREATED_BY / UPDATED_BY from the session when the app leaves them out, and stop an
-- admin writing someone else's id.
CREATE OR REPLACE FUNCTION TF_STAMP_AUTHOR()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    V_COL TEXT := TG_ARGV[0];
    V_LABEL TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN NEW; -- seed / service role
    END IF;

    SELECT DISP_NAME INTO V_LABEL FROM PROFILES WHERE PROFILE_ID = auth.uid();

    IF V_COL = 'CREATED_BY' THEN
        NEW.CREATED_BY := auth.uid();
        IF NEW.CREATED_BY_LABEL IS NULL OR btrim(NEW.CREATED_BY_LABEL) = '' THEN
            NEW.CREATED_BY_LABEL := COALESCE(V_LABEL, 'Admin');
        END IF;
    ELSE
        NEW.UPDATED_BY := auth.uid();
        IF NEW.UPDATED_BY_LABEL IS NULL OR btrim(NEW.UPDATED_BY_LABEL) = '' THEN
            NEW.UPDATED_BY_LABEL := COALESCE(V_LABEL, 'Admin');
        END IF;
        NEW.UPDATED_AT := NOW();
    END IF;
    RETURN NEW;
END;
$$;

-- BEFORE INSERT only: CREATED_BY must not be rewritten on later edits.
DROP TRIGGER IF EXISTS TR_CLOSURES_AUTHOR ON ROAD_CLOSURES;
CREATE TRIGGER TR_CLOSURES_AUTHOR BEFORE INSERT ON ROAD_CLOSURES
    FOR EACH ROW EXECUTE FUNCTION TF_STAMP_AUTHOR('CREATED_BY');

DROP TRIGGER IF EXISTS TR_ANNOUNCEMENTS_AUTHOR ON ANNOUNCEMENTS;
CREATE TRIGGER TR_ANNOUNCEMENTS_AUTHOR BEFORE INSERT ON ANNOUNCEMENTS
    FOR EACH ROW EXECUTE FUNCTION TF_STAMP_AUTHOR('CREATED_BY');

DROP TRIGGER IF EXISTS TR_SCHEDULES_AUTHOR ON CONSTRUCTION_SCHEDULES;
CREATE TRIGGER TR_SCHEDULES_AUTHOR BEFORE INSERT OR UPDATE ON CONSTRUCTION_SCHEDULES
    FOR EACH ROW EXECUTE FUNCTION TF_STAMP_AUTHOR('UPDATED_BY');

CREATE OR REPLACE FUNCTION TF_ANNOUNCEMENTS_TOUCH()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.UPDATED_AT := NOW();
    RETURN NEW;
END;
$$;

-- Only a change to what people read counts as an update; pinning does not.
DROP TRIGGER IF EXISTS TR_ANNOUNCEMENTS_TOUCH ON ANNOUNCEMENTS;
CREATE TRIGGER TR_ANNOUNCEMENTS_TOUCH BEFORE UPDATE ON ANNOUNCEMENTS
    FOR EACH ROW WHEN ((OLD.TITLE, OLD.BODY, OLD.TYPE, OLD.AREA, OLD.LETTER_PATH)
        IS DISTINCT FROM (NEW.TITLE, NEW.BODY, NEW.TYPE, NEW.AREA, NEW.LETTER_PATH))
    EXECUTE FUNCTION TF_ANNOUNCEMENTS_TOUCH();

-- -----------------------------------------------------------------------------
-- Audit trail (only when a signed-in user did it: seed and service-role writes are not logged)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION TF_AUDIT_CONTENT()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_ROW JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN NULL;
    END IF;

    IF TG_TABLE_NAME = 'road_closures' THEN
        IF TG_OP = 'INSERT' THEN
            PERFORM FN_WRITE_AUDIT('closure_create',
                format('Created %s %s (“%s”).', NEW.KIND, NEW.CLOSURE_ID, NEW.TITLE));
        ELSIF NEW.STATUS IS DISTINCT FROM OLD.STATUS THEN
            PERFORM FN_WRITE_AUDIT('closure_status',
                format('%s %s changed from %s to %s.', initcap(NEW.KIND), NEW.CLOSURE_ID, OLD.STATUS, NEW.STATUS));
        END IF;

    ELSIF TG_TABLE_NAME = 'announcements' THEN
        V_ROW := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
        PERFORM FN_WRITE_AUDIT(CASE WHEN V_ROW ->> 'source_closure_id' IS NULL THEN 'announcement' ELSE 'business_notice' END,
            format('%s announcement %s (“%s”).',
                   CASE TG_OP WHEN 'INSERT' THEN 'Published' WHEN 'UPDATE' THEN 'Updated' ELSE 'Deleted' END,
                   V_ROW ->> 'announcement_id', V_ROW ->> 'title'));

    ELSIF TG_TABLE_NAME = 'construction_schedules' THEN
        V_ROW := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
        PERFORM FN_WRITE_AUDIT(CASE TG_OP WHEN 'INSERT' THEN 'schedule_create' ELSE 'schedule_update' END,
            format('%s work package %s (“%s”).',
                   CASE TG_OP WHEN 'INSERT' THEN 'Created' WHEN 'UPDATE' THEN 'Updated' ELSE 'Deleted' END,
                   V_ROW ->> 'schedule_id', V_ROW ->> 'title'));

    ELSIF TG_TABLE_NAME = 'lrt_stations' THEN
        PERFORM FN_WRITE_AUDIT('station_update',
            format('Updated latest works of %s %s (“%s”).', NEW.CODE, NEW.NAME, NEW.CURRENT_PHASE));
    END IF;

    RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION TF_AUDIT_CONTENT() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS TR_CLOSURES_AUDIT ON ROAD_CLOSURES;
CREATE TRIGGER TR_CLOSURES_AUDIT AFTER INSERT OR UPDATE ON ROAD_CLOSURES
    FOR EACH ROW EXECUTE FUNCTION TF_AUDIT_CONTENT();

DROP TRIGGER IF EXISTS TR_ANNOUNCEMENTS_AUDIT ON ANNOUNCEMENTS;
CREATE TRIGGER TR_ANNOUNCEMENTS_AUDIT AFTER INSERT OR UPDATE OR DELETE ON ANNOUNCEMENTS
    FOR EACH ROW EXECUTE FUNCTION TF_AUDIT_CONTENT();

DROP TRIGGER IF EXISTS TR_SCHEDULES_AUDIT ON CONSTRUCTION_SCHEDULES;
CREATE TRIGGER TR_SCHEDULES_AUDIT AFTER INSERT OR UPDATE OR DELETE ON CONSTRUCTION_SCHEDULES
    FOR EACH ROW EXECUTE FUNCTION TF_AUDIT_CONTENT();

DROP TRIGGER IF EXISTS TR_STATIONS_AUDIT ON LRT_STATIONS;
CREATE TRIGGER TR_STATIONS_AUDIT AFTER UPDATE ON LRT_STATIONS
    FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*)
    EXECUTE FUNCTION TF_AUDIT_CONTENT();

-- -----------------------------------------------------------------------------
-- Every road closure belongs to a schedule, so a schedule that still has one cannot be deleted.
-- Its stations, access notices and announcements are only unlinked (ON DELETE CASCADE).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION TF_SCHEDULES_CHECK_DELETE()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    V_CLOSURES TEXT;
BEGIN
    SELECT string_agg(C.CLOSURE_ID, ', ' ORDER BY C.CLOSURE_ID) INTO V_CLOSURES
      FROM SCHEDULE_CLOSURES X
      JOIN ROAD_CLOSURES C ON C.CLOSURE_ID = X.CLOSURE_ID
     WHERE X.SCHEDULE_ID = OLD.SCHEDULE_ID AND C.KIND = 'closure';
    IF V_CLOSURES IS NOT NULL THEN
        RAISE EXCEPTION 'Move these road closures to another schedule first: %.', V_CLOSURES;
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS TR_SCHEDULES_CHECK_DELETE ON CONSTRUCTION_SCHEDULES;
CREATE TRIGGER TR_SCHEDULES_CHECK_DELETE BEFORE DELETE ON CONSTRUCTION_SCHEDULES
    FOR EACH ROW EXECUTE FUNCTION TF_SCHEDULES_CHECK_DELETE();

-- -----------------------------------------------------------------------------
-- Tell the business owners near a closure / access notice ("premise_access").
-- Call once after creating the closure. Returns how many owners were notified.
-- Distance is worked out here, not stored on the closure.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_NOTIFY_NEARBY_PREMISES(P_CLOSURE_ID TEXT, P_RADIUS_M DOUBLE PRECISION DEFAULT 250)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_C ROAD_CLOSURES%ROWTYPE;
    V_COUNT INT := 0;
    V_P RECORD;
BEGIN
    IF NOT FN_HAS_ROLE('{A,S}') THEN
        RAISE EXCEPTION 'Only admins can send access notices.' USING ERRCODE = '42501';
    END IF;
    IF P_RADIUS_M IS NULL OR P_RADIUS_M NOT BETWEEN 1 AND 5000 THEN
        RAISE EXCEPTION 'Radius must be between 1 and 5000 metres.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO V_C FROM ROAD_CLOSURES WHERE CLOSURE_ID = P_CLOSURE_ID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Closure not found.' USING ERRCODE = 'P0002';
    END IF;

    FOR V_P IN
        SELECT PREMISE_ID, OWNER_ID, NAME
          FROM BUSINESS_PREMISES
         WHERE IS_ACTIVE AND OWNER_ID IS NOT NULL
           AND FN_DISTANCE_M(LATITUDE::DOUBLE PRECISION, LONGITUDE::DOUBLE PRECISION,
                             V_C.LATITUDE::DOUBLE PRECISION, V_C.LONGITUDE::DOUBLE PRECISION) <= P_RADIUS_M
    LOOP
        PERFORM FN_NOTIFY(V_P.OWNER_ID, 'premise_access',
            format('%s near %s', V_C.TITLE, V_P.NAME),
            concat_ws(' · ', NULLIF(V_C.REASON, ''), 'Access: ' || NULLIF(V_C.ALTERNATIVE, ''),
                'Until ' || to_char(V_C.END_AT AT TIME ZONE 'Asia/Kuala_Lumpur', 'FMDD Mon YYYY')),
            'business', V_C.CLOSURE_ID, V_P.PREMISE_ID);
        V_COUNT := V_COUNT + 1;
    END LOOP;

    RETURN V_COUNT;
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_NOTIFY_NEARBY_PREMISES(TEXT, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_NOTIFY_NEARBY_PREMISES(TEXT, DOUBLE PRECISION) TO authenticated;
