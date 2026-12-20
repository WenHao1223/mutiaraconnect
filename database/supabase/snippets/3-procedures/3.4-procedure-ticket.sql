-- =============================================================================
-- 3.4 TICKETS & FEEDBACK
--
--    Who can do what
--      * Anyone (guest or signed in) submits a ticket or feedback through
--        FN_SUBMIT_TICKET / FN_SUBMIT_FEEDBACK. There is NO direct INSERT policy, so
--        every field is validated here, and a guest cannot pretend to be someone else.
--      * Anyone can look a ticket up by its public id with FN_TRACK_TICKET. It returns the
--        progress only: no description, photos, or reporter, because ids are sequential
--        and therefore guessable.
--      * Admins (A, S) add progress updates with FN_ADD_TICKET_UPDATE.
--
--    Flood guard: guests are limited to V_GUEST_LIMIT submissions per hour in total. This
--    protects the table, not a single IP; put per-IP limits at the edge (Supabase / Vercel
--    rate limiting) if you need them.
-- =============================================================================

-- The latest update always decides the ticket's status and "last updated" time.
CREATE OR REPLACE FUNCTION TF_TICKET_UPDATES_SYNC()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    UPDATE TICKETS T
       SET STATUS = L.STATUS,
           UPDATED_AT = L.AT
      FROM (SELECT STATUS, AT
              FROM TICKET_UPDATES
             WHERE TICKET_ID = NEW.TICKET_ID
             ORDER BY AT DESC, UPDATE_ID DESC
             LIMIT 1) L
     WHERE T.TICKET_ID = NEW.TICKET_ID;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS TR_TICKET_UPDATES_SYNC ON TICKET_UPDATES;
CREATE TRIGGER TR_TICKET_UPDATES_SYNC AFTER INSERT ON TICKET_UPDATES
    FOR EACH ROW EXECUTE FUNCTION TF_TICKET_UPDATES_SYNC();

