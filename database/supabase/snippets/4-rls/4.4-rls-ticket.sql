-- =============================================================================
-- 4.4 TICKETS & FEEDBACK
--    TICKETS / TICKET_UPDATES / TICKET_PHOTOS
--      read  : the reporter sees their own, admins see all. Guests see nothing here:
--              they use FN_TRACK_TICKET (progress only) and V_PUBLIC_RESOLVED_TICKETS.
--      write : RPC only (FN_SUBMIT_TICKET, FN_ADD_TICKET_UPDATE, FN_ATTACH_TICKET_PHOTO).
--    FEEDBACK
--      read  : admins only. Write: RPC only (FN_SUBMIT_FEEDBACK).
-- =============================================================================

SELECT FN_SETUP_RLS('TICKETS', 'none');
CREATE POLICY tickets_read ON TICKETS
    FOR SELECT TO authenticated
    USING ((SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (SUBMITTED_BY = (SELECT auth.uid()) OR (SELECT FN_HAS_ROLE('{A,S}'))));

SELECT FN_SETUP_RLS('TICKET_UPDATES', 'none');
CREATE POLICY ticket_updates_read ON TICKET_UPDATES
    FOR SELECT TO authenticated
    USING ((SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (EXISTS (SELECT 1 FROM TICKETS T
                         WHERE T.TICKET_ID = TICKET_UPDATES.TICKET_ID
                           AND T.SUBMITTED_BY = (SELECT auth.uid()))
                OR (SELECT FN_HAS_ROLE('{A,S}'))));

SELECT FN_SETUP_RLS('TICKET_PHOTOS', 'none');
CREATE POLICY ticket_photos_read ON TICKET_PHOTOS
    FOR SELECT TO authenticated
    USING ((SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (EXISTS (SELECT 1 FROM TICKETS T
                         WHERE T.TICKET_ID = TICKET_PHOTOS.TICKET_ID
                           AND T.SUBMITTED_BY = (SELECT auth.uid()))
                OR (SELECT FN_HAS_ROLE('{A,S}'))));

SELECT FN_SETUP_RLS('FEEDBACK', 'staff');

-- -----------------------------------------------------------------------------
-- Hardening: guests get no access to tickets or feedback at all.
-- -----------------------------------------------------------------------------
REVOKE ALL ON TICKETS, TICKET_UPDATES, TICKET_PHOTOS, FEEDBACK FROM anon;

-- Signed-in users never write these tables directly (RPC / trigger only).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TICKETS, TICKET_UPDATES, TICKET_PHOTOS, FEEDBACK
    FROM authenticated;

-- Ticket / feedback counters are used only inside SECURITY DEFINER functions.
REVOKE ALL ON SEQUENCE SEQ_TICKET_REF, SEQ_FEEDBACK_REF FROM anon, authenticated;
