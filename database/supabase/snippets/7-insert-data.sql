-- =============================================================================
-- 7: Insert sample data (for testing purposes)
--    Run order: 1 -> 2 -> 3.0..3.6 -> 4.0..4.6 -> 5.0..5.6 -> (6 to empty the database) -> 7 -> 8
--    Sections follow the six modules: 7.1 accounts -> 7.6 notifications & audit.
--
--    Story (Penang time). Tickets and closures are set around the week of 19 Oct 2026.
--      4 demo accounts, one per role (see ../../demo-accounts.md).
--      The full Mutiara Line network: 2 lines, 22 stations (A01 Silicon Island .. S31 Penang Sentral).
--      Demo records:
--        7 announcements (AN-201..AN-207), summarised from MRT Corp publications
--        9 road closures / access notices (RC-10xx, AN-10xx)
--        22 construction work packages from MRT Corp notices (CS-<notice number>), plus sample CS-302
--        15 tickets with their progress history (FB-2005..FB-2046)
--        10 business premises (1 owned by the business demo account, 9 directory shops)
--        27 notifications
--
--    This is the demo dataset used by the app.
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

-- Names, order and nearby places follow MRT Corp's station page: https://laluanmutiara.mymrt.com.my/lrt-mutiara-line/
-- Map positions are approximate. Latest works: MRT Corp updates of 16 November 2026 (island),
-- 5 November 2026 (Penang Sentral) and 21 February 2026 (Jalan Bagan Luar).
INSERT INTO LRT_STATIONS (STATION_ID, CODE, NAME, LINE_ID, ZONE, AREA, STRUCTURE_TYPE, STATUS, CURRENT_PHASE,
                          WORKS_UPDATED_ON, DESCRIPTION, LANDMARK, FACILITIES, LATITUDE, LONGITUDE, SVG_X, SVG_Y, LABEL_POSITION, WORKS_SOURCE_URL)
