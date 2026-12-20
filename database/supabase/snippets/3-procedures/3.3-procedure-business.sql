-- =============================================================================
-- 3.3 BUSINESSES: APPLICATIONS, PREMISES, SUPPORT DESK
--
--    Flow
--      resident (R) --FN_SUBMIT_BUSINESS_APPLICATION('account')--> pending
--      admin (A/S)  --FN_REVIEW_APPLICATION(approve)-------------> role B + premise + notices
--      owner (B)    --FN_SUBMIT_BUSINESS_APPLICATION('premise')--> another shop (same review)
--      owner (B)    --FN_SUBMIT_SUPPORT_REQUEST-----------------> admin replies
--
--    Uploads: the browser uploads each supporting file to the private "business-documents"
--    bucket under <user id>/..., then passes {name, path} pairs here. The storage policy
--    (8-storage.sql) only lets a user write into their own folder, and this function
--    rejects any path outside it.
-- =============================================================================

CREATE OR REPLACE FUNCTION FN_SUBMIT_BUSINESS_APPLICATION(
    P_KIND TEXT,
    P_BUSINESS_NAME TEXT,
    P_REG_NO TEXT,
    P_BUSINESS_TYPE TEXT,
    P_CONTACT_PHONE TEXT,
    P_ADDRESS TEXT,
    P_LATITUDE NUMERIC,
    P_LONGITUDE NUMERIC,
    P_DOCUMENTS JSONB DEFAULT '[]'::JSONB   -- [{"name": "ssm.pdf", "path": "<user id>/ssm.pdf"}]
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_USER UUID := auth.uid();
    V_ROLE TEXT := FN_CURRENT_ROLE();
    V_ID TEXT;
    V_DOC JSONB;
    V_NAME TEXT;
    V_PATH TEXT;
    V_SEEN_PATHS TEXT[] := ARRAY[]::TEXT[];
    V_DOC_COUNT INT;
BEGIN
    IF V_ROLE IS NULL THEN
        RAISE EXCEPTION 'Sign in to apply.' USING ERRCODE = '42501';
    END IF;
    IF P_KIND = 'account' AND V_ROLE <> 'R' THEN
        RAISE EXCEPTION 'Only a resident account can apply for a business account.' USING ERRCODE = '42501';
    ELSIF P_KIND = 'premise' AND V_ROLE <> 'B' THEN
        RAISE EXCEPTION 'Only a business account can register another premise.' USING ERRCODE = '42501';
    ELSIF P_KIND NOT IN ('account', 'premise') THEN
        RAISE EXCEPTION 'Unknown application type.' USING ERRCODE = '22023';
    END IF;

    IF char_length(btrim(COALESCE(P_BUSINESS_NAME, ''))) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'Business name is required (up to 120 characters).' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_REG_NO, ''))) NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'SSM registration number is required.' USING ERRCODE = '22023';
    END IF;
    IF P_BUSINESS_TYPE IS NULL OR P_BUSINESS_TYPE NOT IN
       ('food_beverage', 'retail', 'services', 'health', 'lodging', 'other') THEN
        RAISE EXCEPTION 'Choose a valid business type.' USING ERRCODE = '22023';
    END IF;
    IF P_CONTACT_PHONE IS NULL OR P_CONTACT_PHONE !~ '^[0-9+() -]{7,20}$' THEN
        RAISE EXCEPTION 'Enter a valid contact phone number.' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_ADDRESS, ''))) NOT BETWEEN 1 AND 300 THEN
        RAISE EXCEPTION 'Premise address is required (up to 300 characters).' USING ERRCODE = '22023';
    END IF;
    IF P_LATITUDE IS NULL OR P_LONGITUDE IS NULL
       OR P_LATITUDE NOT BETWEEN -90 AND 90 OR P_LONGITUDE NOT BETWEEN -180 AND 180 THEN
        RAISE EXCEPTION 'Pin the premise on the map.' USING ERRCODE = '22023';
    END IF;
    IF P_DOCUMENTS IS NULL
       OR jsonb_typeof(P_DOCUMENTS) IS DISTINCT FROM 'array'
       OR jsonb_array_length(P_DOCUMENTS) NOT BETWEEN 1 AND 5 THEN
        RAISE EXCEPTION 'Attach between 1 and 5 supporting documents.' USING ERRCODE = '22023';
    END IF;
    FOR V_DOC IN SELECT * FROM jsonb_array_elements(P_DOCUMENTS) LOOP
        IF jsonb_typeof(V_DOC) IS DISTINCT FROM 'object'
           OR jsonb_typeof(V_DOC -> 'name') IS DISTINCT FROM 'string'
           OR jsonb_typeof(V_DOC -> 'path') IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'Invalid document reference.' USING ERRCODE = '22023';
        END IF;

        V_NAME := btrim(V_DOC ->> 'name');
        V_PATH := V_DOC ->> 'path';

        IF V_PATH !~ ('^' || V_USER::TEXT || '/[A-Za-z0-9._-]{1,150}$')
           OR split_part(V_PATH, '/', 2) IN ('.', '..')
           OR char_length(V_NAME) NOT BETWEEN 1 AND 150 THEN
            RAISE EXCEPTION 'Invalid document reference.' USING ERRCODE = '22023';
        END IF;
        IF V_PATH = ANY(V_SEEN_PATHS) THEN
            RAISE EXCEPTION 'Duplicate document reference.' USING ERRCODE = '22023';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM storage.objects
             WHERE bucket_id = 'business-documents'
               AND name = V_PATH
        ) THEN
            RAISE EXCEPTION 'Uploaded document could not be found. Please re-upload and try again.' USING ERRCODE = '22023';
        END IF;
        V_SEEN_PATHS := array_append(V_SEEN_PATHS, V_PATH);
    END LOOP;

    BEGIN
        INSERT INTO BUSINESS_APPLICATIONS (KIND, APPLICANT_ID, BUSINESS_NAME, REG_NO, BUSINESS_TYPE,
                                           CONTACT_PHONE, PREMISE_ADDRESS, LATITUDE, LONGITUDE)
        VALUES (P_KIND, V_USER, btrim(P_BUSINESS_NAME), btrim(P_REG_NO), P_BUSINESS_TYPE,
                btrim(P_CONTACT_PHONE), btrim(P_ADDRESS), P_LATITUDE, P_LONGITUDE)
        RETURNING APPLICATION_ID INTO V_ID;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'You already have a pending application for this registration number.' USING ERRCODE = '23505';
    END;

    BEGIN
        INSERT INTO APPLICATION_DOCUMENTS (APPLICATION_ID, FILE_NAME, FILE_PATH)
        SELECT V_ID, btrim(D ->> 'name'), D ->> 'path'
          FROM jsonb_array_elements(P_DOCUMENTS) D;
        GET DIAGNOSTICS V_DOC_COUNT = ROW_COUNT;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'One or more documents are already attached to another application.' USING ERRCODE = '23505';
    END;

    IF V_DOC_COUNT <> jsonb_array_length(P_DOCUMENTS) THEN
        RAISE EXCEPTION 'Could not save all supporting documents.' USING ERRCODE = '22023';
    END IF;

    PERFORM FN_NOTIFY(V_USER, 'application_submitted', 'Application submitted',
        format('Your application %s for %s is waiting for review.', V_ID, btrim(P_BUSINESS_NAME)),
        'application', V_ID);

    RETURN V_ID;
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SUBMIT_BUSINESS_APPLICATION(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_SUBMIT_BUSINESS_APPLICATION(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- Admin decision. One transaction: if any step fails nothing is half-applied, and a stale
-- screen cannot approve twice (the row is locked and must still be pending).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_REVIEW_APPLICATION(
    P_APPLICATION_ID TEXT,
    P_APPROVE BOOLEAN,
    P_REASON TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_APP BUSINESS_APPLICATIONS%ROWTYPE;
    V_APPLICANT PROFILES%ROWTYPE;
    V_PREMISE TEXT;
BEGIN
    IF NOT FN_HAS_ROLE('{A,S}') THEN
        RAISE EXCEPTION 'Only admins can review applications.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO V_APP FROM BUSINESS_APPLICATIONS WHERE APPLICATION_ID = P_APPLICATION_ID FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'This application is no longer available.' USING ERRCODE = 'P0002';
    END IF;
    IF V_APP.STATUS <> 'pending' THEN
        RAISE EXCEPTION 'This application has already been reviewed.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO V_APPLICANT FROM PROFILES WHERE PROFILE_ID = V_APP.APPLICANT_ID;

    IF NOT P_APPROVE THEN
        IF char_length(btrim(COALESCE(P_REASON, ''))) NOT BETWEEN 1 AND 500 THEN
            RAISE EXCEPTION 'Give a reason (up to 500 characters) when rejecting.' USING ERRCODE = '22023';
        END IF;

        UPDATE BUSINESS_APPLICATIONS
           SET STATUS = 'rejected', REJECTION_REASON = btrim(P_REASON),
               REVIEWED_BY = auth.uid(), REVIEWED_AT = NOW()
         WHERE APPLICATION_ID = P_APPLICATION_ID;

        PERFORM FN_NOTIFY(V_APP.APPLICANT_ID, 'application_rejected', 'Business application rejected',
            btrim(P_REASON), 'application', P_APPLICATION_ID);
        PERFORM FN_WRITE_AUDIT('business_application',
            format('Rejected %s (“%s”) for %s.', P_APPLICATION_ID, V_APP.BUSINESS_NAME, V_APPLICANT.EMAIL));
        RETURN;
    END IF;

    -- Approve. Never downgrade or sideways-move an admin: only a resident is upgraded.
    IF V_APP.KIND = 'account' THEN
        IF V_APPLICANT.ROLE <> 'R' THEN
            RAISE EXCEPTION 'The applicant is not a resident account, so it cannot be upgraded.' USING ERRCODE = '22023';
        END IF;
        PERFORM set_config('app.profile_guard_bypass', 'on', TRUE);
        UPDATE PROFILES SET ROLE = 'B' WHERE PROFILE_ID = V_APP.APPLICANT_ID;
        PERFORM set_config('app.profile_guard_bypass', 'off', TRUE);
        PERFORM FN_WRITE_AUDIT('role_change', format('%s became a business account (%s).', V_APPLICANT.EMAIL, P_APPLICATION_ID));
    ELSIF V_APPLICANT.ROLE <> 'B' THEN
        RAISE EXCEPTION 'The applicant is no longer a business account.' USING ERRCODE = '22023';
    END IF;

    V_PREMISE := 'BP-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8));
    INSERT INTO BUSINESS_PREMISES (PREMISE_ID, OWNER_ID, NAME, REG_NO, BUSINESS_TYPE, ADDRESS, LATITUDE, LONGITUDE)
    VALUES (V_PREMISE, V_APP.APPLICANT_ID, V_APP.BUSINESS_NAME, V_APP.REG_NO, V_APP.BUSINESS_TYPE,
            V_APP.PREMISE_ADDRESS, V_APP.LATITUDE, V_APP.LONGITUDE);

    UPDATE BUSINESS_APPLICATIONS
       SET STATUS = 'approved', REVIEWED_BY = auth.uid(), REVIEWED_AT = NOW()
     WHERE APPLICATION_ID = P_APPLICATION_ID;

    PERFORM FN_NOTIFY(V_APP.APPLICANT_ID,
        CASE V_APP.KIND WHEN 'account' THEN 'application_approved' ELSE 'premise_added' END,
        CASE V_APP.KIND WHEN 'account' THEN 'Business account approved' ELSE 'Premise added' END,
        format('Your application for %s was approved.%s', V_APP.BUSINESS_NAME,
               CASE V_APP.KIND WHEN 'account' THEN ' Open your Business Dashboard to continue.' ELSE '' END),
        CASE V_APP.KIND WHEN 'account' THEN 'application' ELSE 'business' END,
        P_APPLICATION_ID, V_PREMISE);

    PERFORM FN_WRITE_AUDIT('business_application',
        format('Approved %s (“%s”) for %s.', P_APPLICATION_ID, V_APP.BUSINESS_NAME, V_APPLICANT.EMAIL));
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_REVIEW_APPLICATION(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_REVIEW_APPLICATION(TEXT, BOOLEAN, TEXT) TO authenticated;

-- An owner removes one of their own premises (kept in the database, hidden from the app).
CREATE OR REPLACE FUNCTION FN_REMOVE_PREMISE(P_PREMISE_ID TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT FN_HAS_ROLE('{B}') THEN
        RAISE EXCEPTION 'Only a business account can remove a premise.' USING ERRCODE = '42501';
    END IF;

    UPDATE BUSINESS_PREMISES SET IS_ACTIVE = FALSE
     WHERE PREMISE_ID = P_PREMISE_ID AND OWNER_ID = auth.uid() AND IS_ACTIVE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'That premise is not registered to your account.' USING ERRCODE = '42501';
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_REMOVE_PREMISE(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_REMOVE_PREMISE(TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- Support desk
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_SUBMIT_SUPPORT_REQUEST(P_PREMISE_ID TEXT, P_TYPE TEXT, P_NOTE TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_ID TEXT;
BEGIN
    IF NOT FN_HAS_ROLE('{B}') THEN
        RAISE EXCEPTION 'Only business accounts can contact the support desk.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM BUSINESS_PREMISES
                    WHERE PREMISE_ID = P_PREMISE_ID AND OWNER_ID = auth.uid() AND IS_ACTIVE) THEN
        RAISE EXCEPTION 'That premise is not registered to your account.' USING ERRCODE = '42501';
    END IF;
    IF P_TYPE IS NULL OR P_TYPE NOT IN ('signage', 'delivery', 'parking') THEN
        RAISE EXCEPTION 'Choose a valid request type.' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_NOTE, ''))) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'Describe what you need (up to 1000 characters).' USING ERRCODE = '22023';
    END IF;

    INSERT INTO SUPPORT_REQUESTS (OWNER_ID, PREMISE_ID, TYPE, NOTE)
    VALUES (auth.uid(), P_PREMISE_ID, P_TYPE, btrim(P_NOTE))
    RETURNING REQUEST_ID INTO V_ID;

    PERFORM FN_NOTIFY(auth.uid(), 'support_submitted', 'Support request sent',
        format('Request %s was sent to the support desk.', V_ID), 'business', V_ID, P_PREMISE_ID);

    RETURN V_ID;
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SUBMIT_SUPPORT_REQUEST(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_SUBMIT_SUPPORT_REQUEST(TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION FN_REPLY_SUPPORT_REQUEST(P_REQUEST_ID TEXT, P_ARRANGED BOOLEAN, P_REPLY TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_REQ SUPPORT_REQUESTS%ROWTYPE;
BEGIN
    IF NOT FN_HAS_ROLE('{A,S}') THEN
        RAISE EXCEPTION 'Only admins can answer support requests.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO V_REQ FROM SUPPORT_REQUESTS WHERE REQUEST_ID = P_REQUEST_ID FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request not found.' USING ERRCODE = 'P0002';
    END IF;
    IF V_REQ.STATUS <> 'pending' THEN
        RAISE EXCEPTION 'This request has already been answered.' USING ERRCODE = '22023';
    END IF;
    IF char_length(btrim(COALESCE(P_REPLY, ''))) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'A reply of up to 1000 characters is required.' USING ERRCODE = '22023';
    END IF;

    UPDATE SUPPORT_REQUESTS
       SET STATUS = CASE WHEN P_ARRANGED THEN 'arranged' ELSE 'declined' END,
           REPLY = btrim(P_REPLY), REPLIED_BY = auth.uid(), REPLIED_AT = NOW()
     WHERE REQUEST_ID = P_REQUEST_ID;

    PERFORM FN_NOTIFY(V_REQ.OWNER_ID,
        CASE WHEN P_ARRANGED THEN 'support_arranged' ELSE 'support_declined' END,
        CASE WHEN P_ARRANGED THEN 'Support arranged' ELSE 'Support request declined' END,
        btrim(P_REPLY), 'business', P_REQUEST_ID, V_REQ.PREMISE_ID);

    PERFORM FN_WRITE_AUDIT('business_support',
        format('%s support request %s.', CASE WHEN P_ARRANGED THEN 'Arranged' ELSE 'Declined' END, P_REQUEST_ID));
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_REPLY_SUPPORT_REQUEST(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_REPLY_SUPPORT_REQUEST(TEXT, BOOLEAN, TEXT) TO authenticated;
