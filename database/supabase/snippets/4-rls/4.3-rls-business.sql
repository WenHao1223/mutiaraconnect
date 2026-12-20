-- =============================================================================
-- 4.3 BUSINESSES
--    BUSINESS_PREMISES        public read of active shops (map). Owner uuid is hidden from
--                             guests by a column grant below. Admins read and write all.
--                             Owners add shops only through an approved application.
--    BUSINESS_APPLICATIONS    applicant reads own, admins read all. Writes: RPC only.
--    APPLICATION_DOCUMENTS    same visibility as the application.
--    SUPPORT_REQUESTS         owner reads own, admins read all. Writes: RPC only.
-- =============================================================================

SELECT FN_SETUP_RLS('BUSINESS_PREMISES', 'public', '{A,S}', NULL,
    $$IS_ACTIVE OR (SELECT FN_HAS_ROLE('{A,S}')) OR OWNER_ID = (SELECT auth.uid())$$);

SELECT FN_SETUP_RLS('BUSINESS_APPLICATIONS', 'none');
CREATE POLICY business_applications_read ON BUSINESS_APPLICATIONS
    FOR SELECT TO authenticated
    USING ((SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (APPLICANT_ID = (SELECT auth.uid()) OR (SELECT FN_HAS_ROLE('{A,S}'))));

SELECT FN_SETUP_RLS('APPLICATION_DOCUMENTS', 'none');
CREATE POLICY application_documents_read ON APPLICATION_DOCUMENTS
    FOR SELECT TO authenticated
    USING ((SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (EXISTS (SELECT 1 FROM BUSINESS_APPLICATIONS A
                         WHERE A.APPLICATION_ID = APPLICATION_DOCUMENTS.APPLICATION_ID
                           AND A.APPLICANT_ID = (SELECT auth.uid()))
                OR (SELECT FN_HAS_ROLE('{A,S}'))));

SELECT FN_SETUP_RLS('SUPPORT_REQUESTS', 'none');
CREATE POLICY support_requests_read ON SUPPORT_REQUESTS
    FOR SELECT TO authenticated
    USING ((SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (OWNER_ID = (SELECT auth.uid()) OR (SELECT FN_HAS_ROLE('{A,S}'))));

-- -----------------------------------------------------------------------------
-- Hardening: guests get no access to private business tables at all.
-- -----------------------------------------------------------------------------
REVOKE ALL ON BUSINESS_APPLICATIONS, APPLICATION_DOCUMENTS, SUPPORT_REQUESTS FROM anon;

-- Guests read only public premises columns; the owner account id stays hidden.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON BUSINESS_PREMISES FROM anon;
REVOKE SELECT ON BUSINESS_PREMISES FROM anon;
GRANT SELECT (PREMISE_ID, NAME, REG_NO, BUSINESS_TYPE, ADDRESS, LATITUDE, LONGITUDE, IS_ACTIVE, CREATED_AT)
    ON BUSINESS_PREMISES TO anon;

-- Signed-in users never write private business tables directly (RPC / trigger only).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON BUSINESS_APPLICATIONS, APPLICATION_DOCUMENTS,
              SUPPORT_REQUESTS
    FROM authenticated;

-- Application / support counters are used only inside SECURITY DEFINER functions.
REVOKE ALL ON SEQUENCE SEQ_APPLICATION_REF, SEQ_SUPPORT_REF FROM anon, authenticated;
