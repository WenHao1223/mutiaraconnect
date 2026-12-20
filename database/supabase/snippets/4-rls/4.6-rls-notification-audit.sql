-- =============================================================================
-- 4.6 NOTIFICATIONS & AUDIT
--    NOTIFICATIONS  the recipient reads, marks read (READ_AT only) and deletes their own.
--                   Created only by FN_NOTIFY (3.6).
--    AUDIT_LOGS     admins read. Nobody writes from the app: append-only by design.
-- =============================================================================

SELECT FN_SETUP_RLS('NOTIFICATIONS', 'none');
CREATE POLICY notifications_read ON NOTIFICATIONS
    FOR SELECT TO authenticated
    USING (RECIPIENT_ID = (SELECT auth.uid()) AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL);
CREATE POLICY notifications_update ON NOTIFICATIONS
    FOR UPDATE TO authenticated
    USING (RECIPIENT_ID = (SELECT auth.uid()) AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL)
    WITH CHECK (RECIPIENT_ID = (SELECT auth.uid()));
CREATE POLICY notifications_delete ON NOTIFICATIONS
    FOR DELETE TO authenticated
    USING (RECIPIENT_ID = (SELECT auth.uid()) AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL);

SELECT FN_SETUP_RLS('AUDIT_LOGS', 'staff');

-- -----------------------------------------------------------------------------
-- Hardening
-- -----------------------------------------------------------------------------
-- Guests get no access to notifications or audit logs at all.
REVOKE ALL ON NOTIFICATIONS, AUDIT_LOGS FROM anon;

-- Signed-in users never insert notifications or write audit logs directly.
REVOKE INSERT, TRUNCATE ON NOTIFICATIONS FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON AUDIT_LOGS FROM authenticated;

-- Notifications: the only editable column is the read mark.
REVOKE UPDATE ON NOTIFICATIONS FROM authenticated;
GRANT UPDATE (READ_AT) ON NOTIFICATIONS TO authenticated;

-- Notification counter is used only inside SECURITY DEFINER functions.
REVOKE ALL ON SEQUENCE SEQ_NOTIFICATION_REF FROM anon, authenticated;
