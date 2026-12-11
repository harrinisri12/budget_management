-- ==============================================================================
-- 02_security_and_storage.sql
-- College Budget Management System — RLS Policies, Privileges & Private Storage
-- ==============================================================================
-- RUN ORDER: #2 (After 01_schema_migration.sql)
-- WHAT THIS SCRIPT DOES:
--   1. Enables RLS and grants least-privilege access on public.settlements and
--      public.settlement_documents (blocks direct UPDATE/DELETE by faculty/admins
--      so financial acceptance must go through accept_settlement() RPC).
--   2. Adds a RESTRICTIVE RLS policy on public.proposals so existing faculty UPDATE
--      policies cannot touch Approved/Rejected/Under Review proposals (combined via AND).
--   3. Creates private Storage bucket 'settlement-evidence' (public = false, 10 MB limit)
--      and strict storage.objects RLS policies without touching unrelated buckets.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. TABLE PRIVILEGES & RLS FOR public.settlements
-- ------------------------------------------------------------------------------
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.settlements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.settlements TO authenticated;
GRANT ALL ON TABLE public.settlements TO service_role;

DROP POLICY IF EXISTS "Settlements select own or admin" ON public.settlements;
DROP POLICY IF EXISTS "Faculty can submit settlements for own eligible proposals" ON public.settlements;

-- Admin views all; Faculty views only settlements belonging to their proposals
CREATE POLICY "Settlements select own or admin"
ON public.settlements FOR SELECT
TO authenticated
USING (
    public.is_admin()
    OR faculty_id = auth.uid()
    OR EXISTS (
        SELECT 1
        FROM public.proposals AS p
        WHERE p.id = settlements.proposal_id
          AND p.faculty_id = auth.uid()
    )
);

-- Faculty can submit ONLY for their own Approved, unsettled proposal
CREATE POLICY "Faculty can submit settlements for own eligible proposals"
ON public.settlements FOR INSERT
TO authenticated
WITH CHECK (
    NOT public.is_admin()
    AND faculty_id = auth.uid()
    AND status = 'Pending Admin Review'
    AND is_active = true
    AND is_historical_backfill = false
    AND actual_amount > 0
    AND reviewed_by IS NULL
    AND accepted_at IS NULL
    AND admin_remarks IS NULL
    AND difference_amount IS NULL
    AND reservation_released IS NULL
    AND EXISTS (
        SELECT 1
        FROM public.proposals AS p
        WHERE p.id = settlements.proposal_id
          AND p.faculty_id = auth.uid()
          AND p.status = 'Approved'
          AND COALESCE(p.settlement_status, 'pending') <> 'settled'
          AND settlements.approved_amount = p.amount
    )
);

-- NOTE: No FOR UPDATE or FOR DELETE policy is granted on public.settlements to authenticated.
-- Acceptance happens exclusively through SECURITY DEFINER RPC accept_settlement().

-- ------------------------------------------------------------------------------
-- 2. TABLE PRIVILEGES & RLS FOR public.settlement_documents
--    No UPDATE or DELETE granted to authenticated: once submitted, faculty cannot
--    delete or replace evidence documents. Backend service_role handles cleanup only
--    if a multi-file upload fails mid-submission before completion.
-- ------------------------------------------------------------------------------
ALTER TABLE public.settlement_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.settlement_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.settlement_documents TO authenticated;
GRANT ALL ON TABLE public.settlement_documents TO service_role;

DROP POLICY IF EXISTS "Settlement documents select own or admin" ON public.settlement_documents;
DROP POLICY IF EXISTS "Faculty can insert documents for own pending settlements" ON public.settlement_documents;

CREATE POLICY "Settlement documents select own or admin"
ON public.settlement_documents FOR SELECT
TO authenticated
USING (
    public.is_admin()
    OR EXISTS (
        SELECT 1
        FROM public.settlements AS s
        WHERE s.id = settlement_documents.settlement_id
          AND s.faculty_id = auth.uid()
    )
);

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