SELECT V.*, CASE V.STATION_ID
         WHEN 'st-penang-sentral' THEN 'https://www.mymrt.com.my/wp-content/uploads/2026/11/MRTC-FOR-IMMEDIATE-RELEASE-MRT-CORP-AWARDS-CIVIL-MAIN-CONTRACT-2-PACKAGE-FOR-LRT-MUTIARA-LINE-website.pdf'
         WHEN 'st-jalan-bagan-luar' THEN 'https://www.mymrt.com.my/wp-content/uploads/2026/02/PML-PI-Notice-BW-ENG.pdf'
         ELSE 'https://laluanmutiara.mymrt.com.my/segment-1-cmc1-package-aerial-photos-and-project-progress-update-as-of-16-november-2026' END
  FROM (VALUES
    ('st-silicon-island', 'A01', 'Silicon Island (PSR-A)', 'island_mainline', 'South Island & Reclamation', 'Silicon Island',
     'Elevated (provisional)', 'ongoing', 'Depot site: site setup and preliminary test piling', DATE '2026-11-16',
     'Provisional southern terminus on Island A of the Penang South Reclamation project, next to a planned depot.',
     'Penang South Reclamation, Island A',
     ARRAY['Barrier-Free'], 5.271, 100.258, 80, 440, 'bottom'),
    ('st-pdl', 'S02', 'Permatang Damar Laut', 'island_mainline', 'South Island & Reclamation', 'Permatang Damar Laut',
     'Elevated', 'ongoing', 'Site setup and site investigation for Entrances A and B', DATE '2026-11-16',
     'Serves Permatang Damar Laut, Kampung Binjai, Kampung Seronok and parts of Batu Maung.',
     'Sungai Bayan Lepas estuary',
     ARRAY['Barrier-Free'], 5.2805, 100.264, 140, 440, 'top'),
    ('st-pia', 'S03', 'Penang International Airport', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Site setup and preparing a temporary platform for crosshead works', DATE '2026-11-16',
     'Just outside the airport terminal, serving Bayan Lepas and Sungai Ara.',
     'Penang International Airport & Mitsui Outlet Park (upcoming)',
     ARRAY['Barrier-Free'], 5.2971, 100.2768, 205, 440, 'bottom'),
    ('st-sungai-tiram', 'S04', 'Sungai Tiram', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Station bored piling complete. Viaduct bored piling and pile cap works continue', DATE '2026-11-16',
     'Near the airport terminal, with easy access to parking.',
     'Penang International Airport',
     ARRAY['Barrier-Free'], 5.3045, 100.281, 265, 425, 'top'),
    ('st-fiz-south', 'S05', 'FIZ South', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Serves the Bayan Lepas Free Industrial Zone.',
     'Bayan Lepas Free Industrial Zone (FIZ)',
     ARRAY['Barrier-Free'], 5.3112, 100.2865, 320, 395, 'bottom'),
    ('st-fiz-north', 'S06', 'FIZ North', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Lepas',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Close to the Snake Temple and other places of worship in Bayan Lepas.',
     'Snake Temple & Than Hsiang Temple',
     ARRAY['Barrier-Free'], 5.3188, 100.2898, 370, 365, 'top'),
    ('st-jalan-tengah', 'S07', 'Jalan Tengah', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Baru',
     'Elevated', 'ongoing', 'Bored piling and road widening', DATE '2026-11-16',
     'Serves the shops, hospital and school along Jalan Tengah.',
     'Giant Hypermarket, Pantai Hospital & SK Seri Permai',
     ARRAY['Barrier-Free'], 5.3248, 100.2845, 420, 335, 'bottom'),
    ('st-spice', 'S08', 'SPICE', 'island_mainline', 'Bayan Lepas & Airport', 'Bayan Baru',
     'Elevated', 'ongoing', 'Bored piling and pile cap works', DATE '2026-11-16',
     'Serves the SPICE convention and sports venues.',
     'SPICE Arena & Setia SPICE Aquatic Centre',
     ARRAY['Barrier-Free'], 5.3292, 100.2798, 470, 305, 'top'),
    ('st-bukit-jambul', 'S09', 'Bukit Jambul', 'island_mainline', 'Bayan Lepas & Airport', 'Bukit Jambul',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Serves Bukit Jambul Complex and the nearby Rapid Penang bus hub.',
     'Bukit Jambul Complex & SK Bayan Baru',
     ARRAY['Barrier-Free'], 5.3352, 100.2912, 515, 275, 'bottom'),
    ('st-sungai-nibong', 'S10', 'Sungai Nibong', 'island_mainline', 'Bayan Lepas & Airport', 'Sungai Nibong',
     'Elevated', 'ongoing', 'Utilities relocation', DATE '2026-11-16',
     'Serves the schools and community centres around Sungai Nibong.',
     'SMK Sungai Nibong & Surau An-Nur',
     ARRAY['Barrier-Free'], 5.33438, 100.29499, 560, 245, 'top'),
    ('st-sungai-dua', 'S11', 'Sungai Dua', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Station bored piling complete. Viaduct bored piling and pile cap works continue', DATE '2026-11-16',
     'Serves the Sungai Nibong express bus terminal and the Pesta site.',
     'Sungai Nibong Bus Terminal & Tapak Pesta',
     ARRAY['Barrier-Free'], 5.34317, 100.30059, 605, 215, 'bottom'),
    ('st-batu-uban', 'S12', 'Batu Uban', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Road diversion', DATE '2026-11-16',
     'Serves the Road Transport Department (JPJ) office and nearby places of worship.',
     'JPJ Batu Uban',
     ARRAY['Barrier-Free'], 5.34949, 100.30392, 645, 190, 'top'),
    ('st-jalan-universiti', 'S13', 'Jalan Universiti', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Road diversion', DATE '2026-11-16',
     'Direct access to Universiti Sains Malaysia (USM) and nearby sports and youth facilities.',
     'Universiti Sains Malaysia (USM)',
     ARRAY['Barrier-Free'], 5.36084, 100.31079, 665, 178, 'top'),
    ('st-gelugor', 'S14', 'Gelugor', 'island_mainline', 'Gelugor & Jelutong', 'Gelugor',
     'Elevated', 'ongoing', 'Bored piling and site setup', DATE '2026-11-16',
     'Serves the Gelugor post office and the Penang Veterinary Centre.',
     'Gelugor Post Office & Penang Veterinary Centre',
     ARRAY['Barrier-Free'], 5.36683, 100.31059, 685, 165, 'bottom'),
    ('st-the-light', 'S15', 'Penang Waterfront', 'island_mainline', 'Gelugor & Jelutong', 'Jelutong',
     'Elevated', 'ongoing', 'Station bored piling complete. Viaduct bored piling and pile cap works continue', DATE '2026-11-16',
     'Serves The Light City development and its convention centre.',
     'The Light City, Penang Waterfront Convention Centre & Lotus''s',
     ARRAY['Barrier-Free'], 5.3792, 100.3185, 725, 145, 'top'),
    ('st-east-jelutong', 'S16', 'East Jelutong', 'island_mainline', 'Gelugor & Jelutong', 'Jelutong',
     'Elevated', 'ongoing', 'Traffic management and piloting works', DATE '2026-11-16',
     'Serves the residential areas around East Jelutong.',
     'East Jelutong residential area',
     ARRAY['Barrier-Free'], 5.3888, 100.316, 765, 125, 'bottom'),
    ('st-sungai-pinang', 'S17', 'Sungai Pinang', 'island_mainline', 'Gelugor & Jelutong', 'Jelutong',
     'Elevated', 'ongoing', 'Traffic management and piloting works', DATE '2026-11-16',
     'Serves the Fisherman''s Wharf area and Hean Chooi Temple.',
     'Fisherman''s Wharf & Hean Chooi Temple',
     ARRAY['Barrier-Free'], 5.3985, 100.3248, 805, 105, 'top'),
    ('st-bandar-sri-pinang', 'S18', 'Bandar Sri Pinang', 'island_mainline', 'George Town Core', 'Macallum',
     'Elevated', 'ongoing', 'Preparing for crosshead launching', DATE '2026-11-16',
     'Serves Masjid Al Bukhary and nearby parks.',
     'Masjid Al Bukhary',
     ARRAY['Barrier-Free'], 5.4042, 100.3292, 840, 175, 'left'),
    ('st-macallum', 'S19', 'Macallum', 'island_mainline', 'George Town Core', 'Macallum',
     'Elevated Interchange', 'ongoing', 'Bored piling', DATE '2026-11-16',
     'Interchange station, where passengers change trains between Komtar and Penang Sentral.',
     'Pasar Borong Pulau Mutiara & D''orient Mall',
     ARRAY['Interchange', 'Barrier-Free'], 5.4098, 100.3305, 840, 115, 'left'),
    ('st-komtar', 'S20', 'Komtar', 'island_mainline', 'George Town Core', 'Komtar',
     'Elevated Interchange', 'ongoing', 'Station bored piling complete. Viaduct bored piling and traffic management continue', DATE '2026-11-16',
     'Northern island terminus in George Town, planned as an interchange with future lines.',
     'KOMTAR Tower, 1st Avenue Mall & George Town World Heritage Site',
     ARRAY['Interchange', 'Barrier-Free'], 5.4145, 100.3308, 840, 55, 'top'),
    ('st-jalan-bagan-luar', 'S30', 'Jalan Bagan Luar', 'cross_channel', 'Seberang Perai Cross-Channel', 'Butterworth',
     'Elevated (provisional)', 'upcoming', 'Added to the plan as a provisional station. No construction works announced yet', DATE '2026-02-21',
     'Provisional mainland station between Macallum and Penang Sentral.',
     'Jalan Bagan Luar, Butterworth',
     ARRAY['Barrier-Free'], 5.4, 100.367, 930, 110, 'top'),
    ('st-penang-sentral', 'S31', 'Penang Sentral', 'cross_channel', 'Seberang Perai Cross-Channel', 'Penang Sentral',
     'Elevated Interchange', 'upcoming', 'Contract awarded in November 2026. Construction is due to start in 2027', DATE '2026-11-05',
     'Mainland terminus, linked to Macallum by a cross-sea route of about 6 km that includes a 3.05 km sea bridge. Connects to KTM Komuter and ETS trains.',
     'KTM Butterworth, Butterworth Ferry Terminal & Penang Sentral bus terminal',
     ARRAY['Interchange', 'Ferry / KTMB Link', 'Barrier-Free'], 5.3948, 100.3652, 945, 175, 'top'))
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
--    Closures come from data/closures.json; announcements and work packages from MRT Corp.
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

