-- =============================================================================
-- 5.3 BUSINESS VIEWS
--    V_PREMISES_MAP          public shop list for the map (no owner id)
--    V_APPLICATION_QUEUE     applications with applicant and documents (applicant / admins)
--    V_SUPPORT_QUEUE         support requests with shop and owner names (owner / admins)
-- =============================================================================

CREATE OR REPLACE VIEW V_PREMISES_MAP WITH (security_invoker = true) AS
SELECT PREMISE_ID, NAME, REG_NO, BUSINESS_TYPE, ADDRESS, LATITUDE, LONGITUDE
  FROM BUSINESS_PREMISES
 WHERE IS_ACTIVE;

CREATE OR REPLACE VIEW V_APPLICATION_QUEUE WITH (security_invoker = true) AS
SELECT A.APPLICATION_ID,
       A.KIND,
       A.STATUS,
       A.APPLICANT_ID,
       P.DISP_NAME AS APPLICANT_NAME,
       P.EMAIL AS APPLICANT_EMAIL,
       A.BUSINESS_NAME,
       A.REG_NO,
       A.BUSINESS_TYPE,
       A.CONTACT_PHONE,
       A.PREMISE_ADDRESS,
       A.LATITUDE,
       A.LONGITUDE,
       A.SUBMITTED_AT,
       A.REJECTION_REASON,
       R.DISP_NAME AS REVIEWED_BY_NAME,
       A.REVIEWED_AT,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('name', D.FILE_NAME, 'path', D.FILE_PATH) ORDER BY D.FILE_NAME)
                   FROM APPLICATION_DOCUMENTS D WHERE D.APPLICATION_ID = A.APPLICATION_ID), '[]'::JSONB) AS DOCUMENTS
  FROM BUSINESS_APPLICATIONS A
  LEFT JOIN PROFILES P ON P.PROFILE_ID = A.APPLICANT_ID
  LEFT JOIN PROFILES R ON R.PROFILE_ID = A.REVIEWED_BY;

CREATE OR REPLACE VIEW V_SUPPORT_QUEUE WITH (security_invoker = true) AS
SELECT S.REQUEST_ID,
       S.STATUS,
       S.TYPE,
       S.NOTE,
       S.OWNER_ID,
       O.DISP_NAME AS OWNER_NAME,
       S.PREMISE_ID,
       B.NAME AS PREMISE_NAME,
       S.SUBMITTED_AT,
       S.REPLY,
       S.REPLIED_AT,
       R.DISP_NAME AS REPLIED_BY_NAME
  FROM SUPPORT_REQUESTS S
  LEFT JOIN PROFILES O ON O.PROFILE_ID = S.OWNER_ID
  LEFT JOIN BUSINESS_PREMISES B ON B.PREMISE_ID = S.PREMISE_ID
  LEFT JOIN PROFILES R ON R.PROFILE_ID = S.REPLIED_BY;

-- Queues are for signed-in users only (RLS narrows them to your own rows or the admin view).
REVOKE ALL ON V_APPLICATION_QUEUE, V_SUPPORT_QUEUE FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON V_PREMISES_MAP, V_APPLICATION_QUEUE, V_SUPPORT_QUEUE FROM anon, authenticated;
GRANT SELECT ON V_PREMISES_MAP TO anon, authenticated;
