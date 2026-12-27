-- =============================================================================
-- 5.5 PUBLIC CONTENT VIEWS
--    V_ROAD_CLOSURES_STATE    each closure with its live state, worked out from the dates and
--                             the daily hours (same rules as src/lib/road/closureDisplay.ts)
--    V_ANNOUNCEMENT_FEED      announcements with the source closure's state and the caller's
--                             read mark
--    V_SCHEDULE_DETAIL        work packages with their live status and their station / closure /
--                             announcement ids
--    V_PREMISES_AFFECTED      shops within 250 m of a closure (worked out on read)
-- =============================================================================

-- STATE
--   ended     closure was ended by an admin, or END_AT has passed
--   upcoming  START_AT is still ahead
--   now       inside the dates and inside the daily hours (closed right now)
--   later     inside the dates but outside the daily hours (open now, closes again later)
CREATE OR REPLACE VIEW V_ROAD_CLOSURES_STATE WITH (security_invoker = true) AS
SELECT C.*,
       CASE
           WHEN C.STATUS = 'ended' OR NOW() > C.END_AT THEN 'ended'
           WHEN NOW() < C.START_AT THEN 'upcoming'
           WHEN FN_IN_DAILY_WINDOW(NOW(), C.HOURS_FROM, C.HOURS_TO) THEN 'now'
           ELSE 'later'
       END AS STATE
  FROM ROAD_CLOSURES C;

CREATE OR REPLACE VIEW V_ANNOUNCEMENT_FEED WITH (security_invoker = true) AS
SELECT A.ANNOUNCEMENT_ID,
       A.TITLE,
       A.BODY,
       A.TYPE,
       A.AREA,
       A.PINNED,
       A.PUBLISHED_AT,
       A.UPDATED_AT,
       A.CREATED_BY_LABEL,
       A.SOURCE_CLOSURE_ID,
       A.LETTER_PATH,
       C.STATE AS CLOSURE_STATE,
       R.READ_AT,
       (R.ANNOUNCEMENT_ID IS NOT NULL) AS IS_READ  -- always FALSE for guests
  FROM ANNOUNCEMENTS A
  LEFT JOIN V_ROAD_CLOSURES_STATE C ON C.CLOSURE_ID = A.SOURCE_CLOSURE_ID
  LEFT JOIN ANNOUNCEMENT_READS R ON R.ANNOUNCEMENT_ID = A.ANNOUNCEMENT_ID
                                AND R.PROFILE_ID = (SELECT auth.uid());

-- STATUS
--   completed  an admin marked the work completed (the only stored value used here)
--   upcoming   STARTS_AT is still ahead
--   ongoing    inside the dates
--   delayed    ENDS_AT has passed and nobody marked the work completed
CREATE OR REPLACE VIEW V_SCHEDULE_DETAIL WITH (security_invoker = true) AS
SELECT S.SCHEDULE_ID,
       S.TITLE,
       S.DESCRIPTION,
       S.AREA,
       S.STARTS_AT,
       S.ENDS_AT,
       CASE
           WHEN S.STATUS = 'completed' THEN 'completed'
           WHEN NOW() < S.STARTS_AT THEN 'upcoming'
           WHEN NOW() <= S.ENDS_AT THEN 'ongoing'
           ELSE 'delayed'
       END AS STATUS,
       S.LETTER_PATH,
       S.UPDATED_BY_LABEL,
       S.UPDATED_AT,
       COALESCE((SELECT array_agg(X.STATION_ID ORDER BY X.STATION_ID)
                   FROM SCHEDULE_STATIONS X WHERE X.SCHEDULE_ID = S.SCHEDULE_ID), '{}') AS STATION_IDS,
       COALESCE((SELECT array_agg(X.CLOSURE_ID ORDER BY X.CLOSURE_ID)
                   FROM SCHEDULE_CLOSURES X WHERE X.SCHEDULE_ID = S.SCHEDULE_ID), '{}') AS CLOSURE_IDS,
       COALESCE((SELECT array_agg(X.ANNOUNCEMENT_ID ORDER BY X.ANNOUNCEMENT_ID)
                   FROM SCHEDULE_ANNOUNCEMENTS X WHERE X.SCHEDULE_ID = S.SCHEDULE_ID), '{}') AS ANNOUNCEMENT_IDS
  FROM CONSTRUCTION_SCHEDULES S;

CREATE OR REPLACE VIEW V_PREMISES_AFFECTED WITH (security_invoker = true) AS
SELECT C.CLOSURE_ID,
       P.PREMISE_ID,
       ROUND(FN_DISTANCE_M(C.LATITUDE::DOUBLE PRECISION, C.LONGITUDE::DOUBLE PRECISION,
                           P.LATITUDE::DOUBLE PRECISION, P.LONGITUDE::DOUBLE PRECISION))::INT AS DISTANCE_M
  FROM ROAD_CLOSURES C
  JOIN BUSINESS_PREMISES P ON P.IS_ACTIVE
 WHERE C.STATUS = 'active'
   AND FN_DISTANCE_M(C.LATITUDE::DOUBLE PRECISION, C.LONGITUDE::DOUBLE PRECISION,
                     P.LATITUDE::DOUBLE PRECISION, P.LONGITUDE::DOUBLE PRECISION) <= 250;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON V_ROAD_CLOSURES_STATE, V_ANNOUNCEMENT_FEED,
    V_SCHEDULE_DETAIL, V_PREMISES_AFFECTED FROM anon, authenticated;
GRANT SELECT ON V_ROAD_CLOSURES_STATE, V_ANNOUNCEMENT_FEED, V_SCHEDULE_DETAIL, V_PREMISES_AFFECTED
    TO anon, authenticated;
