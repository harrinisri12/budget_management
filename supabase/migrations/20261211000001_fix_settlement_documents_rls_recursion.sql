-- ==============================================================================
-- KEC CSE BUDGET MANAGEMENT SYSTEM
-- MIGRATION: Fix infinite RLS recursion on public.settlement_documents
-- ==============================================================================
-- File: supabase/migrations/20261211000001_fix_settlement_documents_rls_recursion.sql
--
-- ROOT CAUSE:
--   "Faculty can insert documents for own pending settlements" on
--   public.settlement_documents queried storage.objects directly, while
--   "Settlement evidence select own or admin" on storage.objects queried
--   public.settlement_documents, causing PostgreSQL 42P17:
--     "infinite recursion detected in policy for relation settlement_documents"
--
-- FIX:
--   Verify storage.objects existence via SECURITY DEFINER helper
--   public.settlement_storage_object_exists(TEXT, TEXT) so RLS evaluation
--   does not recurse across storage.objects <-> public.settlement_documents.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.settlement_storage_object_exists(p_bucket TEXT, p_path TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM storage.objects AS obj
        WHERE obj.bucket_id = p_bucket
          AND obj.name = p_path
    );
$$;

REVOKE ALL ON FUNCTION public.settlement_storage_object_exists(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settlement_storage_object_exists(TEXT, TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Faculty can insert documents for own pending settlements" ON public.settlement_documents;

CREATE POLICY "Faculty can insert documents for own pending settlements"
ON public.settlement_documents FOR INSERT
TO authenticated
WITH CHECK (
    uploaded_by = auth.uid()
    AND storage_bucket = 'settlement-evidence'
    AND COALESCE(array_length(storage.foldername(storage_path), 1), 0) >= 1
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND public.settlement_storage_object_exists('settlement-evidence', storage_path)
    AND EXISTS (
        SELECT 1
        FROM public.settlements AS s
        JOIN public.proposals AS p ON p.id = s.proposal_id
        WHERE s.id = settlement_id
          AND s.faculty_id = auth.uid()
          AND s.status = 'Pending Admin Review'
          AND s.is_active = true
          AND p.faculty_id = auth.uid()
          AND p.status = 'Approved'
    )
);

NOTIFY pgrst, 'reload schema';

COMMIT;
