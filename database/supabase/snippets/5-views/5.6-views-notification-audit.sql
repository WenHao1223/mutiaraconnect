-- =============================================================================
-- 5.6 NOTIFICATIONS, AUDIT & ADMIN DASHBOARD
--    V_ADMIN_SUMMARY   one row of counters across the modules. Non-admins get zeros
--                      (RLS hides the underlying rows).
-- =============================================================================

CREATE OR REPLACE VIEW V_ADMIN_SUMMARY WITH (security_invoker = true) AS
SELECT (SELECT COUNT(*) FROM TICKETS WHERE STATUS = 'received')     AS TICKETS_RECEIVED,
       (SELECT COUNT(*) FROM TICKETS WHERE STATUS = 'under_review') AS TICKETS_UNDER_REVIEW,
       (SELECT COUNT(*) FROM TICKETS WHERE STATUS = 'in_progress')  AS TICKETS_IN_PROGRESS,
       (SELECT COUNT(*) FROM TICKETS WHERE STATUS = 'resolved')     AS TICKETS_RESOLVED,
       (SELECT COUNT(*) FROM BUSINESS_APPLICATIONS WHERE STATUS = 'pending') AS APPLICATIONS_PENDING,
       (SELECT COUNT(*) FROM SUPPORT_REQUESTS WHERE STATUS = 'pending')      AS SUPPORT_PENDING,
       (SELECT COUNT(*) FROM V_ROAD_CLOSURES_STATE WHERE STATE IN ('now', 'later', 'upcoming')) AS CLOSURES_OPEN,
       (SELECT COUNT(*) FROM V_SCHEDULE_DETAIL WHERE STATUS IN ('ongoing', 'delayed')) AS WORK_ONGOING,
       (SELECT COUNT(*) FROM PROFILES WHERE IS_ACTIVE) AS ACTIVE_ACCOUNTS;

REVOKE ALL ON V_ADMIN_SUMMARY FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON V_ADMIN_SUMMARY FROM authenticated;
