-- =============================================================================
-- 7: Insert sample data (for testing purposes)
--    Run order: 1 -> 2 -> 3.0..3.6 -> 4.0..4.6 -> 5.0..5.6 -> (6 to empty the database) -> 7 -> 8
--    Sections follow the six modules: 7.1 accounts -> 7.6 notifications & audit.
--
--    Story (Penang time). "Now" is the week of 19 Oct 2026.
--      4 demo accounts, one per role (see ../../demo-accounts.md).
--      Komtar (S19) and Bayan Lepas FIZ (S06) stations on the island line.
--      The Komtar diaphragm-wall work package, its lane closure and the advisory about it.
--      One kopitiam owned by the business demo account, one noise ticket from the
--      resident, and one pending business application so the admin queue is not empty.
--
--    This is a SMALL seed so the schema can be smoke-tested. The full mock data in
--    frontend/src/data/*.json is loaded separately (it keeps the same ids: AN-101, RC-1061,
--    CS-301, st-komtar, FB-2041, BP-KOPITIAM ...), so the rows below use those ids and the
--    later import should skip them or run after 6-truncate-data.sql.
--
--    Logins: see demo-accounts.md. Password for every account: Mutiara@12345
-- =============================================================================

BEGIN;

-- Guard: only run on an empty database.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM PROFILES) OR EXISTS (SELECT 1 FROM auth.users WHERE email LIKE '%@example.com') THEN
        RAISE EXCEPTION 'Insert blocked: sample data already exists. Run 6-truncate-data.sql first.';
    END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 7.1 ACCOUNTS
--    Demo accounts. Fixed ids: a0000000-0000-4000-8000-00000000000N
--    Inserting into auth.users fires TR_AUTH_USERS_NEW_PROFILE, which creates every profile
--    as a resident (ROLE 'R'); the roles are set right after. (Direct SQL has no auth.uid(),
--    so the profile guard allows it.)
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE _SEED_USER (N INT, ROLE TEXT, EMAIL TEXT, DISP_NAME TEXT, IC TEXT, GENDER TEXT, MYDIGITAL_ID TEXT) ON COMMIT DROP;
INSERT INTO _SEED_USER VALUES
    (1, 'R', 'resident@example.com',   'DEMO RESIDENT',       '900101070001', 'F', 'MDID-0000001'),
    (2, 'B', 'business@example.com',   'DEMO BUSINESS OWNER', '850505070002', 'M', 'MDID-0000002'),
    (3, 'A', 'admin@example.com',      'DEMO ADMIN',          '880808070003', 'M', 'MDID-0000003'),
    (4, 'S', 'superadmin@example.com', 'DEMO SUPER ADMIN',    '800303070004', 'F', 'MDID-0000004');

CREATE FUNCTION pg_temp.UID(N INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS
$$ SELECT ('a0000000-0000-4000-8000-' || lpad(N::TEXT, 12, '0'))::UUID $$;

INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
)
SELECT
    '00000000-0000-0000-0000-000000000000', pg_temp.UID(N), 'authenticated', 'authenticated',
    EMAIL, extensions.crypt('Mutiara@12345', extensions.gen_salt('bf')),
    TIMESTAMPTZ '2026-10-01 09:00+08',
    '{"provider": "email", "providers": ["email"]}'::JSONB,
    jsonb_build_object('name', DISP_NAME, 'ic', IC, 'gender', GENDER),
    TIMESTAMPTZ '2026-10-01 09:00+08', TIMESTAMPTZ '2026-10-01 09:00+08',
    '', '', '', ''
FROM _SEED_USER;

INSERT INTO auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
SELECT
    gen_random_uuid(), pg_temp.UID(N), pg_temp.UID(N)::TEXT, 'email',
    jsonb_build_object('sub', pg_temp.UID(N)::TEXT, 'email', EMAIL,
                       'email_verified', TRUE, 'phone_verified', FALSE),
    TIMESTAMPTZ '2026-10-01 09:00+08', TIMESTAMPTZ '2026-10-01 09:00+08'
FROM _SEED_USER;

UPDATE PROFILES P
   SET ROLE = S.ROLE, MYDIGITAL_ID = S.MYDIGITAL_ID
  FROM _SEED_USER S
 WHERE P.PROFILE_ID = pg_temp.UID(S.N);

-- -----------------------------------------------------------------------------
-- 7.2 LRT NETWORK
-- -----------------------------------------------------------------------------
INSERT INTO LRT_LINES (LINE_ID, NAME, BADGE, COLOR, LENGTH_KM, STATION_COUNT, ALIGNMENT_TYPE, SUMMARY) VALUES
    ('island_mainline', 'Mutiara Line (Island Corridor)', 'Mutiara Mainline', '#0055b8', 25.0, 19, 'Elevated Viaduct',
     'Runs north-south along the eastern corridor of Penang Island from Silicon Island to Komtar in George Town.'),
    ('cross_channel', 'Cross-Channel Alignment (Macallum - Penang Sentral)', 'Cross-Channel Link', '#f59e0b', 4.5, 2,
     'Elevated Marine Cable-Stayed Bridge',
     'Branches east from Macallum across the Penang Strait to Penang Sentral on the mainland.');

INSERT INTO LRT_STATIONS (STATION_ID, CODE, NAME, LINE_ID, ZONE, AREA, STRUCTURE_TYPE, STATUS, PROGRESS, CURRENT_PHASE,
                          TARGET_COMPLETION, DESCRIPTION, LANDMARK, FACILITIES, LATITUDE, LONGITUDE, SVG_X, SVG_Y, LABEL_POSITION) VALUES
    ('st-komtar', 'S19', 'Komtar', 'island_mainline', 'George Town Core', 'Komtar', 'Elevated Interchange', 'ongoing', 35,
     'Diaphragm walls & foundation piling', 'Q2 2030',
     'Interchange serving Komtar Bus Terminal and the George Town core.', 'Komtar Tower',
     ARRAY['Interchange', 'Bus Hub', 'Barrier-Free'], 5.4141, 100.3293, 880, 120, 'top'),
    ('st-fiz', 'S06', 'Free Industrial Zone (FIZ)', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas FIZ', 'Elevated', 'ongoing', 48,
     'Viaduct segment erection', 'Q4 2029',
     'Serves the Bayan Lepas Free Industrial Zone workforce.', 'Bayan Lepas FIZ Phase 1',
     ARRAY['Park & Ride', 'Bus Hub'], 5.3257, 100.2797, 240, 380, 'bottom'),
    ('st-macallum', 'S20', 'Macallum', 'cross_channel', 'Seberang Perai Cross-Channel', 'Macallum', 'Elevated', 'upcoming', 8,
     'Utility diversion', 'Q4 2031',
     'Cross-channel branching point on the George Town waterfront.', 'Lebuh Macallum',
     ARRAY['Ferry / KTMB Link'], 5.4095, 100.3282, 900, 200, 'right');

-- -----------------------------------------------------------------------------
-- 7.3 BUSINESSES
-- -----------------------------------------------------------------------------
INSERT INTO BUSINESS_PREMISES (PREMISE_ID, OWNER_ID, NAME, REG_NO, BUSINESS_TYPE, ADDRESS, LATITUDE, LONGITUDE) VALUES
    ('BP-KOPITIAM', pg_temp.UID(2), 'Jelutong Hainan Kopitiam', '202301234567 (0012345-X)', 'food_beverage',
     '18, Jalan Jelutong, 11600 Jelutong, Pulau Pinang', 5.3888, 100.3171),
    ('BP-HAIBENG', NULL, 'Kedai Kopi Hai Beng', '201901112233 (0045671-A)', 'food_beverage',
     'Lebuh Macallum, 10300 George Town, Pulau Pinang', 5.4095, 100.3282);

-- One pending application so the admin review queue has an item (no real file behind it).
INSERT INTO BUSINESS_APPLICATIONS (APPLICATION_ID, KIND, APPLICANT_ID, BUSINESS_NAME, REG_NO, BUSINESS_TYPE, CONTACT_PHONE,
                                   PREMISE_ADDRESS, LATITUDE, LONGITUDE, SUBMITTED_AT) VALUES
    ('BA-DEMO-RESIDENT', 'account', pg_temp.UID(1), 'Demo Resident Laundry', '202401999888 (0099001-K)', 'services',
     '012-345 6789', '5, Jalan Gurdwara, 10300 George Town, Pulau Pinang', 5.4130, 100.3284,
     TIMESTAMPTZ '2026-10-16 10:00+08');
INSERT INTO APPLICATION_DOCUMENTS (APPLICATION_ID, FILE_NAME, FILE_PATH) VALUES
    ('BA-DEMO-RESIDENT', 'ssm-certificate.pdf', 'a0000000-0000-4000-8000-000000000001/ssm-certificate.pdf');

-- -----------------------------------------------------------------------------
-- 7.4 TICKETS & FEEDBACK
--    Ticket with history and feedback.
-- -----------------------------------------------------------------------------
INSERT INTO TICKETS (TICKET_ID, CATEGORY, LOCATION, LATITUDE, LONGITUDE, DESCRIPTION, STATUS, SUBMITTED_BY, SUBMITTED_AT, UPDATED_AT) VALUES
    ('FB-2041', 'noise', 'Macallum', 5.4093, 100.3310, 'Loud piling after 10pm.', 'in_progress',
     pg_temp.UID(1), TIMESTAMPTZ '2026-10-11 23:12+08', TIMESTAMPTZ '2026-10-13 14:05+08');
INSERT INTO TICKET_UPDATES (TICKET_ID, STATUS, MESSAGE, BY_LABEL, AT) VALUES
    ('FB-2041', 'received',     'We have received your ticket.',                       'System',            TIMESTAMPTZ '2026-10-11 23:12+08'),
    ('FB-2041', 'under_review', 'Forwarded to the site contractor for explanation.',   'Community Liaison', TIMESTAMPTZ '2026-10-12 09:30+08'),
    ('FB-2041', 'in_progress',  'Night piling has been rescheduled to before 10pm.',   'Community Liaison', TIMESTAMPTZ '2026-10-13 14:05+08');

INSERT INTO FEEDBACK (FEEDBACK_ID, CATEGORY, MESSAGE, SUBMITTED_BY, SUBMITTED_AT) VALUES
    ('FBK-1001', 'compliment', 'The weekend closure notices were clear and early. Thank you.', pg_temp.UID(1), TIMESTAMPTZ '2026-10-15 12:00+08');

-- -----------------------------------------------------------------------------
-- 7.5 CLOSURE, ADVISORY, WORK PACKAGE
-- -----------------------------------------------------------------------------
INSERT INTO ROAD_CLOSURES (CLOSURE_ID, KIND, TITLE, ROAD, AREA, REASON, ALTERNATIVE, PEDESTRIAN, EXTENT,
                           PATH, LATITUDE, LONGITUDE, START_AT, END_AT, STATUS, CREATED_BY_LABEL, CREATED_AT) VALUES
    ('RC-1061', 'closure', 'Jalan Gurdwara', 'Jalan Gurdwara', 'Komtar', 'Utility trench for the Komtar station entrance', '',
     'Footpath closed; cross at Jalan Dato Keramat', 'full',
     '[{"latitude": 5.413373, "longitude": 100.328424}, {"latitude": 5.411732, "longitude": 100.328200}]'::JSONB,
     5.4126, 100.3283, TIMESTAMPTZ '2026-10-12 08:00+08', TIMESTAMPTZ '2026-12-20 18:00+08', 'active',
     'MRT Corp Corridor Control', TIMESTAMPTZ '2026-10-10 09:00+08');

INSERT INTO ANNOUNCEMENTS (ANNOUNCEMENT_ID, TITLE, BODY, TYPE, AREA, PINNED, PUBLISHED_AT, CREATED_BY_LABEL) VALUES
    ('AN-101', 'Weekend Lane Contraction Along Jalan Magazine & Komtar',
     'Two-lane contraflow will be in effect near Komtar Interchange (S19) from Saturday 10:00 PM to Monday 5:00 AM.',
     'closure', 'Komtar', TRUE, TIMESTAMPTZ '2026-10-17 06:00+08', 'MRT Corp Corridor Control');
INSERT INTO ANNOUNCEMENTS (ANNOUNCEMENT_ID, TITLE, BODY, TYPE, AREA, PUBLISHED_AT, CREATED_BY_LABEL, SOURCE_CLOSURE_ID) VALUES
    ('AN-102', 'Road closure: Jalan Gurdwara',
     E'Status: Closed now\nRoad: Jalan Gurdwara\nReason: Utility trench for the Komtar station entrance',
     'closure', 'Komtar', TIMESTAMPTZ '2026-10-10 09:05+08', 'MRT Corp Corridor Control', 'RC-1061');

INSERT INTO CONSTRUCTION_SCHEDULES (SCHEDULE_ID, TITLE, DESCRIPTION, AREA, STARTS_AT, ENDS_AT, STATUS, UPDATED_BY_LABEL, UPDATED_AT) VALUES
    ('CS-301', 'Komtar station diaphragm walls & foundation piling',
     'Diaphragm wall construction, bored piling, and ground anchors around the elevated interchange box.',
     'Komtar', TIMESTAMPTZ '2026-10-01 08:00+08', TIMESTAMPTZ '2026-12-15 18:00+08', 'ongoing',
     'MRT Corp Corridor Control', TIMESTAMPTZ '2026-10-16 10:00+08');
INSERT INTO SCHEDULE_STATIONS (SCHEDULE_ID, STATION_ID) VALUES ('CS-301', 'st-komtar');
INSERT INTO SCHEDULE_CLOSURES (SCHEDULE_ID, CLOSURE_ID) VALUES ('CS-301', 'RC-1061');
INSERT INTO SCHEDULE_ANNOUNCEMENTS (SCHEDULE_ID, ANNOUNCEMENT_ID) VALUES ('CS-301', 'AN-101');

-- -----------------------------------------------------------------------------
-- 7.6 NOTIFICATIONS & AUDIT
-- -----------------------------------------------------------------------------
INSERT INTO NOTIFICATIONS (NOTIFICATION_ID, RECIPIENT_ID, TYPE, TITLE, BODY, DESTINATION, REFERENCE_ID, CREATED_AT) VALUES
    ('NT-SEC-101', pg_temp.UID(1), 'password_changed', 'Your password was changed',
     'Your account password was changed. If you did not make this change, secure your account and contact support.',
     'settings', NULL, TIMESTAMPTZ '2026-10-17 09:00+08'),
    ('NT-TK-101', pg_temp.UID(1), 'ticket_updated', 'Ticket updated',
     'Ticket FB-2041: Night piling has been rescheduled to before 10pm.', 'tickets', 'FB-2041', TIMESTAMPTZ '2026-10-13 14:05+08');

COMMIT;
