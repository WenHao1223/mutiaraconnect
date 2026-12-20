-- =============================================================================
-- 6: Truncate all data in the database (for testing purposes)
--    Run order: 1 -> 2 -> 3.0..3.6 -> 4.0..4.6 -> 5.0..5.6 -> 6
-- =============================================================================

-- Guard: uncomment the SET line below, in the same run, to allow the truncate.
-- SET app.allow_truncate = 'yes';
DO $$
DECLARE
    tbls text;
BEGIN
    IF current_setting('app.allow_truncate', true) IS DISTINCT FROM 'yes' THEN
        RAISE EXCEPTION 'Truncate blocked. Uncomment SET app.allow_truncate = ''yes''; at the top of this file.';
    END IF;

    ----------------------------------------------
    -- 1. Public tables
    ----------------------------------------------
    -- One TRUNCATE for all tables, so foreign keys need no CASCADE. Partitions and tables that belong to an
    -- extension are skipped.
    -- TRUNCATE does not fire row triggers, so no audit rows are written.
    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY c.relname)
        INTO tbls
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
        AND NOT c.relispartition
        AND NOT EXISTS (
            SELECT 1 FROM pg_depend d
                WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');

    IF tbls IS NOT NULL THEN
        EXECUTE 'TRUNCATE TABLE ' || tbls || ' RESTART IDENTITY';
    END IF;

    ----------------------------------------------
    -- 2. Auth users
    ----------------------------------------------
    -- After section 1, so nothing is left in public to cascade into (no triggers fire).
    -- Cascades to identities, sessions and tokens. Without this, users would exist with no
    -- profile row. Delete this statement to keep the users.
    DELETE FROM auth.users;
END
$$;

------------------------------------------------
-- Not touched on purpose
------------------------------------------------
-- storage.objects and storage.buckets: deleting storage rows with SQL orphans the files, so
--   clear files in Studio if needed. 8-storage.sql re-adds the buckets with ON CONFLICT.
-- cron jobs, vault secrets and extension tables: these are configuration, not app data.

-- Re-arm the guard for the next run
RESET app.allow_truncate;
