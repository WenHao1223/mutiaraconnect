-- =============================================================================
-- 5.4 TICKET VIEWS
--    V_TICKET_DETAIL   one row per ticket with its photos and full history, plus the reporter
--                      for admins (the reporter sees their own tickets, admins see all).
-- =============================================================================

CREATE OR REPLACE VIEW V_TICKET_DETAIL WITH (security_invoker = true) AS
SELECT T.TICKET_ID,
       T.CATEGORY,
       T.LOCATION,
       T.LATITUDE,
       T.LONGITUDE,
       T.DESCRIPTION,
       T.STATUS,
       T.SUBMITTED_AT,
       T.UPDATED_AT,
       T.SUBMITTED_BY,
       P.EMAIL AS SUBMITTED_BY_EMAIL,
       T.PREMISE_ID,
       B.NAME AS PREMISE_NAME,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('status', U.STATUS, 'message', U.MESSAGE, 'by', U.BY_LABEL, 'at', U.AT)
                                  ORDER BY U.AT)
                   FROM TICKET_UPDATES U WHERE U.TICKET_ID = T.TICKET_ID), '[]'::JSONB) AS UPDATES,
       COALESCE((SELECT jsonb_agg(PH.FILE_PATH ORDER BY PH.FILE_PATH)
                   FROM TICKET_PHOTOS PH WHERE PH.TICKET_ID = T.TICKET_ID), '[]'::JSONB) AS PHOTO_PATHS
  FROM TICKETS T
  LEFT JOIN PROFILES P ON P.PROFILE_ID = T.SUBMITTED_BY
  LEFT JOIN BUSINESS_PREMISES B ON B.PREMISE_ID = T.PREMISE_ID;

REVOKE ALL ON V_TICKET_DETAIL FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON V_TICKET_DETAIL FROM authenticated;