-- -----------------------------------------------------------------------------
-- Submit a ticket. Returns the public id (e.g. FB-3001).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_SUBMIT_TICKET(
    P_CATEGORY TEXT,
    P_LOCATION TEXT,
    P_DESCRIPTION TEXT,
    P_LATITUDE NUMERIC DEFAULT NULL,
    P_LONGITUDE NUMERIC DEFAULT NULL,
    P_PREMISE_ID TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_USER UUID := auth.uid();
    V_ROLE TEXT := FN_CURRENT_ROLE();
    V_GUEST_LIMIT CONSTANT INT := 30;
    V_ID TEXT;
BEGIN
    -- A signed-in but deactivated account is not a guest.
    IF V_USER IS NOT NULL AND V_ROLE IS NULL THEN
        RAISE EXCEPTION 'This account is deactivated.' USING ERRCODE = '42501';
    END IF;

    IF V_USER IS NULL AND
       (SELECT COUNT(*) FROM TICKETS
         WHERE SUBMITTED_BY IS NULL AND SUBMITTED_AT > NOW() - INTERVAL '1 hour') >= V_GUEST_LIMIT THEN
        RAISE EXCEPTION 'Too many anonymous reports right now. Please sign in or try again later.'
            USING ERRCODE = '54000';
    END IF;

    IF P_CATEGORY IS NULL OR P_CATEGORY NOT IN
       ('noise', 'dust', 'traffic', 'pedestrian_access', 'business_access', 'safety', 'other') THEN
        RAISE EXCEPTION 'Choose a valid category.' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_LOCATION, ''))) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'Location is required (up to 200 characters).' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_DESCRIPTION, ''))) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'Description is required (up to 2000 characters).' USING ERRCODE = '22023';
    END IF;
    IF (P_LATITUDE IS NULL) <> (P_LONGITUDE IS NULL)
       OR P_LATITUDE NOT BETWEEN -90 AND 90 OR P_LONGITUDE NOT BETWEEN -180 AND 180 THEN
        RAISE EXCEPTION 'Invalid map position.' USING ERRCODE = '22023';
    END IF;

    -- A premise can be named only by its own signed-in owner.
    IF P_PREMISE_ID IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM BUSINESS_PREMISES
         WHERE PREMISE_ID = P_PREMISE_ID AND OWNER_ID = V_USER AND IS_ACTIVE) THEN
        RAISE EXCEPTION 'That premise is not registered to your account.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO TICKETS (CATEGORY, LOCATION, LATITUDE, LONGITUDE, DESCRIPTION, SUBMITTED_BY, PREMISE_ID)
    VALUES (P_CATEGORY, btrim(P_LOCATION), P_LATITUDE, P_LONGITUDE, btrim(P_DESCRIPTION), V_USER, P_PREMISE_ID)
    RETURNING TICKET_ID INTO V_ID;

    INSERT INTO TICKET_UPDATES (TICKET_ID, STATUS, MESSAGE, BY_LABEL)
    VALUES (V_ID, 'received', 'We have received your ticket.', 'System');

    PERFORM FN_NOTIFY(V_USER, 'ticket_submitted', 'Ticket submitted',
        format('Your ticket %s was received. We will keep you posted here.', V_ID),
        'tickets', V_ID, P_PREMISE_ID);

    RETURN V_ID;
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SUBMIT_TICKET(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION FN_SUBMIT_TICKET(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT) TO anon, authenticated;

-- Register a photo already uploaded to storage (ticket-photos/<ticket id>/<file>).
-- Signed-in reporters only, on their own ticket, up to 5 photos.
CREATE OR REPLACE FUNCTION FN_ATTACH_TICKET_PHOTO(P_TICKET_ID TEXT, P_FILE_PATH TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF FN_CURRENT_ROLE() IS NULL THEN
        RAISE EXCEPTION 'Sign in to attach photos.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM TICKETS WHERE TICKET_ID = P_TICKET_ID AND SUBMITTED_BY = auth.uid()) THEN
        RAISE EXCEPTION 'You can only add photos to your own ticket.' USING ERRCODE = '42501';
    END IF;
    IF P_FILE_PATH IS NULL OR P_FILE_PATH !~ ('^' || P_TICKET_ID || '/[A-Za-z0-9._-]{1,100}$') THEN
        RAISE EXCEPTION 'Invalid photo path.' USING ERRCODE = '22023';
    END IF;
    IF (SELECT COUNT(*) FROM TICKET_PHOTOS WHERE TICKET_ID = P_TICKET_ID) >= 5 THEN
        RAISE EXCEPTION 'A ticket can have at most 5 photos.' USING ERRCODE = '54000';
    END IF;

    INSERT INTO TICKET_PHOTOS (TICKET_ID, FILE_PATH) VALUES (P_TICKET_ID, P_FILE_PATH);
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_ATTACH_TICKET_PHOTO(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_ATTACH_TICKET_PHOTO(TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- Public tracking by id. Progress only (see the header).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_TRACK_TICKET(P_TICKET_ID TEXT)
RETURNS TABLE (
    TICKET_ID TEXT,
    CATEGORY TEXT,
    LOCATION TEXT,
    STATUS TEXT,
    SUBMITTED_AT TIMESTAMPTZ,
    UPDATED_AT TIMESTAMPTZ,
    UPDATES JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT T.TICKET_ID, T.CATEGORY, T.LOCATION, T.STATUS, T.SUBMITTED_AT, T.UPDATED_AT,
           COALESCE((SELECT jsonb_agg(jsonb_build_object(
                          'status', U.STATUS, 'message', U.MESSAGE, 'by', U.BY_LABEL, 'at', U.AT)
                      ORDER BY U.AT)
                       FROM TICKET_UPDATES U WHERE U.TICKET_ID = T.TICKET_ID), '[]'::JSONB)
      FROM TICKETS T
     WHERE T.TICKET_ID = upper(btrim(P_TICKET_ID));
$$;

REVOKE EXECUTE ON FUNCTION FN_TRACK_TICKET(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION FN_TRACK_TICKET(TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- Admin: add a progress update. Status only moves forward (received -> under_review ->
-- in_progress -> resolved); the same status is allowed for a plain progress note.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_ADD_TICKET_UPDATE(
    P_TICKET_ID TEXT,
    P_STATUS TEXT,
    P_MESSAGE TEXT,
    P_BY_LABEL TEXT DEFAULT 'Community Liaison'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_ORDER CONSTANT TEXT[] := ARRAY['received', 'under_review', 'in_progress', 'resolved'];
    V_TICKET TICKETS%ROWTYPE;
BEGIN
    IF NOT FN_HAS_ROLE('{A,S}') THEN
        RAISE EXCEPTION 'Only admins can update tickets.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO V_TICKET FROM TICKETS WHERE TICKET_ID = P_TICKET_ID FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ticket % not found.', P_TICKET_ID USING ERRCODE = 'P0002';
    END IF;
    IF P_STATUS IS NULL OR NOT (P_STATUS = ANY (V_ORDER)) THEN
        RAISE EXCEPTION 'Unknown status.' USING ERRCODE = '22023';
    END IF;
    IF array_position(V_ORDER, P_STATUS) < array_position(V_ORDER, V_TICKET.STATUS) THEN
        RAISE EXCEPTION 'A ticket cannot move back from % to %.', V_TICKET.STATUS, P_STATUS USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_MESSAGE, ''))) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'A message of up to 1000 characters is required.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO TICKET_UPDATES (TICKET_ID, STATUS, MESSAGE, BY_LABEL, BY_ID)
    VALUES (P_TICKET_ID, P_STATUS, btrim(P_MESSAGE), left(COALESCE(NULLIF(btrim(P_BY_LABEL), ''), 'Community Liaison'), 80), auth.uid());

    IF P_STATUS <> V_TICKET.STATUS THEN
        PERFORM FN_WRITE_AUDIT('ticket_status',
            format('Ticket %s moved from %s to %s.', P_TICKET_ID, V_TICKET.STATUS, P_STATUS));
    END IF;

    PERFORM FN_NOTIFY(V_TICKET.SUBMITTED_BY,
        CASE WHEN P_STATUS = 'resolved' THEN 'ticket_resolved' ELSE 'ticket_updated' END,
        CASE WHEN P_STATUS = 'resolved' THEN 'Ticket resolved' ELSE 'Ticket updated' END,
        format('Ticket %s: %s', P_TICKET_ID, btrim(P_MESSAGE)),
        'tickets', P_TICKET_ID, V_TICKET.PREMISE_ID);
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_ADD_TICKET_UPDATE(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_ADD_TICKET_UPDATE(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- Feedback (general comments, separate from tracked tickets)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_SUBMIT_FEEDBACK(P_CATEGORY TEXT, P_MESSAGE TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_USER UUID := auth.uid();
    V_GUEST_LIMIT CONSTANT INT := 30;
    V_ID TEXT;
BEGIN
    IF V_USER IS NOT NULL AND FN_CURRENT_ROLE() IS NULL THEN
        RAISE EXCEPTION 'This account is deactivated.' USING ERRCODE = '42501';
    END IF;
    IF V_USER IS NULL AND
       (SELECT COUNT(*) FROM FEEDBACK
         WHERE SUBMITTED_BY IS NULL AND SUBMITTED_AT > NOW() - INTERVAL '1 hour') >= V_GUEST_LIMIT THEN
        RAISE EXCEPTION 'Too many anonymous messages right now. Please try again later.' USING ERRCODE = '54000';
    END IF;
    IF P_CATEGORY IS NULL OR P_CATEGORY NOT IN ('compliment', 'complaint', 'suggestion') THEN
        RAISE EXCEPTION 'Choose a valid category.' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_MESSAGE, ''))) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'A message of up to 2000 characters is required.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO FEEDBACK (CATEGORY, MESSAGE, SUBMITTED_BY)
    VALUES (P_CATEGORY, btrim(P_MESSAGE), V_USER)
    RETURNING FEEDBACK_ID INTO V_ID;

    RETURN V_ID;
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SUBMIT_FEEDBACK(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION FN_SUBMIT_FEEDBACK(TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- Public "recently resolved" list (a function, not a view, so guests get a fixed safe subset
-- while TICKETS itself stays closed to them). No reporter, no description, no photos.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_PUBLIC_RESOLVED_TICKETS(P_LIMIT INT DEFAULT 10)
RETURNS TABLE (
    TICKET_ID TEXT,
    CATEGORY TEXT,
    LOCATION TEXT,
    SUBMITTED_AT TIMESTAMPTZ,
    RESOLVED_AT TIMESTAMPTZ,
    RESOLUTION TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT T.TICKET_ID, T.CATEGORY, T.LOCATION, T.SUBMITTED_AT, T.UPDATED_AT,
           (SELECT U.MESSAGE FROM TICKET_UPDATES U
             WHERE U.TICKET_ID = T.TICKET_ID AND U.STATUS = 'resolved'
             ORDER BY U.AT DESC LIMIT 1)
      FROM TICKETS T
     WHERE T.STATUS = 'resolved'
     ORDER BY T.UPDATED_AT DESC
     LIMIT LEAST(GREATEST(COALESCE(P_LIMIT, 10), 1), 50);
$$;

REVOKE EXECUTE ON FUNCTION FN_PUBLIC_RESOLVED_TICKETS(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION FN_PUBLIC_RESOLVED_TICKETS(INT) TO anon, authenticated;