-- ------------------------------------------------------------------------------
-- 3. RESTRICTIVE UPDATE SAFEGUARD ON public.proposals
--    Because permissive policies combine with OR, this AS RESTRICTIVE policy
--    combines with AND over any existing faculty UPDATE policy: faculty can only
--    update their own proposals while status = 'Pending' (never Approved/Rejected).
--    Field-level protection on Pending rows is enforced by trigger in 03_database_functions.sql.
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Restrict faculty proposal updates to pending own proposals" ON public.proposals;
CREATE POLICY "Restrict faculty proposal updates to pending own proposals"
ON public.proposals AS RESTRICTIVE FOR UPDATE
TO authenticated
USING (
    public.is_admin()
    OR (faculty_id = auth.uid() AND status = 'Pending')
)
WITH CHECK (
    public.is_admin()
    OR (faculty_id = auth.uid() AND status = 'Pending')
);

-- ------------------------------------------------------------------------------
-- 4. PRIVATE SUPABASE STORAGE BUCKET & STORAGE ACCESS POLICIES
--    Does NOT drop or modify policies belonging to unrelated buckets.
--    If 00_diagnostic_queries.sql Q5 reveals an unscoped storage.objects policy
--    (lacking bucket_id filter), manually scope that policy to its intended bucket.
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'settlement-evidence',
    'settlement-evidence',
    false,
    10485760, -- 10 MB per file
    ARRAY[
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'text/csv'
    ]
)
ON CONFLICT (id) DO UPDATE
SET
    public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
DECLARE
    v_pol RECORD;
BEGIN
    FOR v_pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'storage'
          AND tablename = 'objects'
          AND (
              policyname ILIKE '%settlement%'
              OR COALESCE(qual, '') ILIKE '%settlement-evidence%'
              OR COALESCE(with_check, '') ILIKE '%settlement-evidence%'
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', v_pol.policyname);
    END LOOP;
END $$;

-- SELECT: Admin can access/sign all settlement evidence; Faculty only their own evidence
--         (supports both {Category}/{Reference_ID} and legacy {faculty_uid}/{settlement_id}/{filename})
CREATE POLICY "Settlement evidence select own or admin"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'settlement-evidence'
    AND (
        public.is_admin()
        OR (storage.foldername(name))[1] = auth.uid()::text
        OR EXISTS (
            SELECT 1
            FROM public.settlement_documents AS sd
            JOIN public.settlements AS s ON s.id = sd.settlement_id
            WHERE sd.storage_bucket = 'settlement-evidence'
              AND sd.storage_path = name
              AND s.faculty_id = auth.uid()
        )
    )
);

-- INSERT: Faculty can upload ONLY to {Category}/{Reference_ID}[ (n)].{ext}
--         (or legacy {auth.uid()}/{settlement_id}/{filename}) for their own active Pending Admin Review settlement
CREATE POLICY "Settlement evidence upload own pending"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'settlement-evidence'
    AND name !~ '(^|/)\.\.(/|$)'
    AND (
        (
            COALESCE(array_length(storage.foldername(name), 1), 0) = 1
            AND EXISTS (
                SELECT 1
                FROM public.settlements AS s
                JOIN public.proposals AS p ON p.id = s.proposal_id
                WHERE s.faculty_id = auth.uid()
                  AND s.status = 'Pending Admin Review'
                  AND s.is_active = true
                  AND p.faculty_id = auth.uid()
                  AND p.status = 'Approved'
            )
        )
        OR (
            COALESCE(array_length(storage.foldername(name), 1), 0) >= 2
            AND (storage.foldername(name))[1] = auth.uid()::text
            AND EXISTS (
                SELECT 1
                FROM public.settlements AS s
                JOIN public.proposals AS p ON p.id = s.proposal_id
                WHERE s.id::text = (storage.foldername(name))[2]
                  AND s.faculty_id = auth.uid()
                  AND s.status = 'Pending Admin Review'
                  AND s.is_active = true
                  AND p.faculty_id = auth.uid()
                  AND p.status = 'Approved'
            )
        )
    )
);

-- NO FOR UPDATE or FOR DELETE policy for authenticated on storage.objects for
-- settlement-evidence: prevents replacing or deleting evidence after upload.

NOTIFY pgrst, 'reload schema';

COMMIT;
