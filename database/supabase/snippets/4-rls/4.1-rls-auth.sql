-- =============================================================================
-- 4.1 ACCOUNTS
--    PROFILES
--      read   : your own row (even if deactivated, so the app can say so), admins read all
--      update : your own row while active (the TF_PROFILES_GUARD trigger limits you to name,
--               gender and notification preference), super admin any row
--      insert : never from the app (the auth.users trigger does it)
--      delete : never from the app
--    Role / status changes go through FN_SET_USER_ROLE / FN_SET_USER_ACTIVE.
-- =============================================================================

SELECT FN_SETUP_RLS('PROFILES', 'none');

CREATE POLICY profiles_read ON PROFILES
    FOR SELECT TO authenticated
    USING (PROFILE_ID = (SELECT auth.uid()) OR (SELECT FN_HAS_ROLE('{A,S}')));

CREATE POLICY profiles_update_self ON PROFILES
    FOR UPDATE TO authenticated
    USING (PROFILE_ID = (SELECT auth.uid()) AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL)
    WITH CHECK (PROFILE_ID = (SELECT auth.uid()));

CREATE POLICY profiles_update_super ON PROFILES
    FOR UPDATE TO authenticated
    USING ((SELECT FN_HAS_ROLE('{S}')))
    WITH CHECK ((SELECT FN_HAS_ROLE('{S}')));

-- Guests get no access to PROFILES at all.
REVOKE ALL ON PROFILES FROM anon;

-- Signed-in users never insert or delete profiles (the auth.users trigger / super admin own it).
REVOKE INSERT, DELETE, TRUNCATE ON PROFILES FROM authenticated;

-- A user can edit only these profile columns (the trigger enforces the same, this is the
-- belt to its braces). Admins change ROLE / IS_ACTIVE through the FN_SET_USER_* functions.
REVOKE UPDATE ON PROFILES FROM authenticated;
GRANT UPDATE (DISP_NAME, GENDER, NOTIF_PAUSED, IC) ON PROFILES TO authenticated;
    -- IC may be set once (the trigger rejects changing an IC that is already saved).
    -- MYDIGITAL_ID is not editable here: it is set by the MyDigitalID sign-in (service role).
