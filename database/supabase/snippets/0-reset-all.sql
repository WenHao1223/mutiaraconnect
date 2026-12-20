------------------------------------------------
-- RESET ALL
------------------------------------------------

-- Guard: uncomment the SET line below, in the same run, to allow the reset.
-- SET app.allow_reset = 'yes';
DO $$
BEGIN
    IF current_setting('app.allow_reset', true) IS DISTINCT FROM 'yes' THEN
        RAISE EXCEPTION 'Reset blocked. Uncomment SET app.allow_reset = ''yes''; at the top of this file.';
    END IF;
END
$$;

-- 1. Wipe the entire public schema (deletes all functions, triggers, tables, etc.)
DROP SCHEMA public CASCADE;

-- 2. Recreate the schema
CREATE SCHEMA public;

-- 3. Restore essential permissions
GRANT ALL ON SCHEMA public TO postgres;
GRANT ALL ON SCHEMA public TO public;

-- 4. Enable required extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- For gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pg_cron;  -- For scheduled maintenance jobs
CREATE EXTENSION IF NOT EXISTS "uuid-ossp"; -- For uuid_generate_v4()
CREATE EXTENSION IF NOT EXISTS pg_stat_statements; -- For query performance monitoring
CREATE EXTENSION IF NOT EXISTS plpgsql; -- For procedural functions

CREATE EXTENSION IF NOT EXISTS btree_gist;


------------------------------------------------
-- REGRANT ALL PERMISSIONS TO SERVICE ROLE
------------------------------------------------

-- 1. Restore Schema Usage
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;

-- 2. Grant Table Permissions (Fixes the 42501 error)
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;

-- 3. Grant Sequence Permissions (Fixes ID generation errors)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO postgres, authenticated, service_role;

-- 4. Apply to future tables so you don't have to run this again
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;