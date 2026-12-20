-- =============================================================================
-- 3.1 ACCOUNTS: AUTH / ROLES / SESSIONS
--
--    ROLE: R resident, B business premise owner, A admin, S super admin
--
--    Account flow
--      1. The browser calls supabase.auth.signUp({ email, password, options: { data } }).
--      2. TR_AUTH_USERS_NEW_PROFILE (AFTER INSERT on auth.users) creates the PROFILES row
--         with ROLE 'R' ALWAYS. user_metadata is client-controlled, so the role is never
--         read from it.
--      3. A resident becomes a business owner only through FN_REVIEW_APPLICATION (3.3).
--      4. Only a super admin changes roles or deactivates accounts (FN_SET_USER_ROLE /
--         FN_SET_USER_ACTIVE), and never their own, so nobody can lock out the last admin
--         or promote themselves.
--
--    Sessions
--      Tokens are issued and refreshed by Supabase Auth (see supabase/config.jsonc).
--      This file adds the database side: a deactivated account loses every session at
--      once, and FN_CURRENT_ROLE() returns NULL for it, so every RLS policy denies it
--      immediately, even if its JWT has not expired yet.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- Role of the logged-in user (NULL for guests and deactivated accounts).
-- SECURITY DEFINER so RLS policies can call it without recursing into PROFILES' own RLS.
CREATE OR REPLACE FUNCTION FN_CURRENT_ROLE()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT P.ROLE
      FROM PROFILES P
     WHERE P.PROFILE_ID = auth.uid()
       AND P.IS_ACTIVE;
$$;

-- anon may call it too: it returns NULL for guests, and RLS policies on public tables call it,
-- so a guest's query would fail with "permission denied for function" otherwise.
REVOKE EXECUTE ON FUNCTION FN_CURRENT_ROLE() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION FN_CURRENT_ROLE() TO anon, authenticated;

