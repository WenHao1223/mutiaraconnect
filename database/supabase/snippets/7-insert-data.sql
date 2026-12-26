-- =============================================================================
-- 7: Insert sample data (for testing purposes)
--    Run order: 1 -> 2 -> 3.0..3.6 -> 4.0..4.6 -> 5.0..5.6 -> (6 to empty the database) -> 7 -> 8
--    Sections follow the six modules: 7.1 accounts -> 7.6 notifications & audit.
--
--    Story (Penang time). "Now" is the week of 19 Oct 2026.
--      4 demo accounts, one per role (see ../../demo-accounts.md).
--      The full Mutiara Line network: 2 lines, 21 stations (A01 Silicon Island .. S31 Penang Sentral).
--      The same data the frontend used as mocks (frontend/src/data/*.json):
--        6 announcements (AN-101..AN-106), each with a formal letter PDF
--        9 road closures / access notices (RC-10xx, AN-10xx)
--        6 construction work packages (CS-290..CS-306)
--        15 tickets with their progress history (FB-2005..FB-2046)
--        10 business premises (1 owned by the business demo account, 9 directory shops)
--        27 notifications
--
--    This is the demo dataset used by the app, so ids match the mocks exactly. The
--    formal letters are in frontend/src/data/letters/letter-AN-10N.pdf and are uploaded
--    to the "announcement-letters" bucket as AN-10N.pdf by database/scripts/upload-letters.js
--    (bucket and policies: 8-storage.sql).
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
    (3, 'A', 'admin@example.com',      'DEMO ADMIN',          '880808070003', 'F', 'MDID-0000003'),
    (4, 'S', 'superadmin@example.com', 'DEMO SUPER ADMIN',    '800303070004', 'M', 'MDID-0000004');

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
--    data/lrt-lines.json and data/lrt-stations.json
-- -----------------------------------------------------------------------------
INSERT INTO LRT_LINES (LINE_ID, NAME, BADGE, COLOR) VALUES
    ('island_mainline', 'Mutiara Line (Island Corridor)', 'Mutiara Mainline', '#0055b8'),
    ('cross_channel', 'Cross-Channel Alignment (Macallum – Penang Sentral)', 'Cross-Channel Link', '#f59e0b');

-- Latest works: MRT Corp updates of 16 November 2026 (island) and 5 November 2026 (Penang Sentral).
INSERT INTO LRT_STATIONS (STATION_ID, CODE, NAME, LINE_ID, ZONE, AREA, STRUCTURE_TYPE, STATUS, CURRENT_PHASE,
                          WORKS_UPDATED_ON, DESCRIPTION, LANDMARK, FACILITIES, LATITUDE, LONGITUDE, SVG_X, SVG_Y, LABEL_POSITION, WORKS_SOURCE_URL)
SELECT V.*, CASE V.STATION_ID
         WHEN 'st-penang-sentral' THEN 'https://www.mymrt.com.my/wp-content/uploads/2026/11/MRTC-FOR-IMMEDIATE-RELEASE-MRT-CORP-AWARDS-CIVIL-MAIN-CONTRACT-2-PACKAGE-FOR-LRT-MUTIARA-LINE-website.pdf'
         ELSE 'https://laluanmutiara.mymrt.com.my/segment-1-cmc1-package-aerial-photos-and-project-progress-update-as-of-16-november-2026' END
  FROM (VALUES
    ('st-silicon-island', 'A01', 'Silicon Island', 'island_mainline', 'South Island & Reclamation', 'Silicon Island',
     'Elevated', 'ongoing', 'Depot site: site setup and preliminary test piling', DATE '2026-11-16',
     'Southern terminus and primary rolling stock maintenance depot serving the green tech park.',
     'Penang South Island (PSI) Tech Park',
     ARRAY['Park & Ride', 'Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.271, 100.258, 80, 440, 'bottom'),
    ('st-pdl', 'S02', 'Permatang Damar Laut', 'island_mainline', 'South Island & Reclamation', 'Permatang Damar Laut',
     'Elevated', 'ongoing', 'Site setup and site investigation for Entrances A and B', DATE '2026-11-16',
     'Coastal gateway station connecting southern island residents to the main transit spine.',
     'Lebuhraya Tun Dr Lim Chong Eu South',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.2805, 100.264, 140, 440, 'top'),
    ('st-pia', 'S03', 'Penang International Airport', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated Interchange', 'ongoing', 'Site setup and preparing a temporary platform for crosshead works', DATE '2026-11-16',
     'Direct climate-controlled skybridge link to Penang International Airport terminal and multi-storey car park.',
     'Penang International Airport (PIA)',
     ARRAY['Airport Link', 'Bus Hub', 'Barrier-Free'], 5.2971, 100.2768, 205, 440, 'bottom'),
    ('st-sungai-tiram', 'S04', 'Sungai Tiram', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Station bored piling complete. Viaduct bored piling and pile cap works continue', DATE '2026-11-16',
     'Serves commercial and logistics hubs immediately north of the airport precinct.',
     'Sungai Tiram Commercial Hub',
     ARRAY['Bus Hub', 'Barrier-Free'], 5.3045, 100.281, 265, 425, 'top'),
    ('st-fiz-south', 'S05', 'FIZ South', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Key commuter hub serving Phase 4 of the Bayan Lepas Free Industrial Zone.',
     'Bayan Lepas FIZ Phase 4',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.3112, 100.2865, 320, 395, 'bottom'),
    ('st-fiz-north', 'S06', 'Free Industrial Zone (FIZ)', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'High-capacity station serving multinational semiconductor and manufacturing campuses.',
     'Bayan Lepas FIZ Phase 1–3',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.3188, 100.2898, 370, 365, 'top'),
    ('st-jalan-tengah', 'S07', 'Jalan Tengah', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Baru',
     'Elevated', 'ongoing', 'Bored piling and road widening', DATE '2026-11-16',
     'Connects Bayan Baru township, Pantai Hospital, and surrounding residential neighbourhoods.',
     'Giant Bayan Baru & Pantai Hospital',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.3248, 100.2845, 420, 335, 'bottom'),
    ('st-spice', 'S08', 'SPICE', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Baru',
     'Elevated', 'ongoing', 'Bored piling and pile cap works', DATE '2026-11-16',
     'Serves the Subterranean Penang International Convention and Exhibition (SPICE) Arena and Relau corridor.',
     'SPICE Arena & Convention Centre',
     ARRAY['Park & Ride', 'Bus Hub', 'Barrier-Free'], 5.3292, 100.2798, 470, 305, 'top'),
    ('st-bukit-jambul', 'S09', 'Bukit Jambul', 'island_mainline', 'Bayan Lepas & Airport', 'Bukit Jambul',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Provides transit connectivity to Bukit Jambul Complex, INTI College, and high-density housing.',
     'Kompleks Bukit Jambul',
     ARRAY['Bus Hub', 'Barrier-Free'], 5.3352, 100.2912, 515, 275, 'bottom'),
    ('st-sungai-nibong', 'S10', 'Sungai Nibong', 'island_mainline', 'Bayan Lepas & Airport', 'Sungai Nibong',
     'Elevated Interchange', 'ongoing', 'Utilities relocation', DATE '2026-11-16',
     'Major multimodal hub integrated with the Sungai Nibong Express Bus Terminal and Pesta site.',
     'Sungai Nibong Express Bus Terminal & Tapak Pesta',
     ARRAY['Park & Ride', 'Bus Hub', 'Interchange', 'Barrier-Free'], 5.33438, 100.29499, 560, 245, 'top'),
    ('st-sungai-dua', 'S11', 'Sungai Dua (USM)', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Station bored piling complete. Viaduct bored piling and pile cap works continue', DATE '2026-11-16',
     'Primary university station serving Universiti Sains Malaysia (USM) main campus and Sungai Dua commercial belt.',
     'Universiti Sains Malaysia (USM)',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.34317, 100.30059, 605, 215, 'bottom'),
    ('st-batu-uban', 'S12', 'Batu Uban', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Road diversion', DATE '2026-11-16',
     'Located near the First Penang Bridge interchange and Batu Uban residential condominiums.',
     'Batu Uban & Sultan Abdul Halim Muadzam Shah Highway',
     ARRAY['Bus Hub', 'Barrier-Free'], 5.34949, 100.30392, 645, 190, 'top'),
    ('st-jalan-universiti', 'S13', 'Jalan Universiti', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Road diversion', DATE '2026-11-16',
     'Direct access to Universiti Sains Malaysia (USM) and nearby sports and youth facilities.',
     'Universiti Sains Malaysia (USM)',
     ARRAY['Barrier-Free'], 5.36084, 100.31079, 665, 178, 'top'),
    ('st-gelugor', 'S14', 'Gelugor', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Serves Taman Tun Sardon, RECSAM, and the historic Gelugor town corridor.',
     'Lotus''s E-Gate & Taman Tun Sardon',
     ARRAY['Bus Hub', 'Barrier-Free'], 5.36683, 100.31059, 685, 165, 'bottom'),
    ('st-the-light', 'S15', 'Penang Waterfront', 'island_mainline', 'Gelugor & Jelutong', 'Jelutong',
     'Elevated', 'ongoing', 'Station bored piling complete. Viaduct bored piling and pile cap works continue', DATE '2026-11-16',
     'Waterfront transit-oriented station integrated with The Light City convention and retail precinct.',
     'The Light Waterfront & PWCC',
     ARRAY['Park & Ride', 'Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.3792, 100.3185, 725, 145, 'top'),
    ('st-east-jelutong', 'S16', 'East Jelutong', 'island_mainline', 'Gelugor & Jelutong', 'Jelutong',
     'Elevated', 'ongoing', 'Traffic management and piloting works', DATE '2026-11-16',
     'Positioned along Tun Dr Lim Chong Eu Expressway serving Jelutong high-rise neighbourhoods.',
     'Lebuhraya Tun Dr Lim Chong Eu (Jelutong Section)',
     ARRAY['Bus Hub', 'Barrier-Free'], 5.3888, 100.316, 765, 125, 'bottom'),
    ('st-sungai-pinang', 'S17', 'Sungai Pinang', 'island_mainline', 'Gelugor & Jelutong', 'Jelutong',
     'Elevated', 'ongoing', 'Traffic management and piloting works', DATE '2026-11-16',
     'Serves Karpal Singh Drive, Bandar Baru Air Itam feeder links, and Sungai Pinang neighbourhoods.',
     'Karpal Singh Drive & Sungai Pinang',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.3985, 100.3248, 805, 105, 'top'),
    ('st-bandar-sri-pinang', 'S18', 'Bandar Sri Pinang', 'island_mainline', 'George Town Core', 'Macallum',
     'Elevated Interchange', 'ongoing', 'Preparing for crosshead launching', DATE '2026-11-16',
     'Strategic junction station where the Cross-Channel rail bridge branches east across the Penang Strait to Penang Sentral.',
     'Bandar Sri Pinang Waterfront',
     ARRAY['Interchange', 'Park & Ride', 'Bus Hub', 'Barrier-Free'], 5.4042, 100.3292, 840, 175, 'left'),
    ('st-macallum', 'S19', 'Macallum', 'island_mainline', 'George Town Core', 'Macallum',
     'Elevated', 'ongoing', 'Bored piling', DATE '2026-11-16',
     'Serves Macallum Street Ghaut residential flats, heritage buffer edge, and Tun Dr Lim Chong Eu corridor.',
     'Lebuh Macallum & Gat Lebuh Macallum',
     ARRAY['Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.4098, 100.3305, 840, 115, 'left'),
    ('st-komtar', 'S20', 'Komtar', 'island_mainline', 'George Town Core', 'Komtar',
     'Elevated Interchange', 'ongoing', 'Station bored piling complete. Viaduct bored piling and traffic management continue', DATE '2026-11-16',
     'Northern island terminus in the heart of George Town, integrated with Komtar Bus Terminal and Prangin Mall.',
     'KOMTAR Tower, Prangin Mall & 1st Avenue',
     ARRAY['Interchange', 'Bus Hub', 'Barrier-Free', 'Bicycle Parking'], 5.4145, 100.3308, 840, 55, 'top'),
    ('st-penang-sentral', 'S31', 'Penang Sentral', 'cross_channel', 'Seberang Perai Cross-Channel', 'Penang Sentral',
     'Elevated Interchange', 'upcoming', 'Contract awarded in November 2026. Construction is due to start in 2027', DATE '2026-11-05',
     'Mainland Seberang Perai terminus linked via the 4.5 km cross-channel rail bridge, providing seamless transfer to KTMB ETS/Komuter, Ferry, and Express Buses.',
     'Penang Sentral Integrated Transport Hub & Butterworth KTMB',
     ARRAY['Interchange', 'Ferry / KTMB Link', 'Park & Ride', 'Bus Hub', 'Barrier-Free'], 5.3948, 100.3652, 945, 175, 'top'))
    AS V (STATION_ID);

-- -----------------------------------------------------------------------------
-- 7.3 BUSINESSES
--    data/shops.json (directory shops, no owner login) plus the business demo
--    account's own kopitiam. One pending application keeps the admin queue non-empty.
-- -----------------------------------------------------------------------------
INSERT INTO BUSINESS_PREMISES (PREMISE_ID, OWNER_ID, NAME, REG_NO, BUSINESS_TYPE, ADDRESS, LATITUDE, LONGITUDE) VALUES
    ('BP-KOPITIAM', pg_temp.UID(2), 'Jelutong Hainan Kopitiam', '202301234567 (0012345-X)', 'food_beverage',
     '18, Jalan Jelutong, 11600 Jelutong, Pulau Pinang', 5.3888, 100.316),
    ('BP-HAIBENG', NULL, 'Kedai Kopi Hai Beng', '201901112233 (0045671-A)', 'food_beverage',
     'Lebuh Macallum, 10300 George Town, Pulau Pinang', 5.4095, 100.3282),
    ('BP-SERIMUTIARA', NULL, 'Nasi Kandar Seri Mutiara', '201703345566 (0023890-K)', 'food_beverage',
     'Jalan Penang, 10000 George Town (Komtar), Pulau Pinang', 5.414, 100.331),
    ('BP-LIMHARDWARE', NULL, 'Lim''s Hardware', '200805567788 (0081234-P)', 'retail',
     'Jalan Jelutong, 11600 Jelutong, Pulau Pinang', 5.3885, 100.3165),
    ('BP-GURDWARAOPTICAL', NULL, 'Gurdwara Optical', '201206678899 (0067345-T)', 'retail',
     'Jalan Gurdwara, 10300 George Town (Komtar), Pulau Pinang', 5.412734, 100.328339),
    ('BP-KERAMATBAKERY', NULL, 'Keramat Bakery', '201508890011 (0099876-H)', 'food_beverage',
     'Jalan Dato Keramat, 10150 George Town (Komtar), Pulau Pinang', 5.413664, 100.32773),
    ('BP-MAGAZINEPRINT', NULL, 'Magazine Road Printing', '201004412345 (0054321-W)', 'services',
     'Jalan Magazine, 10300 George Town (Macallum), Pulau Pinang', 5.412469, 100.331883),
    ('BP-PERAKCLINIC', NULL, 'Perak Road Family Clinic', '201811123456 (0076543-D)', 'health',
     'Jalan Perak, 11600 Jelutong, Pulau Pinang', 5.391456, 100.313335),
    ('BP-BAYANMART', NULL, 'Bayan Baru Mini Mart', '201609987654 (0034567-M)', 'retail',
     'Jalan Sultan Azlan Shah, 11900 Bayan Lepas, Pulau Pinang', 5.320268, 100.289423),
    ('BP-AYERITAMFLORIST', NULL, 'Ayer Itam Florist', '202002223344 (0011223-V)', 'retail',
     'Jalan Ayer Itam, 11500 Ayer Itam, Pulau Pinang', 5.405115, 100.293583);

-- One pending application so the admin review queue has an item (no real file behind it).
INSERT INTO BUSINESS_APPLICATIONS (APPLICATION_ID, KIND, APPLICANT_ID, BUSINESS_NAME, REG_NO, BUSINESS_TYPE, CONTACT_PHONE,
                                   PREMISE_ADDRESS, LATITUDE, LONGITUDE, SUBMITTED_AT) VALUES
    ('BA-1', 'account', pg_temp.UID(1), 'Demo Resident Laundry', '202401999888 (0099001-K)', 'services',
     '012-345 6789', '5, Jalan Gurdwara, 10300 George Town, Pulau Pinang', 5.4130, 100.3284,
     TIMESTAMPTZ '2026-10-16 10:00+08');
INSERT INTO APPLICATION_DOCUMENTS (APPLICATION_ID, FILE_NAME, FILE_PATH) VALUES
    ('BA-1', 'ssm-certificate.pdf', 'a0000000-0000-4000-8000-000000000001/ssm-certificate.pdf');

-- -----------------------------------------------------------------------------
-- 7.4 TICKETS & FEEDBACK
--    data/tickets.json: 15 tickets with their full progress history. Guest tickets
--    (no submittedByEmail) have SUBMITTED_BY NULL. Tickets that showed a photo in the
--    mock have no image file here, so no TICKET_PHOTOS rows are seeded.
--    The trigger TF_TICKET_UPDATES_SYNC copies each ticket's latest status/timestamp.
-- -----------------------------------------------------------------------------
INSERT INTO TICKETS (TICKET_ID, CATEGORY, LOCATION, LATITUDE, LONGITUDE, DESCRIPTION, STATUS, SUBMITTED_BY, PREMISE_ID,
                     SUBMITTED_AT, UPDATED_AT) VALUES
    ('FB-2041', 'noise', 'Macallum', 5.4093, 100.331, 'Loud piling after 10pm.', 'in_progress',
     pg_temp.UID(1), NULL, TIMESTAMPTZ '2026-10-11 23:12+08', TIMESTAMPTZ '2026-10-13 14:05+08'),
    ('FB-2038', 'pedestrian_access', 'Komtar', 5.4141, 100.3294,
     'The walkway beside the bus stop is blocked by a construction barrier.', 'resolved',
     pg_temp.UID(1), NULL, TIMESTAMPTZ '2026-10-06 08:40+08', TIMESTAMPTZ '2026-10-09 17:20+08'),
    ('FB-2046', 'safety', 'Komtar', 5.4136, 100.3312,
     'Loose scaffolding netting is hanging over the footpath near the station entrance.', 'received',
     pg_temp.UID(1), NULL, TIMESTAMPTZ '2026-10-15 18:02+08', TIMESTAMPTZ '2026-10-15 18:02+08'),
    ('FB-2035', 'business_access', 'Jelutong', 5.3888, 100.316,
     'Delivery lorries can no longer reach our shop front since the lane closure. Suppliers are turning away.',
     'under_review', pg_temp.UID(2), 'BP-KOPITIAM',
     TIMESTAMPTZ '2026-10-09 10:25+08', TIMESTAMPTZ '2026-10-12 11:40+08'),
    ('FB-2033', 'traffic', 'Jelutong', 5.3888, 100.316,
     'Customer parking bays in front of the shop were removed without any notice.', 'in_progress',
     pg_temp.UID(2), 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-04 15:10+08', TIMESTAMPTZ '2026-10-10 09:00+08'),
    ('FB-2022', 'dust', 'Jelutong', 5.4183, 100.3364,
     'Fine dust is settling on food and tables at our outdoor seating area.', 'resolved',
     pg_temp.UID(2), NULL, TIMESTAMPTZ '2026-09-24 09:05+08', TIMESTAMPTZ '2026-09-30 16:45+08'),
    ('FB-2030', 'dust', 'Gelugor', 5.358, 100.306,
     'Dust from the excavation area is blowing onto nearby houses.', 'received',
     NULL, NULL, TIMESTAMPTZ '2026-10-08 07:50+08', TIMESTAMPTZ '2026-10-08 07:50+08'),
    ('FB-2027', 'traffic', 'Bayan Lepas', 5.294, 100.267,
     'Long queues at the temporary junction during the evening rush.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-10-01 18:30+08', TIMESTAMPTZ '2026-10-05 12:10+08'),
    ('FB-2005', 'dust', 'Gelugor', 5.3738, 100.3121,
     'Thick dust from the excavation site is blowing onto the shophouses.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-02 09:10+08', TIMESTAMPTZ '2026-09-05 16:45+08'),
    ('FB-2008', 'traffic', 'Sungai Nibong', 5.3438, 100.3009,
     'Lane closure near the bus terminal is causing long queues every morning.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-08 07:55+08', TIMESTAMPTZ '2026-09-10 11:20+08'),
    ('FB-2011', 'noise', 'Bukit Jambul', 5.3355, 100.2915,
     'Generator running through the night next to the apartments.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-12 23:40+08', TIMESTAMPTZ '2026-09-14 17:00+08'),
    ('FB-2014', 'pedestrian_access', 'Penang International Airport', 5.2975, 100.2772,
     'No safe path to the bus stop since the hoarding went up.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-15 08:20+08', TIMESTAMPTZ '2026-09-18 15:40+08'),
    ('FB-2017', 'safety', 'The Light', 5.3795, 100.3188,
     'Loose hoarding panel is swinging in the wind near the junction.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-20 17:05+08', TIMESTAMPTZ '2026-09-21 10:15+08'),
    ('FB-2019', 'business_access', 'Sungai Pinang', 5.3988, 100.3251,
     'Customers cannot reach our shop entrance because of the site fencing.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-23 10:00+08', TIMESTAMPTZ '2026-09-26 14:30+08'),
    ('FB-2025', 'other', 'Batu Uban', 5.3615, 100.3098,
     'Construction lights are shining straight into our bedroom windows.', 'resolved',
     NULL, NULL, TIMESTAMPTZ '2026-09-27 21:15+08', TIMESTAMPTZ '2026-09-29 20:00+08');

INSERT INTO TICKET_UPDATES (TICKET_ID, STATUS, MESSAGE, BY_LABEL, AT) VALUES
    ('FB-2041', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-11 23:12+08'),
    ('FB-2041', 'under_review', 'Forwarded to the site contractor for explanation.',               'Community Liaison', TIMESTAMPTZ '2026-10-12 09:30+08'),
    ('FB-2041', 'in_progress',  'Contractor reminded of permitted hours. Monitoring tonight.',     'Site Safety Team',  TIMESTAMPTZ '2026-10-13 14:05+08'),
    ('FB-2038', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-06 08:40+08'),
    ('FB-2038', 'under_review', 'Site team will inspect the barrier position.',                    'Community Liaison', TIMESTAMPTZ '2026-10-07 10:15+08'),
    ('FB-2038', 'in_progress',  'Barrier is being moved back to clear a 1.5 m walkway.',            'Site Safety Team',  TIMESTAMPTZ '2026-10-08 13:00+08'),
    ('FB-2038', 'resolved',     'Barrier moved and the walkway is open again. Thank you for flagging this.', 'Site Safety Team', TIMESTAMPTZ '2026-10-09 17:20+08'),
    ('FB-2046', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-15 18:02+08'),
    ('FB-2035', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-09 10:25+08'),
    ('FB-2035', 'under_review', 'Passed to the traffic management team to look at a temporary loading bay.', 'Traffic Management', TIMESTAMPTZ '2026-10-12 11:40+08'),
    ('FB-2033', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-04 15:10+08'),
    ('FB-2033', 'under_review', 'Checking the traffic plan for this section.',                     'Traffic Management', TIMESTAMPTZ '2026-10-06 10:00+08'),
    ('FB-2033', 'in_progress',  'Six temporary bays are being marked on the opposite side of the road.', 'Traffic Management', TIMESTAMPTZ '2026-10-10 09:00+08'),
    ('FB-2022', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-24 09:05+08'),
    ('FB-2022', 'in_progress',  'Contractor is wetting the site twice a day and fitting dust screens.', 'Site Safety Team', TIMESTAMPTZ '2026-09-26 11:30+08'),
    ('FB-2022', 'resolved',     'Dust screens installed and checked on site. Let us know if it returns.', 'Site Safety Team', TIMESTAMPTZ '2026-09-30 16:45+08'),
    ('FB-2030', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-08 07:50+08'),
    ('FB-2027', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-10-01 18:30+08'),
    ('FB-2027', 'in_progress',  'Traffic marshals added between 5 pm and 7 pm.',                   'Traffic Management', TIMESTAMPTZ '2026-10-03 09:20+08'),
    ('FB-2027', 'resolved',     'Signal timing adjusted and queues have cleared.',                 'Traffic Management', TIMESTAMPTZ '2026-10-05 12:10+08'),
    ('FB-2005', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-02 09:10+08'),
    ('FB-2005', 'under_review', 'Site team will check the dust control on the excavation.',        'Community Liaison', TIMESTAMPTZ '2026-09-02 15:30+08'),
    ('FB-2005', 'in_progress',  'Water spraying increased to every two hours.',                    'Environmental Team', TIMESTAMPTZ '2026-09-03 10:00+08'),
    ('FB-2005', 'resolved',     'Dust screens raised along the site edge and spraying continues daily.', 'Environmental Team', TIMESTAMPTZ '2026-09-05 16:45+08'),
    ('FB-2008', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-08 07:55+08'),
    ('FB-2008', 'under_review', 'Traffic management plan sent for review.',                       'Traffic Management', TIMESTAMPTZ '2026-09-08 14:00+08'),
    ('FB-2008', 'resolved',     'Lane closure moved to off-peak hours (10am to 4pm).',            'Traffic Management', TIMESTAMPTZ '2026-09-10 11:20+08'),
    ('FB-2011', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-12 23:40+08'),
    ('FB-2011', 'in_progress',  'Contractor told to switch off the generator after 10pm.',         'Site Safety Team',  TIMESTAMPTZ '2026-09-13 09:30+08'),
    ('FB-2011', 'resolved',     'Generator relocated away from homes and fitted with a silencer.', 'Site Safety Team',  TIMESTAMPTZ '2026-09-14 17:00+08'),
    ('FB-2014', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-15 08:20+08'),
    ('FB-2014', 'under_review', 'Site team will mark out a temporary walkway.',                   'Community Liaison', TIMESTAMPTZ '2026-09-15 13:10+08'),
    ('FB-2014', 'in_progress',  'Temporary walkway with barriers being installed.',               'Site Safety Team',  TIMESTAMPTZ '2026-09-16 09:00+08'),
    ('FB-2014', 'resolved',     'Covered temporary walkway to the bus stop is now open.',          'Site Safety Team',  TIMESTAMPTZ '2026-09-18 15:40+08'),
    ('FB-2017', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-20 17:05+08'),
    ('FB-2017', 'in_progress',  'Crew sent to secure the panel today.',                           'Site Safety Team',  TIMESTAMPTZ '2026-09-20 18:30+08'),
    ('FB-2017', 'resolved',     'Panel re-fixed and all hoarding along the stretch checked.',      'Site Safety Team',  TIMESTAMPTZ '2026-09-21 10:15+08'),
    ('FB-2019', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-23 10:00+08'),
    ('FB-2019', 'under_review', 'Business liaison will visit the premise.',                       'Business Liaison',  TIMESTAMPTZ '2026-09-23 16:20+08'),
    ('FB-2019', 'in_progress',  'Fence line being adjusted to leave a 2 m access lane.',           'Site Safety Team',  TIMESTAMPTZ '2026-09-25 09:00+08'),
    ('FB-2019', 'resolved',     'Access lane and signage to the shop entrance are in place.',      'Business Liaison',  TIMESTAMPTZ '2026-09-26 14:30+08'),
    ('FB-2025', 'received',     'We have received your ticket.',                                   'System',            TIMESTAMPTZ '2026-09-27 21:15+08'),
    ('FB-2025', 'under_review', 'Site team will check the lighting angle tonight.',               'Community Liaison', TIMESTAMPTZ '2026-09-28 09:40+08'),
    ('FB-2025', 'resolved',     'Floodlights re-angled and fitted with shields.',                 'Site Safety Team',  TIMESTAMPTZ '2026-09-29 20:00+08');

INSERT INTO FEEDBACK (FEEDBACK_ID, CATEGORY, MESSAGE, SUBMITTED_BY, SUBMITTED_AT) VALUES
    ('FBK-1', 'compliment', 'The weekend closure notices were clear and early. Thank you.', pg_temp.UID(1), TIMESTAMPTZ '2026-10-15 12:00+08');

-- -----------------------------------------------------------------------------
-- 7.5 CLOSURES, ANNOUNCEMENTS, WORK PACKAGES
--    data/closures.json, data/announcements.json, data/construction-schedule.json
--    Only the closure rows carry PATH/HOURS; access notices are info for nearby businesses.
-- -----------------------------------------------------------------------------
INSERT INTO ROAD_CLOSURES (CLOSURE_ID, KIND, TITLE, ROAD, AREA, REASON, ALTERNATIVE, PEDESTRIAN, EXTENT, HOURS_FROM, HOURS_TO,
                           PATH, LATITUDE, LONGITUDE, START_AT, END_AT, STATUS, CREATED_BY, CREATED_BY_LABEL, CREATED_AT) VALUES
    ('RC-1061', 'closure', 'Jalan Gurdwara', 'Jalan Gurdwara', 'Komtar', 'Utility trench for the Komtar station entrance', '',
     'Footpath closed; cross at Jalan Dato Keramat', 'full', NULL, NULL,
     '[{"latitude": 5.413373, "longitude": 100.328424}, {"latitude": 5.41307, "longitude": 100.328411},
       {"latitude": 5.412734, "longitude": 100.328339}, {"latitude": 5.412273, "longitude": 100.328272},
       {"latitude": 5.411732, "longitude": 100.328193}, {"latitude": 5.41124, "longitude": 100.328121},
       {"latitude": 5.410909, "longitude": 100.328072}, {"latitude": 5.410691, "longitude": 100.32804}]'::JSONB,
     5.411732, 100.328193, TIMESTAMPTZ '2026-10-18 00:00+08', TIMESTAMPTZ '2026-11-22 23:59+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-14 10:00+08'),
    ('RC-1042', 'closure', 'Lebuh Macallum', 'Lebuh Macallum', 'Macallum', 'Station box excavation and piling', '',
     'Covered walkway on the north side of the road', 'partial', NULL, NULL,
     '[{"latitude": 5.410338, "longitude": 100.328069}, {"latitude": 5.409628, "longitude": 100.329451},
       {"latitude": 5.409517, "longitude": 100.329679}, {"latitude": 5.409147, "longitude": 100.330453},
       {"latitude": 5.408959, "longitude": 100.330874}, {"latitude": 5.408928, "longitude": 100.330935}]'::JSONB,
     5.409147, 100.330453, TIMESTAMPTZ '2026-10-10 22:00+08', TIMESTAMPTZ '2026-11-05 05:00+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-08 09:00+08'),
    ('RC-1047', 'closure', 'Jalan Jelutong (night only)', 'Jalan Jelutong', 'Jelutong', 'Utility diversion across the carriageway', '',
     'Footpath stays open; use the signalised crossing at Jalan Perak', 'full', TIME '23:00', TIME '05:00',
     '[{"latitude": 5.391211, "longitude": 100.313382}, {"latitude": 5.390991, "longitude": 100.313295},
       {"latitude": 5.39066, "longitude": 100.313155}, {"latitude": 5.390205, "longitude": 100.313095},
       {"latitude": 5.389844, "longitude": 100.31303}, {"latitude": 5.389599, "longitude": 100.312986},
       {"latitude": 5.389332, "longitude": 100.312948}, {"latitude": 5.388976, "longitude": 100.312896},
       {"latitude": 5.388354, "longitude": 100.312807}, {"latitude": 5.388107, "longitude": 100.312771},
       {"latitude": 5.387659, "longitude": 100.312704}, {"latitude": 5.38724, "longitude": 100.312642},
       {"latitude": 5.386919, "longitude": 100.312614}]'::JSONB,
     5.389332, 100.312948, TIMESTAMPTZ '2026-11-01 23:00+08', TIMESTAMPTZ '2026-11-20 05:00+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-12 14:30+08'),
    ('RC-1053', 'closure', 'Jalan Penang (near Komtar, night only)', 'Jalan Penang', 'Komtar', 'Viaduct pier works over the outer lane', '',
     'Temporary walkway through the Komtar podium', 'full', TIME '22:00', TIME '06:00',
     '[{"latitude": 5.414501, "longitude": 100.328868}, {"latitude": 5.414965, "longitude": 100.329039},
       {"latitude": 5.41518, "longitude": 100.329107}, {"latitude": 5.415409, "longitude": 100.329184},
       {"latitude": 5.41615, "longitude": 100.329445}, {"latitude": 5.416423, "longitude": 100.329604},
       {"latitude": 5.416706, "longitude": 100.32988}, {"latitude": 5.416912, "longitude": 100.329856}]'::JSONB,
     5.41615, 100.329445, TIMESTAMPTZ '2026-10-20 00:00+08', TIMESTAMPTZ '2026-12-15 23:59+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-15 10:00+08'),
    ('RC-1058', 'closure', 'Jalan Sultan Azlan Shah (slip road, night only)', 'Jalan Sultan Azlan Shah', 'Bayan Lepas',
     'Launching gantry crossing for the elevated guideway', '', 'No change', 'partial', TIME '23:00', TIME '05:00',
     '[{"latitude": 5.320037, "longitude": 100.289292}, {"latitude": 5.319555, "longitude": 100.289023},
       {"latitude": 5.319067, "longitude": 100.288748}, {"latitude": 5.318847, "longitude": 100.288616},
       {"latitude": 5.31839, "longitude": 100.288347}]'::JSONB,
     5.319067, 100.288748, TIMESTAMPTZ '2026-11-10 23:00+08', TIMESTAMPTZ '2026-12-05 05:00+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-18 16:00+08'),
    ('RC-1031', 'closure', 'Jalan Masjid Negeri', 'Jalan Masjid Negeri', 'Gelugor', 'Water main relocation', '',
     'Footpath on the mosque side closed; cross at the traffic lights', 'full', NULL, NULL,
     '[{"latitude": 5.401571, "longitude": 100.304108}, {"latitude": 5.400846, "longitude": 100.30409},
       {"latitude": 5.400568, "longitude": 100.304075}, {"latitude": 5.400086, "longitude": 100.304033},
       {"latitude": 5.399656, "longitude": 100.303988}, {"latitude": 5.399238, "longitude": 100.303926},
       {"latitude": 5.398985, "longitude": 100.30388}, {"latitude": 5.398512, "longitude": 100.303825}]'::JSONB,
     5.399656, 100.303988, TIMESTAMPTZ '2026-09-01 22:00+08', TIMESTAMPTZ '2026-10-10 05:00+08', 'ended',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-08-25 09:00+08'),
    ('AN-1042', 'access', 'Front entrance blocked by hoarding', '', 'Macallum', '',
     'Enter via back lane, Lorong Macallum 3', NULL, NULL, NULL, NULL, NULL,
     5.4095, 100.3282, TIMESTAMPTZ '2026-10-12 08:00+08', TIMESTAMPTZ '2026-11-30 23:59+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-12 08:00+08'),
    ('AN-1045', 'access', 'Loading bay restricted 8am-6pm', '', 'Jelutong', '',
     'Deliveries before 8am or after 6pm', NULL, NULL, NULL, NULL, NULL,
     5.3885, 100.3165, TIMESTAMPTZ '2026-10-05 08:00+08', TIMESTAMPTZ '2026-11-15 23:59+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-05 08:00+08'),
    ('AN-1051', 'access', 'Parking bays removed', '', 'Komtar', '',
     'Free parking at Komtar Level 3 with receipt', NULL, NULL, NULL, NULL, NULL,
     5.414, 100.331, TIMESTAMPTZ '2026-10-01 08:00+08', TIMESTAMPTZ '2026-12-15 23:59+08', 'active',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-01 08:00+08');

INSERT INTO ANNOUNCEMENTS (ANNOUNCEMENT_ID, TITLE, BODY, TYPE, AREA, PINNED, PUBLISHED_AT, CREATED_BY, CREATED_BY_LABEL, LETTER_PATH) VALUES
    ('AN-101', 'Weekend Lane Contraction Along Jalan Magazine & Komtar',
     $txt$Two-lane contraflow will be in effect near Komtar Interchange (S20) from Saturday 10:00 PM to Monday 5:00 AM to facilitate diaphragm wall cage lowering and concrete pouring.$txt$,
     'closure', 'Komtar', TRUE, TIMESTAMPTZ '2026-10-17 06:00+08', pg_temp.UID(3), 'MRT Corp Corridor Control', 'AN-101.pdf'),
    ('AN-102', 'Night Viaduct Segment Launching at Bayan Lepas FIZ',
     $txt$Precast box girder segment launching using overhead gantry cranes will take place along Jalan Sultan Azlan Shah between Free Industrial Zone (FIZ) (S06) and Jalan Tengah (S07) from 11:00 PM to 5:00 AM. The work is scheduled overnight to limit disruption during peak travel periods, but road users on this stretch should expect slower traffic during these hours. Nearby residents and business premises may notice machinery noise and work lighting overnight, and lighting will be directed towards the work zone where practicable. For safety, please stay clear of the marked work zone, do not stop beneath the launching area, and follow all signboards and instructions from site personnel. Any concerns can be reported through the MutiaraConnect Support page.$txt$,
     'construction', 'Bayan Lepas', TRUE, TIMESTAMPTZ '2026-10-17 03:00+08', pg_temp.UID(3), 'SRS Consortium Engineering', 'AN-102.pdf'),
    ('AN-103', 'Geotechnical & Marine Barge Survey in Penang Strait',
     $txt$Marine borehole investigation barges are operating along the Cross-Channel Link alignment between Macallum (S19) and Penang Sentral (S31). Ferry operations remain unaffected.$txt$,
     'construction', 'Butterworth', FALSE, TIMESTAMPTZ '2026-10-16 10:30+08', pg_temp.UID(3), 'Marine Works Package Team', 'AN-103.pdf'),
    ('AN-104', 'Covered Pedestrian Walkway Realigned at USM & Sungai Dua',
     $txt$A new barrier-free covered walkway with solar lighting and tactile paving has opened outside USM main gate near Station S13 (Jalan Universiti) to maintain safe student and resident access.$txt$,
     'general', 'Gelugor', FALSE, TIMESTAMPTZ '2026-10-15 09:15+08', pg_temp.UID(3), 'Community Liaison Unit', 'AN-104.pdf'),
    ('AN-105', 'Utility Relocation Completed Ahead of Schedule at Macallum',
     $txt$High-voltage cable and water main diversion works along Gat Lebuh Macallum (Station S19) have been completed. Road surface reinstatement and permanent line markings are now open to traffic.$txt$,
     'construction', 'Macallum', FALSE, TIMESTAMPTZ '2026-10-14 14:20+08', pg_temp.UID(3), 'MRT Corp Corridor Control', 'AN-105.pdf'),
    ('AN-106', 'Public Feedback & Business Premise Support Portal Open',
     $txt$Residents and shop owners along the 29.5 km Mutiara Line corridor can submit noise, dust, or access reports online and request temporary business signage support.$txt$,
     'general', 'George Town', FALSE, TIMESTAMPTZ '2026-10-13 11:00+08', pg_temp.UID(3), 'MutiaraConnect Admin', 'AN-106.pdf');

INSERT INTO CONSTRUCTION_SCHEDULES (SCHEDULE_ID, TITLE, DESCRIPTION, AREA, STARTS_AT, ENDS_AT, STATUS, UPDATED_BY, UPDATED_BY_LABEL, UPDATED_AT) VALUES
    ('CS-301', 'Komtar station diaphragm walls & foundation piling',
     'Diaphragm wall construction, bored piling, and ground anchors around the elevated interchange box near Komtar Bus Terminal.',
     'Komtar', TIMESTAMPTZ '2026-10-01 08:00+08', TIMESTAMPTZ '2026-12-15 18:00+08', 'ongoing',
     pg_temp.UID(3), 'MRT Corp Corridor Control', TIMESTAMPTZ '2026-10-16 10:00+08'),
    ('CS-302', 'Bayan Lepas FIZ viaduct segment erection',
     'Night-time precast segmental box girder launching along Jalan Sultan Azlan Shah serving Free Industrial Zone (FIZ) (S06) and FIZ South (S05).',
     'Bayan Lepas', TIMESTAMPTZ '2026-09-15 08:00+08', TIMESTAMPTZ '2026-11-30 18:00+08', 'ongoing',
     pg_temp.UID(3), 'SRS Consortium Engineering', TIMESTAMPTZ '2026-10-16 15:30+08'),
    ('CS-303', 'Penang Airport station concourse & skybridge linkway',
     'Structural steelwork and concourse slab casting for the direct weather-protected pedestrian skybridge into Penang International Airport.',
     'Bayan Lepas', TIMESTAMPTZ '2026-08-20 08:00+08', TIMESTAMPTZ '2026-12-20 18:00+08', 'ongoing',
     pg_temp.UID(3), 'Airport Package Lead', TIMESTAMPTZ '2026-10-15 11:45+08'),
    ('CS-305', 'Jelutong viaduct pier cap & segment erection',
     'Launching gantry erection of precast segments and noise barrier installation along the Jelutong corridor (S16–S17).',
     'Jelutong', TIMESTAMPTZ '2026-11-10 07:00+08', TIMESTAMPTZ '2027-02-28 18:00+08', 'upcoming',
     pg_temp.UID(3), 'DEMO ADMIN', TIMESTAMPTZ '2026-10-14 16:20+08'),
    ('CS-306', 'Cross-Channel marine bridge pylon geotechnical works',
     'Offshore marine borehole investigation and test piling in the Penang Strait between Macallum (S19) and Penang Sentral (S31).',
     'Butterworth', TIMESTAMPTZ '2026-11-25 08:00+08', TIMESTAMPTZ '2027-04-30 18:00+08', 'upcoming',
     pg_temp.UID(3), 'Marine Works Package Team', TIMESTAMPTZ '2026-10-16 09:00+08'),
    ('CS-290', 'Macallum utility relocation & road reinstatement',
     'Relocation of water mains, high-voltage power cables, and fibre telecoms services ahead of station pier foundation works.',
     'Macallum', TIMESTAMPTZ '2026-08-01 08:00+08', TIMESTAMPTZ '2026-10-05 18:00+08', 'completed',
     pg_temp.UID(3), 'MRT Corp Corridor Control', TIMESTAMPTZ '2026-10-06 09:10+08');

INSERT INTO SCHEDULE_STATIONS (SCHEDULE_ID, STATION_ID) VALUES
    ('CS-301', 'st-komtar'),
    ('CS-302', 'st-fiz-south'),
    ('CS-302', 'st-fiz-north'),
    ('CS-303', 'st-pia'),
    ('CS-305', 'st-east-jelutong'),
    ('CS-305', 'st-sungai-pinang'),
    ('CS-306', 'st-macallum'),
    ('CS-306', 'st-penang-sentral'),
    ('CS-290', 'st-macallum');

INSERT INTO SCHEDULE_CLOSURES (SCHEDULE_ID, CLOSURE_ID) VALUES ('CS-302', 'RC-1058');

INSERT INTO SCHEDULE_ANNOUNCEMENTS (SCHEDULE_ID, ANNOUNCEMENT_ID) VALUES
    ('CS-301', 'AN-101'),
    ('CS-302', 'AN-102'),
    ('CS-290', 'AN-105');

-- -----------------------------------------------------------------------------
-- 7.6 NOTIFICATIONS & AUDIT
--    data/notifications.json. REFERENCE_ID is free text (ticket / application /
--    support request id) and is not a foreign key, so the "example" records can point
--    at demo ids (BA-DEMO-*, SR-DEMO-*) that have no row behind them.
-- -----------------------------------------------------------------------------
INSERT INTO NOTIFICATIONS (NOTIFICATION_ID, RECIPIENT_ID, TYPE, TITLE, BODY, DESTINATION, REFERENCE_ID, PREMISE_ID, CREATED_AT) VALUES
    ('NT-SEC-101', pg_temp.UID(1), 'password_changed', 'Your password was changed',
     'Your account password was changed. If you did not make this change, secure your account and contact support.',
     'settings', NULL, NULL, TIMESTAMPTZ '2026-10-17 09:00+08'),
    ('NT-BA-102', pg_temp.UID(1), 'application_rejected', 'Business account application rejected',
     'The SSM registration document is unreadable. Upload a clear copy and submit a new application.',
     'application', 'BA-DEMO-RESIDENT', NULL, TIMESTAMPTZ '2026-10-16 10:00+08'),
    ('NT-FB-2046-1', pg_temp.UID(1), 'ticket_submitted', 'FB-2046: Ticket submitted',
     'Komtar: We have received your ticket.', 'tickets', 'FB-2046', NULL, TIMESTAMPTZ '2026-10-15 18:02+08'),
    ('NT-SR-3-2', pg_temp.UID(2), 'support_declined', 'Alternative parking: declined',
     'The requested parking area is inside the work zone and cannot be used. Contact the support desk to discuss another location.',
     'business', 'SR-DEMO-3', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-14 14:00+08'),
    ('NT-BA-101', pg_temp.UID(1), 'application_submitted', 'Business account application received',
     'Your application for Macallum Community Store has been received and is pending review.',
     'application', 'BA-DEMO-RESIDENT', NULL, TIMESTAMPTZ '2026-10-14 09:00+08'),
    ('NT-BP-101', pg_temp.UID(2), 'premise_access', 'Night road closure near your premise',
     'Jalan Jelutong is scheduled for nightly 11:00 PM–5:00 AM closures from 1–20 November 2026. The footpath stays open; use the signalised crossing at Jalan Perak. Check Road & Access before arranging deliveries.',
     'business', 'RC-1047', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-14 09:00+08'),
    ('NT-FB-2041-3', pg_temp.UID(1), 'ticket_updated', 'FB-2041: In progress',
     'Macallum: Contractor reminded of permitted hours. Monitoring tonight.', 'tickets', 'FB-2041', NULL,
     TIMESTAMPTZ '2026-10-13 14:05+08'),
    ('NT-SR-2-2', pg_temp.UID(2), 'support_arranged', 'Delivery window: arranged',
     'The team has coordinated a morning delivery window. Check the Business Dashboard for the confirmed arrangements.',
     'business', 'SR-DEMO-2', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-13 14:00+08'),
    ('NT-SR-3-1', pg_temp.UID(2), 'support_submitted', 'Alternative parking request received',
     'Your alternative parking request for Jelutong Hainan Kopitiam is pending review.',
     'business', 'SR-DEMO-3', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-13 09:00+08'),
    ('NT-SR-1-2', pg_temp.UID(2), 'support_arranged', 'Temporary signage: arranged',
     'Directional signage will be placed at the alternative entrance. Check the Business Dashboard for the support desk reply.',
     'business', 'SR-DEMO-1', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-12 14:00+08'),
    ('NT-FB-2035-2', pg_temp.UID(2), 'ticket_updated', 'FB-2035: Under review',
     'Jelutong: Passed to the traffic management team to look at a temporary loading bay.', 'tickets', 'FB-2035', NULL,
     TIMESTAMPTZ '2026-10-12 11:40+08'),
    ('NT-FB-2041-2', pg_temp.UID(1), 'ticket_updated', 'FB-2041: Under review',
     'Macallum: Forwarded to the site contractor for explanation.', 'tickets', 'FB-2041', NULL,
     TIMESTAMPTZ '2026-10-12 09:30+08'),
    ('NT-SR-2-1', pg_temp.UID(2), 'support_submitted', 'Delivery window request received',
     'Your delivery window request for Jelutong Hainan Kopitiam is pending review.',
     'business', 'SR-DEMO-2', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-12 09:00+08'),
    ('NT-FB-2041-1', pg_temp.UID(1), 'ticket_submitted', 'FB-2041: Ticket submitted',
     'Macallum: We have received your ticket.', 'tickets', 'FB-2041', NULL, TIMESTAMPTZ '2026-10-11 23:12+08'),
    ('NT-SR-1-1', pg_temp.UID(2), 'support_submitted', 'Temporary signage request received',
     'Your temporary signage request for Jelutong Hainan Kopitiam is pending review.',
     'business', 'SR-DEMO-1', 'BP-KOPITIAM', TIMESTAMPTZ '2026-10-11 09:00+08'),
    ('NT-FB-2033-3', pg_temp.UID(2), 'ticket_updated', 'FB-2033: In progress',
     'Jelutong: Six temporary bays are being marked on the opposite side of the road.', 'tickets', 'FB-2033', NULL,
     TIMESTAMPTZ '2026-10-10 09:00+08'),
    ('NT-FB-2038-4', pg_temp.UID(1), 'ticket_resolved', 'FB-2038: Resolved',
     'Komtar: Barrier moved and the walkway is open again. Thank you for flagging this.', 'tickets', 'FB-2038', NULL,
     TIMESTAMPTZ '2026-10-09 17:20+08'),
    ('NT-FB-2035-1', pg_temp.UID(2), 'ticket_submitted', 'FB-2035: Ticket submitted',
     'Jelutong: We have received your ticket.', 'tickets', 'FB-2035', NULL, TIMESTAMPTZ '2026-10-09 10:25+08'),
    ('NT-FB-2038-3', pg_temp.UID(1), 'ticket_updated', 'FB-2038: In progress',
     'Komtar: Barrier is being moved back to clear a 1.5 m walkway.', 'tickets', 'FB-2038', NULL,
     TIMESTAMPTZ '2026-10-08 13:00+08'),
    ('NT-FB-2038-2', pg_temp.UID(1), 'ticket_updated', 'FB-2038: Under review',
     'Komtar: Site team will inspect the barrier position.', 'tickets', 'FB-2038', NULL,
     TIMESTAMPTZ '2026-10-07 10:15+08'),
    ('NT-FB-2033-2', pg_temp.UID(2), 'ticket_updated', 'FB-2033: Under review',
     'Jelutong: Checking the traffic plan for this section.', 'tickets', 'FB-2033', NULL,
     TIMESTAMPTZ '2026-10-06 10:00+08'),
    ('NT-FB-2038-1', pg_temp.UID(1), 'ticket_submitted', 'FB-2038: Ticket submitted',
     'Komtar: We have received your ticket.', 'tickets', 'FB-2038', NULL, TIMESTAMPTZ '2026-10-06 08:40+08'),
    ('NT-FB-2033-1', pg_temp.UID(2), 'ticket_submitted', 'FB-2033: Ticket submitted',
     'Jelutong: We have received your ticket.', 'tickets', 'FB-2033', NULL, TIMESTAMPTZ '2026-10-04 15:10+08'),
    ('NT-FB-2022-3', pg_temp.UID(2), 'ticket_resolved', 'FB-2022: Resolved',
     'Jelutong: Dust screens installed and checked on site. Let us know if it returns.', 'tickets', 'FB-2022', NULL,
     TIMESTAMPTZ '2026-09-30 16:45+08'),
    ('NT-FB-2022-2', pg_temp.UID(2), 'ticket_updated', 'FB-2022: In progress',
     'Jelutong: Contractor is wetting the site twice a day and fitting dust screens.', 'tickets', 'FB-2022', NULL,
     TIMESTAMPTZ '2026-09-26 11:30+08'),
    ('NT-FB-2022-1', pg_temp.UID(2), 'ticket_submitted', 'FB-2022: Ticket submitted',
     'Jelutong: We have received your ticket.', 'tickets', 'FB-2022', NULL, TIMESTAMPTZ '2026-09-24 09:05+08'),
    ('NT-BA-103', pg_temp.UID(2), 'application_approved', 'Business account application approved',
     'Your application for Jelutong Hainan Kopitiam has been approved. Your account can now use the Business Dashboard.',
     'business', 'BA-DEMO-BUSINESS', 'BP-KOPITIAM', TIMESTAMPTZ '2026-09-23 14:00+08');

COMMIT;
