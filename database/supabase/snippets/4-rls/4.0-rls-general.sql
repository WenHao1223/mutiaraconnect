-- =============================================================================
-- 4.0 RLS GENERAL HELPERS
--    Run order: 1 -> 2 -> 3.0..3.6 -> 4.0 -> 4.1..4.6 -> 5.0..5.6
--
--    Access model
--      Role codes: R resident, B business owner, A admin, S super admin.
--      anon (guest)     reads public content only (closures, announcements, schedule,
--                       stations, shop map). Reports and feedback go through RPCs.
--      R / B            their own profile, tickets, notifications, applications,
--                       premises and support requests, nothing else.
--      A                everything an S does except accounts: content, tickets, review queue,
--                       support desk, audit log.
--      S                A, plus roles and account status.
--      Deactivated accounts have no role (FN_CURRENT_ROLE() is NULL), so every policy that
--      checks a role denies them even while their token is still valid.
--
--    Private tables have NO insert / update / delete policy for app users: they change only
--    through the SECURITY DEFINER functions in 3.0..3.6, which validate the input. The grants are
--    also revoked in the matching 4.1..4.6 file (defence in depth: a missing policy would
--    otherwise be the only thing standing between a user and the table).
--
--    Every file is re-runnable: FN_SETUP_RLS drops ALL existing policies on the table and
--    recreates them. Add any extra policy for a table AFTER its FN_SETUP_RLS call.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- FN_SETUP_RLS(table, read, write_roles, owner_col, read_filter)
--   Enables RLS on the table, drops its existing policies, then creates:
--     <table>_read    SELECT  according to P_READ:
--                               'public'     anyone, guests included
--                               'signed_in'  any active signed-in user
--                               'staff'      admins (A, S) only
--                               'none'       no read policy: add your own afterwards
--                             and P_READ_FILTER, when given
--     <table>_insert  INSERT  role in P_WRITE_ROLES
--                             (and P_OWNER_COL = auth.uid() when given, so a user
--                              cannot create a record in someone else's name)
--     <table>_update  UPDATE  role in P_WRITE_ROLES (and P_READ_FILTER)
--     <table>_delete  DELETE  role in P_WRITE_ROLES (and P_READ_FILTER)
--   An empty P_WRITE_ROLES makes the table read-only for app users
--   (only service_role and SECURITY DEFINER functions can write).
--   P_READ_FILTER is an optional SQL condition on the row, e.g.
--   $$IS_ACTIVE OR (SELECT FN_HAS_ROLE('{A,S}'))$$
--
--   Setup only: run it from the SQL editor, never from the app.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION FN_SETUP_RLS(
    P_TABLE REGCLASS,
    P_READ TEXT,
    P_WRITE_ROLES TEXT[] DEFAULT '{}',
    P_OWNER_COL TEXT DEFAULT NULL,
    P_READ_FILTER TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    V_NAME TEXT;
    V_POLICY TEXT;
    V_ROLES TEXT;
    V_CAN_READ TEXT;
    V_CAN_WRITE TEXT;
    V_CAN_INSERT TEXT;
    V_CAN_CHANGE TEXT;
BEGIN
    IF P_READ NOT IN ('public', 'signed_in', 'staff', 'none') THEN
        RAISE EXCEPTION 'FN_SETUP_RLS: unknown read mode %', P_READ;
    END IF;

    SELECT relname INTO V_NAME FROM pg_class WHERE oid = P_TABLE;

    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', P_TABLE);

    FOR V_POLICY IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = V_NAME
    LOOP
        EXECUTE format('DROP POLICY %I ON %s', V_POLICY, P_TABLE);
    END LOOP;

    IF P_READ <> 'none' THEN
        V_CAN_READ := CASE P_READ
            WHEN 'public'    THEN 'TRUE'
            WHEN 'signed_in' THEN '(SELECT FN_CURRENT_ROLE()) IS NOT NULL'
            WHEN 'staff'     THEN '(SELECT FN_HAS_ROLE(''{A,S}''))'
        END;
        V_ROLES := CASE WHEN P_READ = 'public' THEN 'anon, authenticated' ELSE 'authenticated' END;

        IF P_READ_FILTER IS NOT NULL THEN
            V_CAN_READ := V_CAN_READ || format(' AND (%s)', P_READ_FILTER);
        END IF;

        EXECUTE format('CREATE POLICY %I ON %s FOR SELECT TO %s USING (%s)',
            V_NAME || '_read', P_TABLE, V_ROLES, V_CAN_READ);
    END IF;

    IF COALESCE(cardinality(P_WRITE_ROLES), 0) = 0 THEN
        RETURN;
    END IF;

    V_CAN_WRITE := format('(SELECT FN_HAS_ROLE(%L::TEXT[]))', P_WRITE_ROLES);

    V_CAN_INSERT := V_CAN_WRITE;
    IF P_OWNER_COL IS NOT NULL THEN
        V_CAN_INSERT := V_CAN_INSERT || format(' AND %I = (SELECT auth.uid())', lower(P_OWNER_COL));
    END IF;

    -- rows a user cannot see, they cannot update or delete either
    V_CAN_CHANGE := V_CAN_WRITE;
    IF P_READ_FILTER IS NOT NULL THEN
        V_CAN_CHANGE := V_CAN_CHANGE || format(' AND (%s)', P_READ_FILTER);
    END IF;

    EXECUTE format('CREATE POLICY %I ON %s FOR INSERT TO authenticated WITH CHECK (%s)',
        V_NAME || '_insert', P_TABLE, V_CAN_INSERT);
    EXECUTE format('CREATE POLICY %I ON %s FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
        V_NAME || '_update', P_TABLE, V_CAN_CHANGE, V_CAN_WRITE);
    EXECUTE format('CREATE POLICY %I ON %s FOR DELETE TO authenticated USING (%s)',
        V_NAME || '_delete', P_TABLE, V_CAN_CHANGE);
END;
$$;

REVOKE EXECUTE ON FUNCTION FN_SETUP_RLS(REGCLASS, TEXT, TEXT[], TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- No app role can truncate any public table directly. Guarded maintenance files (6-truncate-data)
-- run as a privileged role; per-module grants revoke the rest in 4.1..4.6.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM authenticated, anon;
