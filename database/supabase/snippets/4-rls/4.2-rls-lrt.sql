-- =============================================================================
-- 4.2 LRT NETWORK (PUBLIC REFERENCE DATA)
--    LRT_LINES, LRT_STATIONS: everyone (guests included) reads. Only admins (A, S) write.
-- =============================================================================

SELECT FN_SETUP_RLS('LRT_LINES',    'public', '{A,S}');
SELECT FN_SETUP_RLS('LRT_STATIONS', 'public', '{A,S}');

-- Guests read only.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON LRT_LINES, LRT_STATIONS FROM anon;