-- Real announcements and work packages: our own summaries of MRT Corp notices, progress updates
-- and media releases (each names its source). CS-<number> is the notice number, TA0<number>.
-- The station for each notice is our match from the road and landmarks it names.
INSERT INTO ANNOUNCEMENTS (ANNOUNCEMENT_ID, TITLE, BODY, TYPE, AREA, PINNED, PUBLISHED_AT, CREATED_BY, CREATED_BY_LABEL, SOURCE_URL) VALUES
    ('AN-201', 'Night lane closures on Jalan Sultan Azlan Shah, Bayan Lepas',
     $txt$Left lanes near B. Braun, Bosch and OSRAM close in stages from 28 December 2026 to 31 January 2027, 10 pm to 5 am, for utility relocation. Other lanes stay open.

Source: MRT Corp notice TA01847.$txt$,
     'closure', 'Bayan Lepas', TRUE, TIMESTAMPTZ '2026-12-26 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01847-FINAL.pdf'),
    ('AN-202', 'Night lane closure on Jalan Magazine, Komtar',
     $txt$The left lane towards Komtar closes at times from 21 December 2026 to 20 March 2027, 10 pm to 5 am, for utility relocation. Other lanes stay open.

Source: MRT Corp notice TA01833.$txt$,
     'closure', 'Komtar', TRUE, TIMESTAMPTZ '2026-12-18 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01833-FINAL.pdf'),
    ('AN-203', 'Lane diversion in front of the USM field',
     $txt$The three lanes towards Komtar are diverted day and night from 12 December 2026 to 30 July 2027 for bored piling and permanent structure works.

Source: MRT Corp notice TA01836.$txt$,
     'closure', 'Gelugor', FALSE, TIMESTAMPTZ '2026-12-10 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01836-LENCONGAN-LALUAN-JANGKA-PANJANG-DI-JALAN-SULTAN-AZLAN-SHAH.pdf'),
    ('AN-204', 'November progress update for the island stations',
     $txt$Station bored piling is complete at Sungai Tiram, Sungai Dua, Penang Waterfront and Komtar. Piling, road and utility works continue at other stations.

Source: MRT Corp progress update, 16 November 2026.$txt$,
     'construction', 'George Town', FALSE, TIMESTAMPTZ '2026-11-16 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://laluanmutiara.mymrt.com.my/segment-1-cmc1-package-aerial-photos-and-project-progress-update-as-of-16-november-2026'),
    ('AN-205', 'Contract awarded for the link to Penang Sentral',
     $txt$MRT Corp awarded the RM2.69 billion contract for the cross-sea link to the CCCC-TRC-UFUK joint venture. Komtar to Penang Sentral is expected to take about eight minutes.

Source: MRT Corp media release, 5 November 2026.$txt$,
     'general', 'Penang Sentral', FALSE, TIMESTAMPTZ '2026-11-05 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/MRTC-FOR-IMMEDIATE-RELEASE-MRT-CORP-AWARDS-CIVIL-MAIN-CONTRACT-2-PACKAGE-FOR-LRT-MUTIARA-LINE-website.pdf'),
    ('AN-206', 'Works active in 14 of 19 construction sections',
     $txt$MRT Corp reported 45 pile caps and 32 pier columns built between Silicon Island and Komtar.

Source: MRT Corp media release, 5 August 2026.$txt$,
     'construction', 'George Town', FALSE, TIMESTAMPTZ '2026-08-05 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://www.mymrt.com.my/wp-content/uploads/2026/08/MRTC-FOR-IMMEDIATE-RELEASE-PENANG-MUTIARA-LINE-MAKES-STEADY-PROGRESS-AS-PROJECT-ACHIEVES-KEY-DELIVERY-MILESTONES-Website.pdf'),
    ('AN-207', 'Public inspection of the extension to Penang Sentral',
     $txt$The public could view the revised plan and give feedback from 24 February to 24 May 2026. The plan added Penang Sentral and a provisional station at Bagan Luar.

Source: MRT Corp media release, 21 February 2026.$txt$,
     'general', 'Penang Sentral', FALSE, TIMESTAMPTZ '2026-02-21 09:00+08', pg_temp.UID(3), 'MutiaraConnect Admin',
     'https://www.mymrt.com.my/wp-content/uploads/2026/02/MRTC-FOR-IMMEDIATE-RELEASE-MRT-CORP-ANNOUNCES-PUBLIC-INSPECTION-FOR-LRT-MUTIARA-LINE-EXTENSION-LINKING-ISLAND-AND-SEBERANG-PERAI_1.pdf');

