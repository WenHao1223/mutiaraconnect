-- =============================================================================
-- 3.6 NOTIFICATIONS & AUDIT WRITERS
--    Shared writers used by the procedures and triggers in 3.1, 3.3, 3.4 and 3.5.
--    Callers are other SECURITY DEFINER functions or triggers, never the app, so
--    EXECUTE is revoked from everyone.
-- =============================================================================

-- Append one audit row. The actor defaults to the signed-in user when not given.
CREATE OR REPLACE FUNCTION FN_WRITE_AUDIT(P_ACTION TEXT, P_DETAIL TEXT, P_ACTOR UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_ACTOR UUID := COALESCE(P_ACTOR, auth.uid());
    V_LABEL TEXT;
BEGIN
    SELECT COALESCE(EMAIL, DISP_NAME) INTO V_LABEL FROM PROFILES WHERE PROFILE_ID = V_ACTOR;
    INSERT INTO AUDIT_LOGS (ACTOR_ID, ACTOR_LABEL, ACTION, DETAIL)
    VALUES (V_ACTOR, COALESCE(V_LABEL, 'System'), P_ACTION, left(P_DETAIL, 1000));
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_WRITE_AUDIT(TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- Respects the recipient's "pause notifications" setting (PROFILES.NOTIF_PAUSED), except for
-- security notices (password_changed), which are always delivered.
CREATE OR REPLACE FUNCTION FN_NOTIFY(
    P_RECIPIENT UUID, P_TYPE TEXT, P_TITLE TEXT, P_BODY TEXT, P_DESTINATION TEXT,
    P_REFERENCE TEXT DEFAULT NULL, P_PREMISE TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF P_RECIPIENT IS NULL THEN
        RETURN;
    END IF;

    IF P_TYPE <> 'password_changed'
       AND EXISTS (SELECT 1 FROM PROFILES WHERE PROFILE_ID = P_RECIPIENT AND NOTIF_PAUSED) THEN
        RETURN;
    END IF;

    INSERT INTO NOTIFICATIONS (RECIPIENT_ID, TYPE, TITLE, BODY, DESTINATION, REFERENCE_ID, PREMISE_ID)
    VALUES (P_RECIPIENT, P_TYPE, P_TITLE, P_BODY, P_DESTINATION, P_REFERENCE, P_PREMISE);
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_NOTIFY(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
