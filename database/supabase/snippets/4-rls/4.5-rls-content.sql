-- =============================================================================
-- 4.5 PUBLIC CONTENT
--    ROAD_CLOSURES, ANNOUNCEMENTS, CONSTRUCTION_SCHEDULES and the three schedule link
--    tables. Everyone (guests included) reads. Only admins (A, S) write.
--    ANNOUNCEMENT_READS is private: each user reads and writes only their own marks.
-- =============================================================================

SELECT FN_SETUP_RLS('ROAD_CLOSURES',             'public', '{A,S}');
SELECT FN_SETUP_RLS('ANNOUNCEMENTS',             'public', '{A,S}');
SELECT FN_SETUP_RLS('CONSTRUCTION_SCHEDULES',    'public', '{A,S}');
SELECT FN_SETUP_RLS('SCHEDULE_STATIONS',         'public', '{A,S}');
SELECT FN_SETUP_RLS('SCHEDULE_CLOSURES',         'public', '{A,S}');
SELECT FN_SETUP_RLS('SCHEDULE_ANNOUNCEMENTS',    'public', '{A,S}');

-- Read marks: any active user, own rows only (owner column forces PROFILE_ID = you).
SELECT FN_SETUP_RLS('ANNOUNCEMENT_READS', 'signed_in', '{R,B,A,S}', 'PROFILE_ID',
    $$PROFILE_ID = (SELECT auth.uid())$$);

-- -----------------------------------------------------------------------------
-- Hardening
-- -----------------------------------------------------------------------------
-- ANNOUNCEMENT_READS stays selectable by anon only because V_ANNOUNCEMENT_FEED joins it; its
-- policy is for signed-in users, so a guest always sees zero rows. Guests cannot write it.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ANNOUNCEMENT_READS FROM anon;

-- Public content: guests read only.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ROAD_CLOSURES, ANNOUNCEMENTS,
              CONSTRUCTION_SCHEDULES, SCHEDULE_STATIONS, SCHEDULE_CLOSURES, SCHEDULE_ANNOUNCEMENTS
    FROM anon;

-- Public id sequences. Admins create closures, announcements and schedule items directly
-- (the column default calls nextval, which needs USAGE), so those three are granted.
REVOKE ALL ON SEQUENCE SEQ_CLOSURE_REF, SEQ_ANNOUNCEMENT_REF, SEQ_SCHEDULE_REF
    FROM anon, authenticated;
GRANT USAGE ON SEQUENCE SEQ_CLOSURE_REF, SEQ_ANNOUNCEMENT_REF, SEQ_SCHEDULE_REF TO authenticated;
