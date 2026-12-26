-- =============================================================================
-- 8 STORAGE BUCKETS
--    Module order: 8.3 businesses -> 8.4 tickets & feedback -> 8.5 public content.
--    Modules 1 (accounts), 2 (LRT network) and 6 (notifications & audit) have no buckets.
--
--    ticket-photos         private  <ticket id>/<file>      reporter + admins
--    business-documents    private  <user id>/<file>        applicant + admins
--    announcement-letters  public   <announcement id>*.pdf  anyone reads, admins write
--
--    The app reads private files through short-lived signed URLs. Files are not database
--    rows: ticket / application rows hold the paths (TICKET_PHOTOS, APPLICATION_DOCUMENTS).
--    storage.objects is shared by every bucket, so each policy names its bucket explicitly.
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('business-documents', 'business-documents', FALSE, 10485760,
        ARRAY['application/pdf', 'image/jpeg', 'image/png']),
    ('ticket-photos', 'ticket-photos', FALSE, 5242880,
        ARRAY['image/jpeg', 'image/png', 'image/webp']),
    ('announcement-letters', 'announcement-letters', TRUE, 10485760,
        ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
DECLARE
    V_POLICY TEXT;
BEGIN
    FOR V_POLICY IN
        SELECT policyname FROM pg_policies
         WHERE schemaname = 'storage' AND tablename = 'objects'
           AND policyname IN ('ticket_photos_read', 'ticket_photos_insert', 'ticket_photos_delete',
                              'business_documents_read', 'business_documents_insert',
                              'business_documents_delete',
                              'announcement_letters_read',
                              'announcement_letters_insert', 'announcement_letters_update',
                              'announcement_letters_delete')
    LOOP
        EXECUTE format('DROP POLICY %I ON storage.objects', V_POLICY);
    END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 8.3 BUSINESSES: business-documents
--    The first folder is the uploader's own user id.
-- -----------------------------------------------------------------------------
CREATE POLICY business_documents_read ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'business-documents' AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND ((storage.foldername(name))[1] = (SELECT auth.uid())::TEXT OR (SELECT FN_HAS_ROLE('{A,S}'))));

CREATE POLICY business_documents_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'business-documents' AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL
                AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT);

CREATE POLICY business_documents_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'business-documents' AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
           AND NOT EXISTS (SELECT 1 FROM public.application_documents D
                            WHERE D.file_path = storage.objects.name));

-- -----------------------------------------------------------------------------
-- 8.4 TICKETS & FEEDBACK: ticket-photos
--    The first folder is the ticket id. Reporter uploads and reads their own tickets'
--    photos (a guest ticket has no owner, so guests cannot upload); admins read all.
-- -----------------------------------------------------------------------------
CREATE POLICY ticket_photos_read ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'ticket-photos' AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL
           AND (EXISTS (SELECT 1 FROM public.tickets T
                         WHERE T.ticket_id = (storage.foldername(name))[1]
                           AND T.submitted_by = (SELECT auth.uid()))
                OR (SELECT FN_HAS_ROLE('{A,S}'))));

CREATE POLICY ticket_photos_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'ticket-photos' AND (SELECT FN_CURRENT_ROLE()) IS NOT NULL
                AND EXISTS (SELECT 1 FROM public.tickets T
                             WHERE T.ticket_id = (storage.foldername(name))[1]
                               AND T.submitted_by = (SELECT auth.uid())));

CREATE POLICY ticket_photos_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'ticket-photos' AND (SELECT FN_HAS_ROLE('{A,S}')));

-- -----------------------------------------------------------------------------
-- 8.5 PUBLIC CONTENT: announcement-letters
--    Public bucket (files are reachable by URL), only admins write.
-- -----------------------------------------------------------------------------
-- Storage only deletes files the caller can also select, so admins need this to remove old letters.
CREATE POLICY announcement_letters_read ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'announcement-letters' AND (SELECT FN_HAS_ROLE('{A,S}')));

CREATE POLICY announcement_letters_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'announcement-letters' AND (SELECT FN_HAS_ROLE('{A,S}')));

CREATE POLICY announcement_letters_update ON storage.objects
    FOR UPDATE TO authenticated
    USING (bucket_id = 'announcement-letters' AND (SELECT FN_HAS_ROLE('{A,S}')))
    WITH CHECK (bucket_id = 'announcement-letters' AND (SELECT FN_HAS_ROLE('{A,S}')));

CREATE POLICY announcement_letters_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'announcement-letters' AND (SELECT FN_HAS_ROLE('{A,S}')));
