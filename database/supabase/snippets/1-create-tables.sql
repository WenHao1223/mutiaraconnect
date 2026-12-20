-- =============================================================================
-- 1: CREATE TABLES
--    Run order: 1 -> 2 -> 3.0..3.6 -> 4.0..4.6 -> 5.0..5.6 -> 7 -> 8
--
--    Six modules, mirrored by every later snippet stage:
--      1.1 Accounts                           3.1 / 4.1 / 5.1
--      1.2 LRT network                        3.2 / 4.2 / 5.2
--      1.3 Businesses                         3.3 / 4.3 / 5.3
--      1.4 Tickets & feedback                 3.4 / 4.4 / 5.4
--      1.5 Closures, announcements, schedule  3.5 / 4.5 / 5.5
--      1.6 Notifications & audit              3.6 / 4.6 / 5.6
--
--    Conventions
--      * Public-facing records keep the readable ids the frontend already uses
--        (FB-2041, RC-1061, AN-101, CS-301, st-komtar, BP-KOPITIAM) as TEXT primary
--        keys, so data/*.json can be loaded without remapping. New rows get a
--        random prefixed id (DEFAULT 'FB-' || ...gen_random_uuid()...).
--      * Accounts use the auth.users UUID (PROFILES.PROFILE_ID = auth.users.id).
--      * Every timestamp is TIMESTAMPTZ. Display in Asia/Kuala_Lumpur in the app.
--      * Codes are single letters (ROLE, GENDER) or lower_snake_case words (STATUS,
--        TYPE, CATEGORY) so they match the frontend unions in src/types/*.ts.
--      * History is kept: references to PROFILES use ON DELETE SET NULL or RESTRICT,
--        never CASCADE, except for private per-user data (notifications, read marks).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- DROP TABLES IF THEY EXIST TO AVOID CONFLICTS
-- -----------------------------------------------------------------------------

-- Guard: uncomment the SET line below, in the same run, to allow the reset.
-- SET app.allow_reset = 'yes';
DO $$
BEGIN
    IF current_setting('app.allow_reset', true) IS DISTINCT FROM 'yes' THEN
        RAISE EXCEPTION 'Reset blocked. Uncomment SET app.allow_reset = ''yes''; at the top of this file.';
    END IF;
END
$$;

DROP TABLE IF EXISTS AUDIT_LOGS CASCADE;
DROP TABLE IF EXISTS NOTIFICATIONS CASCADE;
DROP TABLE IF EXISTS ANNOUNCEMENT_READS CASCADE;
DROP TABLE IF EXISTS SCHEDULE_ANNOUNCEMENTS CASCADE;
DROP TABLE IF EXISTS SCHEDULE_CLOSURES CASCADE;
DROP TABLE IF EXISTS SCHEDULE_STATIONS CASCADE;
DROP TABLE IF EXISTS CONSTRUCTION_SCHEDULES CASCADE;
DROP TABLE IF EXISTS ANNOUNCEMENTS CASCADE;
DROP TABLE IF EXISTS ROAD_CLOSURES CASCADE;
DROP TABLE IF EXISTS FEEDBACK CASCADE;
DROP TABLE IF EXISTS TICKET_PHOTOS CASCADE;
DROP TABLE IF EXISTS TICKET_UPDATES CASCADE;
DROP TABLE IF EXISTS TICKETS CASCADE;
DROP TABLE IF EXISTS SUPPORT_REQUESTS CASCADE;
DROP TABLE IF EXISTS APPLICATION_DOCUMENTS CASCADE;
DROP TABLE IF EXISTS BUSINESS_APPLICATIONS CASCADE;
DROP TABLE IF EXISTS BUSINESS_PREMISES CASCADE;
DROP TABLE IF EXISTS LRT_STATIONS CASCADE;
DROP TABLE IF EXISTS LRT_LINES CASCADE;
DROP TABLE IF EXISTS PROFILES CASCADE;

-- -----------------------------------------------------------------------------
-- 1.1 ACCOUNTS
--    auth.users is the Supabase built-in table and is NOT created here.
--    A trigger on auth.users (3.1) creates the PROFILES row with ROLE 'R'.
--    The role is NEVER read from client-supplied metadata, so nobody can sign
--    up as an admin. Only a super admin can change ROLE or IS_ACTIVE.
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS PROFILES (
    PROFILE_ID UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    EMAIL TEXT NOT NULL,
    ROLE TEXT NOT NULL DEFAULT 'R',
    DISP_NAME TEXT NOT NULL,
    IC TEXT,           -- Malaysian MyKad, 12 digits, no dashes
    GENDER TEXT,
    MYDIGITAL_ID TEXT, -- set when the user signed in with MyDigitalID
    IS_ACTIVE BOOLEAN NOT NULL DEFAULT TRUE,
    NOTIF_PAUSED BOOLEAN NOT NULL DEFAULT FALSE,
    CREATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UPDATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_PROFILES PRIMARY KEY (PROFILE_ID),
    CONSTRAINT CK_PROFILES_ROLE CHECK (ROLE IN ('R', 'B', 'A', 'S')),
                -- R resident, B business premise owner, A admin, S super admin
    CONSTRAINT CK_PROFILES_GENDER CHECK (GENDER IS NULL OR GENDER IN ('M', 'F')),
    CONSTRAINT CK_PROFILES_IC CHECK (IC IS NULL OR IC ~ '^[0-9]{12}$'),
    CONSTRAINT CK_PROFILES_NAME CHECK (char_length(btrim(DISP_NAME)) BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX IF NOT EXISTS UQ_PROFILES_EMAIL ON PROFILES (lower(EMAIL));
CREATE UNIQUE INDEX IF NOT EXISTS UQ_PROFILES_IC ON PROFILES (IC) WHERE IC IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 1.2 LRT NETWORK (public reference data: data/lrt-lines.json, lrt-stations.json)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS LRT_LINES (
    LINE_ID TEXT NOT NULL,          -- 'island_mainline', 'cross_channel'
    NAME TEXT NOT NULL,
    BADGE TEXT NOT NULL,
    COLOR TEXT NOT NULL,
    LENGTH_KM NUMERIC(6, 2) NOT NULL,
    STATION_COUNT INT NOT NULL,
    ALIGNMENT_TYPE TEXT NOT NULL,
    SUMMARY TEXT NOT NULL,

    CONSTRAINT PK_LRT_LINES PRIMARY KEY (LINE_ID),
    CONSTRAINT CK_LRT_LINES_COLOR CHECK (COLOR ~ '^#[0-9a-fA-F]{6}$'),
    CONSTRAINT CK_LRT_LINES_LENGTH CHECK (LENGTH_KM > 0 AND STATION_COUNT > 0)
);

CREATE TABLE IF NOT EXISTS LRT_STATIONS (
    STATION_ID TEXT NOT NULL,       -- 'st-komtar'
    CODE TEXT NOT NULL,             -- 'S19'
    NAME TEXT NOT NULL,
    LINE_ID TEXT NOT NULL REFERENCES LRT_LINES(LINE_ID) ON DELETE RESTRICT,
    ZONE TEXT NOT NULL,
    AREA TEXT NOT NULL,
    STRUCTURE_TYPE TEXT NOT NULL,
    STATUS TEXT NOT NULL DEFAULT 'upcoming',
    PROGRESS INT NOT NULL DEFAULT 0,
    CURRENT_PHASE TEXT NOT NULL,
    TARGET_COMPLETION TEXT NOT NULL, -- free text such as 'Q4 2030'
    DESCRIPTION TEXT NOT NULL,
    LANDMARK TEXT NOT NULL,
    FACILITIES TEXT[] NOT NULL DEFAULT '{}',
    LATITUDE NUMERIC(9, 6) NOT NULL,
    LONGITUDE NUMERIC(9, 6) NOT NULL,
    SVG_X INT NOT NULL,             -- position on the interactive route map (viewBox 0 0 1000 540)
    SVG_Y INT NOT NULL,
    LABEL_POSITION TEXT,

    CONSTRAINT PK_LRT_STATIONS PRIMARY KEY (STATION_ID),
    CONSTRAINT UQ_LRT_STATIONS_CODE UNIQUE (CODE),
    CONSTRAINT CK_LRT_STATIONS_STATUS CHECK (STATUS IN ('upcoming', 'ongoing', 'completed')),
    CONSTRAINT CK_LRT_STATIONS_PROGRESS CHECK (PROGRESS BETWEEN 0 AND 100),
    CONSTRAINT CK_LRT_STATIONS_LAT CHECK (LATITUDE BETWEEN -90 AND 90),
    CONSTRAINT CK_LRT_STATIONS_LNG CHECK (LONGITUDE BETWEEN -180 AND 180),
    CONSTRAINT CK_LRT_STATIONS_LABEL CHECK (LABEL_POSITION IS NULL OR LABEL_POSITION IN ('top', 'bottom', 'left', 'right'))
);

-- -----------------------------------------------------------------------------
-- 1.3 BUSINESSES
--    A premise is a shop. Owners get premises only when an admin approves an
--    application (FN_REVIEW_APPLICATION). OWNER_ID is NULL for directory shops
--    (data/shops.json) whose owner has no login. IS_ACTIVE FALSE = removed premise.
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS BUSINESS_PREMISES (
    PREMISE_ID TEXT NOT NULL,       -- 'BP-KOPITIAM'
    OWNER_ID UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    NAME TEXT NOT NULL,
    REG_NO TEXT NOT NULL,           -- SSM number
    BUSINESS_TYPE TEXT NOT NULL DEFAULT 'other',
    ADDRESS TEXT NOT NULL,
    LATITUDE NUMERIC(9, 6) NOT NULL,
    LONGITUDE NUMERIC(9, 6) NOT NULL,
    IS_ACTIVE BOOLEAN NOT NULL DEFAULT TRUE,
    CREATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_BUSINESS_PREMISES PRIMARY KEY (PREMISE_ID),
    CONSTRAINT CK_PREMISES_TYPE CHECK (BUSINESS_TYPE IN
        ('food_beverage', 'retail', 'services', 'health', 'lodging', 'other')),
    CONSTRAINT CK_PREMISES_LAT CHECK (LATITUDE BETWEEN -90 AND 90),
    CONSTRAINT CK_PREMISES_LNG CHECK (LONGITUDE BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS BUSINESS_APPLICATIONS (
    APPLICATION_ID TEXT NOT NULL DEFAULT ('BA-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    KIND TEXT NOT NULL DEFAULT 'account',   -- account = resident upgrades; premise = extra shop
    APPLICANT_ID UUID NOT NULL REFERENCES PROFILES(PROFILE_ID) ON DELETE RESTRICT,
    BUSINESS_NAME TEXT NOT NULL,
    REG_NO TEXT NOT NULL,
    BUSINESS_TYPE TEXT NOT NULL,
    CONTACT_PHONE TEXT NOT NULL,
    PREMISE_ADDRESS TEXT NOT NULL,
    LATITUDE NUMERIC(9, 6) NOT NULL,
    LONGITUDE NUMERIC(9, 6) NOT NULL,
    STATUS TEXT NOT NULL DEFAULT 'pending',
    SUBMITTED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    REJECTION_REASON TEXT,
    REVIEWED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    REVIEWED_AT TIMESTAMPTZ,

    CONSTRAINT PK_BUSINESS_APPLICATIONS PRIMARY KEY (APPLICATION_ID),
    CONSTRAINT CK_APPLICATIONS_KIND CHECK (KIND IN ('account', 'premise')),
    CONSTRAINT CK_APPLICATIONS_STATUS CHECK (STATUS IN ('pending', 'approved', 'rejected')),
    CONSTRAINT CK_APPLICATIONS_TYPE CHECK (BUSINESS_TYPE IN
        ('food_beverage', 'retail', 'services', 'health', 'lodging', 'other')),
    CONSTRAINT CK_APPLICATIONS_PHONE CHECK (CONTACT_PHONE ~ '^[0-9+() -]{7,20}$'),
    CONSTRAINT CK_APPLICATIONS_LAT CHECK (LATITUDE BETWEEN -90 AND 90),
    CONSTRAINT CK_APPLICATIONS_LNG CHECK (LONGITUDE BETWEEN -180 AND 180),
    CONSTRAINT CK_APPLICATIONS_DECISION CHECK (
        (STATUS = 'pending' AND REVIEWED_AT IS NULL)
        OR (STATUS <> 'pending' AND REVIEWED_AT IS NOT NULL)),
    CONSTRAINT CK_APPLICATIONS_REASON CHECK (STATUS = 'rejected' OR REJECTION_REASON IS NULL)
);

-- Supporting files live in the private "business-documents" bucket (8-storage.sql).
CREATE TABLE IF NOT EXISTS APPLICATION_DOCUMENTS (
    DOCUMENT_ID UUID NOT NULL DEFAULT gen_random_uuid(),
    APPLICATION_ID TEXT NOT NULL REFERENCES BUSINESS_APPLICATIONS(APPLICATION_ID) ON DELETE CASCADE,
    FILE_NAME TEXT NOT NULL,
    FILE_PATH TEXT NOT NULL,        -- <applicant id>/<application id>/<file>

    CONSTRAINT PK_APPLICATION_DOCUMENTS PRIMARY KEY (DOCUMENT_ID),
    CONSTRAINT UQ_APPLICATION_DOCUMENTS_PATH UNIQUE (FILE_PATH)
);

-- A business owner asks the support desk for help; an admin answers.
CREATE TABLE IF NOT EXISTS SUPPORT_REQUESTS (
    REQUEST_ID TEXT NOT NULL DEFAULT ('SR-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    OWNER_ID UUID NOT NULL REFERENCES PROFILES(PROFILE_ID) ON DELETE RESTRICT,
    PREMISE_ID TEXT NOT NULL REFERENCES BUSINESS_PREMISES(PREMISE_ID) ON DELETE RESTRICT,
    TYPE TEXT NOT NULL,
    NOTE TEXT NOT NULL,
    STATUS TEXT NOT NULL DEFAULT 'pending',
    REPLY TEXT,
    REPLIED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    REPLIED_AT TIMESTAMPTZ,
    SUBMITTED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_SUPPORT_REQUESTS PRIMARY KEY (REQUEST_ID),
    CONSTRAINT CK_SUPPORT_TYPE CHECK (TYPE IN ('signage', 'delivery', 'parking')),
    CONSTRAINT CK_SUPPORT_STATUS CHECK (STATUS IN ('pending', 'arranged', 'declined')),
    CONSTRAINT CK_SUPPORT_NOTE CHECK (char_length(btrim(NOTE)) BETWEEN 1 AND 1000),
    CONSTRAINT CK_SUPPORT_REPLY CHECK (
        (STATUS = 'pending' AND REPLIED_AT IS NULL)
        OR (STATUS <> 'pending' AND REPLIED_AT IS NOT NULL))
);

-- -----------------------------------------------------------------------------
-- 1.4 TICKETS & FEEDBACK
--    Guests can report anonymously (SUBMITTED_BY NULL). Anonymous inserts go through
--    FN_SUBMIT_TICKET, never through a direct INSERT.
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS TICKETS (
    TICKET_ID TEXT NOT NULL DEFAULT ('FB-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    CATEGORY TEXT NOT NULL,
    LOCATION TEXT NOT NULL,
    LATITUDE NUMERIC(9, 6),
    LONGITUDE NUMERIC(9, 6),
    DESCRIPTION TEXT NOT NULL,
    STATUS TEXT NOT NULL DEFAULT 'received',
    SUBMITTED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    PREMISE_ID TEXT REFERENCES BUSINESS_PREMISES(PREMISE_ID) ON DELETE SET NULL,
    SUBMITTED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UPDATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_TICKETS PRIMARY KEY (TICKET_ID),
    CONSTRAINT CK_TICKETS_CATEGORY CHECK (CATEGORY IN
        ('noise', 'dust', 'traffic', 'pedestrian_access', 'business_access', 'safety', 'other')),
    CONSTRAINT CK_TICKETS_STATUS CHECK (STATUS IN ('received', 'under_review', 'in_progress', 'resolved')),
    CONSTRAINT CK_TICKETS_DESCRIPTION CHECK (char_length(btrim(DESCRIPTION)) BETWEEN 1 AND 2000),
    CONSTRAINT CK_TICKETS_LOCATION CHECK (char_length(btrim(LOCATION)) BETWEEN 1 AND 200),
    CONSTRAINT CK_TICKETS_COORDS CHECK (
        (LATITUDE IS NULL AND LONGITUDE IS NULL)
        OR (LATITUDE BETWEEN -90 AND 90 AND LONGITUDE BETWEEN -180 AND 180))
);

-- Oldest first. The latest row always matches TICKETS.STATUS (trigger in 3.4).
CREATE TABLE IF NOT EXISTS TICKET_UPDATES (
    UPDATE_ID UUID NOT NULL DEFAULT gen_random_uuid(),
    TICKET_ID TEXT NOT NULL REFERENCES TICKETS(TICKET_ID) ON DELETE CASCADE,
    STATUS TEXT NOT NULL,
    MESSAGE TEXT NOT NULL,
    BY_LABEL TEXT NOT NULL,         -- 'System', 'Community Liaison', ...
    BY_ID UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_TICKET_UPDATES PRIMARY KEY (UPDATE_ID),
    CONSTRAINT CK_TICKET_UPDATES_STATUS CHECK (STATUS IN ('received', 'under_review', 'in_progress', 'resolved')),
    CONSTRAINT CK_TICKET_UPDATES_MESSAGE CHECK (char_length(btrim(MESSAGE)) BETWEEN 1 AND 1000)
);

-- Photos live in the private "ticket-photos" bucket: <ticket id>/<file>.
CREATE TABLE IF NOT EXISTS TICKET_PHOTOS (
    PHOTO_ID UUID NOT NULL DEFAULT gen_random_uuid(),
    TICKET_ID TEXT NOT NULL REFERENCES TICKETS(TICKET_ID) ON DELETE CASCADE,
    FILE_PATH TEXT NOT NULL,

    CONSTRAINT PK_TICKET_PHOTOS PRIMARY KEY (PHOTO_ID),
    CONSTRAINT UQ_TICKET_PHOTOS_PATH UNIQUE (FILE_PATH)
);

CREATE TABLE IF NOT EXISTS FEEDBACK (
    FEEDBACK_ID TEXT NOT NULL DEFAULT ('FBK-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    CATEGORY TEXT NOT NULL,
    MESSAGE TEXT NOT NULL,
    SUBMITTED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    SUBMITTED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_FEEDBACK PRIMARY KEY (FEEDBACK_ID),
    CONSTRAINT CK_FEEDBACK_CATEGORY CHECK (CATEGORY IN ('compliment', 'complaint', 'suggestion')),
    CONSTRAINT CK_FEEDBACK_MESSAGE CHECK (char_length(btrim(MESSAGE)) BETWEEN 1 AND 2000)
);

-- -----------------------------------------------------------------------------
-- 1.5 ROAD CLOSURES, ANNOUNCEMENTS, CONSTRUCTION SCHEDULE
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ROAD_CLOSURES (
    CLOSURE_ID TEXT NOT NULL DEFAULT ('RC-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    KIND TEXT NOT NULL DEFAULT 'closure',   -- closure = road shut; access = info for nearby businesses
    TITLE TEXT NOT NULL,
    ROAD TEXT NOT NULL,
    AREA TEXT NOT NULL,
    REASON TEXT NOT NULL,
    ALTERNATIVE TEXT NOT NULL DEFAULT '',
    PEDESTRIAN TEXT,
    EXTENT TEXT,                            -- full / partial (closures only)
    HOURS_FROM TIME,                        -- daily window; both NULL = closed all day
    HOURS_TO TIME,                          -- earlier than HOURS_FROM = overnight
    PATH JSONB,                             -- [{latitude, longitude}, ...] drawn on the map
    LATITUDE NUMERIC(9, 6) NOT NULL,
    LONGITUDE NUMERIC(9, 6) NOT NULL,
    START_AT TIMESTAMPTZ NOT NULL,
    END_AT TIMESTAMPTZ NOT NULL,
    STATUS TEXT NOT NULL DEFAULT 'active',  -- active = dates decide; ended = finished early / cancelled
    CREATED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    CREATED_BY_LABEL TEXT NOT NULL,
    CREATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_ROAD_CLOSURES PRIMARY KEY (CLOSURE_ID),
    CONSTRAINT CK_CLOSURES_KIND CHECK (KIND IN ('closure', 'access')),
    CONSTRAINT CK_CLOSURES_EXTENT CHECK (EXTENT IS NULL OR EXTENT IN ('full', 'partial')),
    CONSTRAINT CK_CLOSURES_STATUS CHECK (STATUS IN ('active', 'ended')),
    CONSTRAINT CK_CLOSURES_DATES CHECK (END_AT >= START_AT),
    CONSTRAINT CK_CLOSURES_HOURS CHECK ((HOURS_FROM IS NULL) = (HOURS_TO IS NULL)),
    CONSTRAINT CK_CLOSURES_PATH CHECK (PATH IS NULL OR jsonb_typeof(PATH) = 'array'),
    CONSTRAINT CK_CLOSURES_LAT CHECK (LATITUDE BETWEEN -90 AND 90),
    CONSTRAINT CK_CLOSURES_LNG CHECK (LONGITUDE BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS ANNOUNCEMENTS (
    ANNOUNCEMENT_ID TEXT NOT NULL DEFAULT ('AN-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    TITLE TEXT NOT NULL,
    BODY TEXT NOT NULL,
    TYPE TEXT NOT NULL DEFAULT 'general',
    AREA TEXT,
    PINNED BOOLEAN NOT NULL DEFAULT FALSE,
    PUBLISHED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UPDATED_AT TIMESTAMPTZ,
    CREATED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    CREATED_BY_LABEL TEXT NOT NULL,
    SOURCE_CLOSURE_ID TEXT REFERENCES ROAD_CLOSURES(CLOSURE_ID) ON DELETE SET NULL,
    LETTER_PATH TEXT,               -- formal letter PDF in the "announcement-letters" bucket

    CONSTRAINT PK_ANNOUNCEMENTS PRIMARY KEY (ANNOUNCEMENT_ID),
    CONSTRAINT CK_ANNOUNCEMENTS_TYPE CHECK (TYPE IN ('closure', 'construction', 'general')),
    CONSTRAINT CK_ANNOUNCEMENTS_TITLE CHECK (char_length(btrim(TITLE)) BETWEEN 1 AND 200),
    CONSTRAINT CK_ANNOUNCEMENTS_BODY CHECK (char_length(btrim(BODY)) BETWEEN 1 AND 5000)
);

-- Which announcements a signed-in user has read (guests keep this in the browser).
CREATE TABLE IF NOT EXISTS ANNOUNCEMENT_READS (
    PROFILE_ID UUID NOT NULL REFERENCES PROFILES(PROFILE_ID) ON DELETE CASCADE,
    ANNOUNCEMENT_ID TEXT NOT NULL REFERENCES ANNOUNCEMENTS(ANNOUNCEMENT_ID) ON DELETE CASCADE,
    READ_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_ANNOUNCEMENT_READS PRIMARY KEY (PROFILE_ID, ANNOUNCEMENT_ID)
);

CREATE TABLE IF NOT EXISTS CONSTRUCTION_SCHEDULES (
    SCHEDULE_ID TEXT NOT NULL DEFAULT ('CS-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    TITLE TEXT NOT NULL,
    DESCRIPTION TEXT NOT NULL,
    AREA TEXT NOT NULL,
    STARTS_AT TIMESTAMPTZ NOT NULL,
    ENDS_AT TIMESTAMPTZ NOT NULL,
    STATUS TEXT NOT NULL DEFAULT 'upcoming',
    UPDATED_BY UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    UPDATED_BY_LABEL TEXT NOT NULL,
    UPDATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT PK_CONSTRUCTION_SCHEDULES PRIMARY KEY (SCHEDULE_ID),
    CONSTRAINT CK_SCHEDULES_STATUS CHECK (STATUS IN ('upcoming', 'ongoing', 'completed')),
    CONSTRAINT CK_SCHEDULES_DATES CHECK (ENDS_AT >= STARTS_AT)
);

-- A work package relates to stations, closures and announcements (many to many).
CREATE TABLE IF NOT EXISTS SCHEDULE_STATIONS (
    SCHEDULE_ID TEXT NOT NULL REFERENCES CONSTRUCTION_SCHEDULES(SCHEDULE_ID) ON DELETE CASCADE,
    STATION_ID TEXT NOT NULL REFERENCES LRT_STATIONS(STATION_ID) ON DELETE CASCADE,

    CONSTRAINT PK_SCHEDULE_STATIONS PRIMARY KEY (SCHEDULE_ID, STATION_ID)
);

CREATE TABLE IF NOT EXISTS SCHEDULE_CLOSURES (
    SCHEDULE_ID TEXT NOT NULL REFERENCES CONSTRUCTION_SCHEDULES(SCHEDULE_ID) ON DELETE CASCADE,
    CLOSURE_ID TEXT NOT NULL REFERENCES ROAD_CLOSURES(CLOSURE_ID) ON DELETE CASCADE,

    CONSTRAINT PK_SCHEDULE_CLOSURES PRIMARY KEY (SCHEDULE_ID, CLOSURE_ID)
);

CREATE TABLE IF NOT EXISTS SCHEDULE_ANNOUNCEMENTS (
    SCHEDULE_ID TEXT NOT NULL REFERENCES CONSTRUCTION_SCHEDULES(SCHEDULE_ID) ON DELETE CASCADE,
    ANNOUNCEMENT_ID TEXT NOT NULL REFERENCES ANNOUNCEMENTS(ANNOUNCEMENT_ID) ON DELETE CASCADE,

    CONSTRAINT PK_SCHEDULE_ANNOUNCEMENTS PRIMARY KEY (SCHEDULE_ID, ANNOUNCEMENT_ID)
);

-- -----------------------------------------------------------------------------
-- 1.6 NOTIFICATIONS & AUDIT
--    Notifications are private account events (public advisories are ANNOUNCEMENTS).
--    Only the SECURITY DEFINER functions in 3.6 create them.
--    The audit log is append-only: nothing in the app can update or delete it.
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS NOTIFICATIONS (
    NOTIFICATION_ID TEXT NOT NULL DEFAULT ('NT-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 8))),
    RECIPIENT_ID UUID NOT NULL REFERENCES PROFILES(PROFILE_ID) ON DELETE CASCADE,
    TYPE TEXT NOT NULL,
    TITLE TEXT NOT NULL,
    BODY TEXT NOT NULL,
    DESTINATION TEXT NOT NULL,
    REFERENCE_ID TEXT,              -- ticket / application / request id
    PREMISE_ID TEXT REFERENCES BUSINESS_PREMISES(PREMISE_ID) ON DELETE SET NULL,
    CREATED_AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    READ_AT TIMESTAMPTZ,            -- NULL = unread

    CONSTRAINT PK_NOTIFICATIONS PRIMARY KEY (NOTIFICATION_ID),
    CONSTRAINT CK_NOTIFICATIONS_TYPE CHECK (TYPE IN (
        'application_submitted', 'application_approved', 'application_rejected',
        'premise_access', 'premise_added',
        'support_submitted', 'support_arranged', 'support_declined',
        'ticket_submitted', 'ticket_updated', 'ticket_resolved',
        'password_changed')),
    CONSTRAINT CK_NOTIFICATIONS_DESTINATION CHECK (DESTINATION IN ('tickets', 'application', 'business', 'settings'))
);

CREATE TABLE IF NOT EXISTS AUDIT_LOGS (
    AUDIT_ID BIGINT GENERATED ALWAYS AS IDENTITY,
    AT TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ACTOR_ID UUID REFERENCES PROFILES(PROFILE_ID) ON DELETE SET NULL,
    ACTOR_LABEL TEXT NOT NULL,      -- email or name kept even if the account is deleted
    ACTION TEXT NOT NULL,
    DETAIL TEXT NOT NULL,

    CONSTRAINT PK_AUDIT_LOGS PRIMARY KEY (AUDIT_ID),
    CONSTRAINT CK_AUDIT_ACTION CHECK (ACTION IN (
        'sign_in', 'sign_out', 'role_change', 'user_status', 'ticket_status',
        'closure_create', 'closure_status', 'schedule_create', 'schedule_update',
        'announcement', 'business_notice', 'business_application', 'business_support'))
);