-- TRUE when the logged-in user is active and has one of the given roles.
-- Use in policies as (SELECT FN_HAS_ROLE('{A,S}')) so it is evaluated once per statement.
CREATE OR REPLACE FUNCTION FN_HAS_ROLE(P_ROLES TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT COALESCE(FN_CURRENT_ROLE() = ANY (P_ROLES), FALSE);
$$;

REVOKE EXECUTE ON FUNCTION FN_HAS_ROLE(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION FN_HAS_ROLE(TEXT[]) TO anon, authenticated;

-- Digits only, so "900101-07-0001" and "900101070001" are the same IC.
CREATE OR REPLACE FUNCTION FN_NORMALIZE_IC(P_IC TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT NULLIF(regexp_replace(COALESCE(P_IC, ''), '[^0-9]', '', 'g'), '');
$$;

-- -----------------------------------------------------------------------------
-- Sign-up: auth.users -> PROFILES
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION TF_AUTH_USERS_NEW_PROFILE()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_NAME TEXT := btrim(COALESCE(NEW.raw_user_meta_data ->> 'name', ''));
    V_IC TEXT := FN_NORMALIZE_IC(NEW.raw_user_meta_data ->> 'ic');
    V_GENDER TEXT := upper(NEW.raw_user_meta_data ->> 'gender');
BEGIN
    IF NEW.email IS NULL THEN
        RETURN NEW; -- phone / anonymous users are not used by this app
    END IF;

    IF V_NAME = '' THEN
        V_NAME := split_part(NEW.email, '@', 1);
    END IF;

    -- Role is fixed here. Never copy it from metadata.
    INSERT INTO PROFILES (PROFILE_ID, EMAIL, ROLE, DISP_NAME, IC, GENDER)
    VALUES (
        NEW.id,
        lower(NEW.email),
        'R',
        left(V_NAME, 120),
        CASE WHEN V_IC ~ '^[0-9]{12}$' THEN V_IC END,
        CASE WHEN V_GENDER IN ('M', 'F') THEN V_GENDER END
    );

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION TF_AUTH_USERS_NEW_PROFILE() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS TR_AUTH_USERS_NEW_PROFILE ON auth.users;
CREATE TRIGGER TR_AUTH_USERS_NEW_PROFILE AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION TF_AUTH_USERS_NEW_PROFILE();

-- Keep PROFILES.EMAIL equal to the login email after a confirmed email change.
CREATE OR REPLACE FUNCTION TF_AUTH_USERS_SYNC_EMAIL()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.email IS NOT NULL THEN
        PERFORM set_config('app.profile_guard_bypass', 'on', TRUE);
        UPDATE PROFILES SET EMAIL = lower(NEW.email) WHERE PROFILE_ID = NEW.id;
        PERFORM set_config('app.profile_guard_bypass', 'off', TRUE);
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION TF_AUTH_USERS_SYNC_EMAIL() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS TR_AUTH_USERS_SYNC_EMAIL ON auth.users;
CREATE TRIGGER TR_AUTH_USERS_SYNC_EMAIL AFTER UPDATE OF email ON auth.users
    FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email)
    EXECUTE FUNCTION TF_AUTH_USERS_SYNC_EMAIL();

-- -----------------------------------------------------------------------------
-- Profile guard: users edit their own name / gender / preferences, nothing else.
--   * ROLE and IS_ACTIVE change only through the super-admin functions below (or the
--     definer function that approves a business application).
--   * IC, EMAIL and PROFILE_ID are fixed once set (birth date and age come from the IC).
--   Direct SQL (auth.uid() IS NULL: SQL editor, service_role, seed) is not restricted.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION TF_PROFILES_GUARD()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    V_BYPASS BOOLEAN := COALESCE(current_setting('app.profile_guard_bypass', TRUE), 'off') = 'on';
BEGIN
    IF auth.uid() IS NULL OR V_BYPASS THEN
        RETURN NEW;
    END IF;

    IF NEW.PROFILE_ID <> OLD.PROFILE_ID THEN
        RAISE EXCEPTION 'The account id cannot be changed.' USING ERRCODE = '42501';
    END IF;

    IF NEW.EMAIL IS DISTINCT FROM OLD.EMAIL THEN
        RAISE EXCEPTION 'Change your email through the account settings, not the profile.' USING ERRCODE = '42501';
    END IF;

    IF OLD.IC IS NOT NULL AND NEW.IC IS DISTINCT FROM OLD.IC THEN
        RAISE EXCEPTION 'The IC number cannot be edited once saved.' USING ERRCODE = '42501';
    END IF;

    IF NEW.ROLE IS DISTINCT FROM OLD.ROLE OR NEW.IS_ACTIVE IS DISTINCT FROM OLD.IS_ACTIVE THEN
        RAISE EXCEPTION 'Only a super admin can change a role or deactivate an account.' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS TR_PROFILES_GUARD ON PROFILES;
CREATE TRIGGER TR_PROFILES_GUARD BEFORE UPDATE ON PROFILES
    FOR EACH ROW EXECUTE FUNCTION TF_PROFILES_GUARD();

DROP TRIGGER IF EXISTS TR_PROFILES_UPDATED_AT ON PROFILES;
CREATE TRIGGER TR_PROFILES_UPDATED_AT BEFORE UPDATE ON PROFILES
    FOR EACH ROW EXECUTE FUNCTION TF_SET_UPDATED_AT();

-- -----------------------------------------------------------------------------
-- Super-admin procedures
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION FN_SET_USER_ROLE(P_PROFILE_ID UUID, P_ROLE TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_OLD TEXT;
    V_EMAIL TEXT;
BEGIN
    IF NOT FN_HAS_ROLE('{S}') THEN
        RAISE EXCEPTION 'Only a super admin can change roles.' USING ERRCODE = '42501';
    END IF;
    IF P_PROFILE_ID = auth.uid() THEN
        RAISE EXCEPTION 'You cannot change your own role.' USING ERRCODE = '42501';
    END IF;
    IF P_ROLE NOT IN ('R', 'B', 'A', 'S') THEN
        RAISE EXCEPTION 'Unknown role %.', P_ROLE USING ERRCODE = '22023';
    END IF;

    SELECT ROLE, EMAIL INTO V_OLD, V_EMAIL FROM PROFILES WHERE PROFILE_ID = P_PROFILE_ID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account not found.' USING ERRCODE = 'P0002';
    END IF;
    IF V_OLD = P_ROLE THEN
        RETURN;
    END IF;

    PERFORM set_config('app.profile_guard_bypass', 'on', TRUE); -- the checks above replace the guard
    UPDATE PROFILES SET ROLE = P_ROLE WHERE PROFILE_ID = P_PROFILE_ID;
    PERFORM set_config('app.profile_guard_bypass', 'off', TRUE);
    PERFORM FN_WRITE_AUDIT('role_change', format('Changed %s from %s to %s.', V_EMAIL, V_OLD, P_ROLE));
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SET_USER_ROLE(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_SET_USER_ROLE(UUID, TEXT) TO authenticated;

-- Deactivating also signs the user out of every device straight away.
CREATE OR REPLACE FUNCTION FN_SET_USER_ACTIVE(P_PROFILE_ID UUID, P_ACTIVE BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_EMAIL TEXT;
    V_WAS BOOLEAN;
BEGIN
    IF NOT FN_HAS_ROLE('{S}') THEN
        RAISE EXCEPTION 'Only a super admin can deactivate or reactivate accounts.' USING ERRCODE = '42501';
    END IF;
    IF P_PROFILE_ID = auth.uid() THEN
        RAISE EXCEPTION 'You cannot deactivate your own account.' USING ERRCODE = '42501';
    END IF;

    SELECT EMAIL, IS_ACTIVE INTO V_EMAIL, V_WAS FROM PROFILES WHERE PROFILE_ID = P_PROFILE_ID;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account not found.' USING ERRCODE = 'P0002';
    END IF;
    IF V_WAS = P_ACTIVE THEN
        RETURN;
    END IF;

    PERFORM set_config('app.profile_guard_bypass', 'on', TRUE); -- the checks above replace the guard
    UPDATE PROFILES SET IS_ACTIVE = P_ACTIVE WHERE PROFILE_ID = P_PROFILE_ID;
    PERFORM set_config('app.profile_guard_bypass', 'off', TRUE);

    IF NOT P_ACTIVE THEN
        DELETE FROM auth.sessions WHERE user_id = P_PROFILE_ID; -- refresh tokens go with them
    END IF;

    PERFORM FN_WRITE_AUDIT('user_status',
        format('%s %s.', CASE WHEN P_ACTIVE THEN 'Reactivated' ELSE 'Deactivated' END, V_EMAIL));
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SET_USER_ACTIVE(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_SET_USER_ACTIVE(UUID, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- Session events and account notices (called by the frontend)
-- -----------------------------------------------------------------------------

-- Record a sign-in / sign-out in the audit log. Call right after signInWithPassword and
-- right before signOut. Only these two actions are accepted, so it cannot forge others.
CREATE OR REPLACE FUNCTION FN_LOG_SESSION_EVENT(P_ACTION TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    V_ROLE TEXT := FN_CURRENT_ROLE();
BEGIN
    IF V_ROLE IS NULL THEN
        RAISE EXCEPTION 'Not signed in.' USING ERRCODE = '42501';
    END IF;
    IF P_ACTION NOT IN ('sign_in', 'sign_out') THEN
        RAISE EXCEPTION 'Unsupported session event.' USING ERRCODE = '22023';
    END IF;

    PERFORM FN_WRITE_AUDIT(P_ACTION,
        CASE P_ACTION WHEN 'sign_in' THEN 'Signed in' ELSE 'Signed out' END || format(' (role %s).', V_ROLE));
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_LOG_SESSION_EVENT(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_LOG_SESSION_EVENT(TEXT) TO authenticated;

-- Call after supabase.auth.updateUser({ password }) succeeds. Security notices are always
-- delivered, even when the user paused notifications.
CREATE OR REPLACE FUNCTION FN_NOTE_PASSWORD_CHANGED()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF FN_CURRENT_ROLE() IS NULL THEN
        RAISE EXCEPTION 'Not signed in.' USING ERRCODE = '42501';
    END IF;

    PERFORM FN_NOTIFY(auth.uid(), 'password_changed', 'Your password was changed',
        'Your account password was changed. If you did not make this change, secure your account and contact support.',
        'settings');
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_NOTE_PASSWORD_CHANGED() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION FN_NOTE_PASSWORD_CHANGED() TO authenticated;