INSERT INTO CONSTRUCTION_SCHEDULES (SCHEDULE_ID, TITLE, DESCRIPTION, AREA, STARTS_AT, ENDS_AT, STATUS, UPDATED_BY, UPDATED_BY_LABEL, UPDATED_AT, SOURCE_URL) VALUES
    ('CS-1778', 'Utility works on Jalan Permatang Damar Laut',
     'Utility detection and relocation. The left lane closes in stages between Sendok Cafe and Masjid Jamek Kampung Binjai, and between Bayan Emas Apartment and M Summit Inovasi. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01778.',
     'Permatang Damar Laut', TIMESTAMPTZ '2026-10-08 22:00+08', TIMESTAMPTZ '2026-12-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-01 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01778-FINAL.pdf'),
    ('CS-1745', 'Pier construction near Penang International Airport',
     'Bored piling and pier construction in the road median. Lanes towards Teluk Kumbar are diverted on Jalan Sultan Azlan Shah, up to the airport taxi and limousine junction. Work runs 24 hours a day. Source: MRT Corp notice TA01745.',
     'Bayan Lepas', TIMESTAMPTZ '2026-09-12 00:00+08', TIMESTAMPTZ '2027-07-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-09-10 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/09/TA01745-FINAL.pdf'),
    ('CS-1777', 'Utility works on Jalan Sultan Azlan Shah, Sungai Tiram',
     'Utility detection and relocation. The left lane closes in stages near the Jalan Mayang Pasir junction, and between Bayan Indah Police Quarters and Sunway Prima. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01777.',
     'Bayan Lepas', TIMESTAMPTZ '2026-10-10 22:00+08', TIMESTAMPTZ '2026-12-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-08 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01777-FINAL-1.pdf'),
    ('CS-1847', 'Utility relocation in the Bayan Lepas industrial zone',
     'Utility relocation on Jalan Sultan Azlan Shah. The left lane closes in stages near B. Braun, Robert Bosch, OSRAM and Cortex Robotic. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01847.',
     'Bayan Lepas', TIMESTAMPTZ '2026-12-28 22:00+08', TIMESTAMPTZ '2027-01-31 23:59+08', 'upcoming',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-26 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01847-FINAL.pdf'),
    ('CS-1774', 'Utility detection near the Snake Temple',
     'Preliminary utility works on Jalan Sultan Azlan Shah between Jalan Tengah Apartment and the Snake Temple. Lanes close in stages in both directions. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01774.',
     'Bayan Lepas', TIMESTAMPTZ '2026-10-09 22:00+08', TIMESTAMPTZ '2026-12-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-07 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01774-FINAL.pdf'),
    ('CS-1792', 'Road widening on Jalan Tengah',
     'Tree cutting, drainage relocation and road widening. Lanes close at times in both directions near the Persiaran Mahsuri junction. Work hours: 9 am to 4 pm. Source: MRT Corp notice TA01792.',
     'Bayan Baru', TIMESTAMPTZ '2026-10-12 09:00+08', TIMESTAMPTZ '2026-12-31 16:00+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-10 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01792-FINAL.pdf'),
    ('CS-1818', 'Bored piling on Jalan Tun Dr Awang near SPICE',
     'Bored piling and permanent structure works. Lanes are diverted between Sri Relau Complex and Min Sin School, and between Amari SPICE Hotel and the SPICE Aquatic Centre. Work runs 24 hours a day. Source: MRT Corp notice TA01818.',
     'Bayan Baru', TIMESTAMPTZ '2026-11-21 00:00+08', TIMESTAMPTZ '2027-06-30 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-11-19 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01818-FINAL.pdf'),
    ('CS-1809', 'Road widening from Sunway Tunas to SPICE Aquatic Centre',
     'Road widening on Jalan Tun Dr Awang. Lanes close at times, including at the Jalan Mahsuri traffic lights. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01809.',
     'Bayan Baru', TIMESTAMPTZ '2026-11-05 22:00+08', TIMESTAMPTZ '2026-12-30 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-11-03 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01809-FINAL.pdf'),
    ('CS-1801', 'Drainage and road widening from PICC to SMK Sungai Nibong',
     'Drainage and road widening on Jalan Kampung Relau and Jalan Tun Dr Awang. The left lane closed at times near PICC, Petron Bukit Jambul and SMK Sungai Nibong. Work hours: 9 am to 4 pm. Source: MRT Corp notice TA01801.',
     'Bukit Jambul', TIMESTAMPTZ '2026-10-23 09:00+08', TIMESTAMPTZ '2026-12-24 16:00+08', 'completed',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-21 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01801-FINAL.pdf'),
    ('CS-1814', 'Drainage and road widening from Tapak Pesta to Batu Uban',
     'Drainage relocation and road widening on Jalan Sultan Azlan Shah. The left lane towards Komtar closes at times between Tapak Pesta and the JPJ Batu Uban office. Work hours: 9 am to 4 pm. Source: MRT Corp notice TA01814.',
     'Gelugor', TIMESTAMPTZ '2026-11-09 09:00+08', TIMESTAMPTZ '2027-01-15 16:00+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-11-07 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01814-FINAL.pdf'),
    ('CS-1798', 'Bored piling on Jalan Sultan Azlan Shah, Batu Uban',
     'Bored piling and permanent structure works. The three lanes towards Komtar are diverted at the Cemerlang Driving Training Centre. Work runs 24 hours a day. Source: MRT Corp notice TA01798.',
     'Gelugor', TIMESTAMPTZ '2026-10-17 00:00+08', TIMESTAMPTZ '2027-05-30 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-15 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01798-FINAL.pdf'),
    ('CS-1836', 'Bored piling in front of the USM field',
     'Bored piling and permanent structure works on Jalan Sultan Azlan Shah. The three lanes towards Komtar are diverted at the USM field. Work runs 24 hours a day. Source: MRT Corp notice TA01836.',
     'Gelugor', TIMESTAMPTZ '2026-12-12 00:00+08', TIMESTAMPTZ '2027-07-30 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-10 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01836-LENCONGAN-LALUAN-JANGKA-PANJANG-DI-JALAN-SULTAN-AZLAN-SHAH.pdf'),
    ('CS-1834', 'Drainage and road widening from Sunny Point to the USM field',
     'Drainage relocation and road widening on Jalan Sultan Azlan Shah. The left lane closes at times in both directions near the Sunny Point junction. Work hours: 9 am to 4 pm. Source: MRT Corp notice TA01834.',
     'Gelugor', TIMESTAMPTZ '2026-12-21 09:00+08', TIMESTAMPTZ '2027-03-27 16:00+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-18 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01834-FINAL.pdf'),
    ('CS-1817', 'Drainage works on Jalan Sultan Azlan Shah, Gelugor',
     'Drainage works. Lanes close at times near the post office at the Hilir Pemancar junction, and between the pedestrian bridge and Perodua. Work runs 24 hours a day. Source: MRT Corp notice TA01817.',
     'Gelugor', TIMESTAMPTZ '2026-12-10 00:00+08', TIMESTAMPTZ '2027-02-28 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-01 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01817-FINAL.pdf'),
    ('CS-1808', 'Utility relocation on the expressway to Jelutong Indah',
     'Utility relocation on Tun Dr Lim Chong Eu Expressway. The motorcycle lane and left lane towards Komtar close at times from the TNB power station to Pangsapuri Jelutong Indah. Work hours: 10 pm to 6 am. Source: MRT Corp notice TA01808.',
     'Jelutong', TIMESTAMPTZ '2026-11-05 22:00+08', TIMESTAMPTZ '2026-12-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-11-02 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01808-FINAL.pdf'),
    ('CS-1820', 'Piling and pier construction at East Jelutong',
     'Site preparation, bored piling and pier construction near the fishermen''s village. Two lanes of Tun Dr Lim Chong Eu Expressway towards Bayan Lepas are diverted. Work runs 24 hours a day. Source: MRT Corp notice TA01820.',
     'Jelutong', TIMESTAMPTZ '2026-11-26 00:00+08', TIMESTAMPTZ '2028-10-30 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-11-24 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01820-FINAL-1.pdf'),
    ('CS-1832', 'Utility relocation on the expressway, Sungai Pinang',
     'Utility relocation on Tun Dr Lim Chong Eu Expressway. The two left lanes towards Bayan Lepas close at times from the LHDN building to beyond Sungai Jelutong. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01832.',
     'Jelutong', TIMESTAMPTZ '2026-12-21 22:00+08', TIMESTAMPTZ '2027-03-20 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-18 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01832-FINAL.pdf'),
    ('CS-1835', 'Utility relocation at the Gat Lebuh Cecil slip road',
     'Utility relocation. The slip road from Gat Lebuh Cecil to Tun Dr Lim Chong Eu Expressway closed for one weekend. Source: MRT Corp notice TA01835.',
     'Macallum', TIMESTAMPTZ '2026-12-11 22:00+08', TIMESTAMPTZ '2026-12-13 23:59+08', 'completed',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-09 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01835-PENUTUPAN-JALAN-JANGKA-PENDEK-DI-GAT-LEBUH-CECIL-LEBUH-RAYA-TUN-DR.-LIM-CHONG-EU.pdf'),
    ('CS-1713', 'Bored piling from Gat Lebuh Cecil to Gat Lebuh Noordin',
     'Bored piling and related construction. The right lane of Tun Dr Lim Chong Eu Expressway is closed in both directions. Work runs 24 hours a day. Source: MRT Corp notice TA01713.',
     'Macallum', TIMESTAMPTZ '2026-10-01 00:00+08', TIMESTAMPTZ '2029-08-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-09-29 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/09/TA01713-FINAL.pdf'),
    ('CS-1782', 'Utility relocation at Gat Lebuh Macallum',
     'Utility relocation. Lanes closed at times on Gat Lebuh Macallum and on Tun Dr Lim Chong Eu Expressway up to the Gat Lebuh Presgrave junction. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01782.',
     'Macallum', TIMESTAMPTZ '2026-10-10 22:00+08', TIMESTAMPTZ '2026-12-14 23:59+08', 'completed',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-08 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/10/TA01782-FINAL.pdf'),
    ('CS-1805', 'Construction beside the Komtar station site',
     'Construction works. The right lane next to the Komtar station site is closed from Jalan Magazine towards Lebuh Carnarvon. Work runs 24 hours a day. Source: MRT Corp notice TA01805.',
     'Komtar', TIMESTAMPTZ '2026-10-28 00:00+08', TIMESTAMPTZ '2029-08-31 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-10-26 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/11/TA01805-FINAL.pdf'),
    ('CS-1833', 'Utility relocation on Jalan Magazine',
     'Utility relocation. The left lane towards Komtar closes at times between Capri by Fraser and Kassim Nasi Kandar. Work hours: 10 pm to 5 am. Source: MRT Corp notice TA01833.',
     'Komtar', TIMESTAMPTZ '2026-12-21 22:00+08', TIMESTAMPTZ '2027-03-20 23:59+08', 'ongoing',
     pg_temp.UID(3), 'MutiaraConnect Admin', TIMESTAMPTZ '2026-12-18 09:00+08',
     'https://www.mymrt.com.my/wp-content/uploads/2026/12/TA01833-FINAL.pdf'),
    -- Sample work package, kept because sample closure RC-1058 belongs to it.
    ('CS-302', 'Bayan Lepas FIZ viaduct segment erection',
     'Night-time precast segmental box girder launching along Jalan Sultan Azlan Shah serving FIZ North (S06) and FIZ South (S05).',
     'Bayan Lepas', TIMESTAMPTZ '2026-09-15 08:00+08', TIMESTAMPTZ '2026-11-30 18:00+08', 'completed',
     pg_temp.UID(3), 'SRS Consortium Engineering', TIMESTAMPTZ '2026-10-16 15:30+08', NULL);

INSERT INTO SCHEDULE_STATIONS (SCHEDULE_ID, STATION_ID) VALUES
    ('CS-1778', 'st-pdl'),
    ('CS-1745', 'st-pia'),
    ('CS-1777', 'st-sungai-tiram'),
    ('CS-1847', 'st-fiz-south'),
    ('CS-1847', 'st-fiz-north'),
    ('CS-1774', 'st-fiz-north'),
    ('CS-1792', 'st-jalan-tengah'),
    ('CS-1818', 'st-spice'),
    ('CS-1809', 'st-spice'),
    ('CS-1801', 'st-bukit-jambul'),
    ('CS-1801', 'st-sungai-nibong'),
    ('CS-1814', 'st-sungai-dua'),
    ('CS-1814', 'st-batu-uban'),
    ('CS-1798', 'st-batu-uban'),
    ('CS-1836', 'st-jalan-universiti'),
    ('CS-1834', 'st-jalan-universiti'),
    ('CS-1817', 'st-gelugor'),
    ('CS-1808', 'st-the-light'),
    ('CS-1820', 'st-east-jelutong'),
    ('CS-1832', 'st-sungai-pinang'),
    ('CS-1835', 'st-bandar-sri-pinang'),
    ('CS-1713', 'st-bandar-sri-pinang'),
    ('CS-1713', 'st-macallum'),
    ('CS-1782', 'st-macallum'),
    ('CS-1805', 'st-komtar'),
    ('CS-1833', 'st-komtar'),
    ('CS-302', 'st-fiz-south'),
    ('CS-302', 'st-fiz-north');

INSERT INTO SCHEDULE_CLOSURES (SCHEDULE_ID, CLOSURE_ID) VALUES ('CS-302', 'RC-1058');

INSERT INTO SCHEDULE_ANNOUNCEMENTS (SCHEDULE_ID, ANNOUNCEMENT_ID) VALUES
    ('CS-1847', 'AN-201'),
    ('CS-1833', 'AN-202'),
    ('CS-1836', 'AN-203');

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
