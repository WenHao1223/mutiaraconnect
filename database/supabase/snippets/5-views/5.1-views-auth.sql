-- =============================================================================
-- 5.1 ACCOUNT VIEWS
--    V_USERS_ADMIN   account directory for the admin pages (admins only, through PROFILES' RLS)
-- =============================================================================

CREATE OR REPLACE VIEW V_USERS_ADMIN WITH (security_invoker = true) AS
SELECT P.PROFILE_ID,
       P.EMAIL,
       P.DISP_NAME,
       P.ROLE,
       CASE P.ROLE WHEN 'R' THEN 'Resident' WHEN 'B' THEN 'Business owner'
                   WHEN 'A' THEN 'Admin' WHEN 'S' THEN 'Super admin' END AS ROLE_NAME,
       P.IS_ACTIVE,
       P.IC,
       P.CREATED_AT,
       (SELECT COUNT(*) FROM BUSINESS_PREMISES B WHERE B.OWNER_ID = P.PROFILE_ID AND B.IS_ACTIVE) AS PREMISE_COUNT
  FROM PROFILES P;

REVOKE ALL ON V_USERS_ADMIN FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON V_USERS_ADMIN FROM authenticated;
