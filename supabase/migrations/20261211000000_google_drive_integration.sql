-- ==============================================================================
-- KONGU ENGINEERING COLLEGE BUDGET MANAGEMENT SYSTEM
-- MIGRATION: Google Drive Integration, OAuth Connection Management & Document Tracking
-- ==============================================================================
-- File: supabase/migrations/20261211000000_google_drive_integration.sql
--
-- IMPORTANT:
--   Review and execute this script manually in the Supabase SQL Editor.
--   This migration is idempotent and preserves all existing financial tables,
--   proposals, settlements, transactions, and Supabase Storage buckets/records.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. CENTRAL GOOGLE DRIVE CONNECTIONS (BACKEND / SERVICE_ROLE ONLY)
--    Stores the centrally connected Gmail account, AES-256-GCM encrypted OAuth
--    refresh token, root folder ID ("KEC CSE Budget Management"), and history.
--    Faculty and frontend clients have ZERO privileges on this table.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_drive_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gmail_address TEXT NOT NULL,
    encrypted_refresh_token TEXT NOT NULL,
    root_folder_id TEXT NOT NULL,
    root_folder_name TEXT NOT NULL DEFAULT 'KEC CSE Budget Management',
    root_folder_status VARCHAR(40) NOT NULL DEFAULT 'verified'
        CHECK (root_folder_status IN ('verified', 'missing', 'error')),
    storage_provider VARCHAR(40) NOT NULL DEFAULT 'google_drive',
    storage_quota_limit BIGINT,
    storage_quota_usage BIGINT,
    scopes TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'active'
        CHECK (status IN ('pending_confirmation', 'active', 'inactive', 'disconnected', 'revoked', 'error')),
    is_active BOOLEAN NOT NULL DEFAULT false,
    connected_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_verified_at TIMESTAMPTZ,
    disconnected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    disconnected_at TIMESTAMPTZ,
    switched_from_connection_id UUID REFERENCES public.google_drive_connections(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Guarantee at most ONE active central Google Drive connection at any time
CREATE UNIQUE INDEX IF NOT EXISTS uq_google_drive_one_active
    ON public.google_drive_connections (is_active)
    WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_google_drive_connections_status
    ON public.google_drive_connections (status, connected_at DESC);

CREATE INDEX IF NOT EXISTS idx_google_drive_connections_gmail
    ON public.google_drive_connections (LOWER(gmail_address));

ALTER TABLE public.google_drive_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.google_drive_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.google_drive_connections TO service_role;

DROP POLICY IF EXISTS "Deny authenticated access to google_drive_connections" ON public.google_drive_connections;
CREATE POLICY "Deny authenticated access to google_drive_connections"
    ON public.google_drive_connections
    AS RESTRICTIVE
    FOR ALL
    TO authenticated
    USING (false)
    WITH CHECK (false);


-- ------------------------------------------------------------------------------
-- 2. GOOGLE OAUTH STATE & PENDING SWITCH VERIFICATION (BACKEND ONLY)
--    Tracks OAuth state tokens (CSRF protection) and verified-but-unconfirmed
--    account switches so the old connection stays active until explicit confirm.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_drive_oauth_states (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    state_token TEXT NOT NULL UNIQUE,
    admin_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    mode VARCHAR(20) NOT NULL CHECK (mode IN ('connect', 'switch')),
    return_origin TEXT,
    previous_connection_id UUID REFERENCES public.google_drive_connections(id) ON DELETE SET NULL,
    previous_gmail_address TEXT,
    new_gmail_address TEXT,
    encrypted_refresh_token TEXT,
    verified_root_folder_id TEXT,
    storage_quota_limit BIGINT,
    storage_quota_usage BIGINT,
    scopes TEXT,
    status VARCHAR(35) NOT NULL DEFAULT 'initiated'
        CHECK (status IN ('initiated', 'verified_pending_confirm', 'confirmed', 'cancelled', 'expired', 'failed')),
    error_message TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    confirmed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_google_drive_oauth_states_token
    ON public.google_drive_oauth_states (state_token);

CREATE INDEX IF NOT EXISTS idx_google_drive_oauth_states_admin
    ON public.google_drive_oauth_states (admin_id, created_at DESC);

ALTER TABLE public.google_drive_oauth_states ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.google_drive_oauth_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.google_drive_oauth_states TO service_role;

DROP POLICY IF EXISTS "Deny authenticated access to google_drive_oauth_states" ON public.google_drive_oauth_states;
CREATE POLICY "Deny authenticated access to google_drive_oauth_states"
    ON public.google_drive_oauth_states
    AS RESTRICTIVE
    FOR ALL
    TO authenticated
    USING (false)
    WITH CHECK (false);


-- ------------------------------------------------------------------------------
-- 3. GOOGLE DRIVE FOLDER HIERARCHY CACHE (BACKEND ONLY)
--    Maps (connection_id, academic_year, category, reference_id) -> Drive IDs:
--      KEC CSE Budget Management / <Academic Year> / <Category> / <Reference ID>
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_drive_folders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id UUID NOT NULL REFERENCES public.google_drive_connections(id) ON DELETE CASCADE,
    academic_year_label TEXT NOT NULL,
    category_name TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    proposal_id UUID REFERENCES public.proposals(id) ON DELETE SET NULL,
    root_folder_id TEXT NOT NULL,
    year_folder_id TEXT NOT NULL,
    category_folder_id TEXT NOT NULL,
    reference_folder_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_google_drive_folders_key
        UNIQUE (connection_id, academic_year_label, category_name, reference_id)
);

CREATE INDEX IF NOT EXISTS idx_google_drive_folders_proposal
    ON public.google_drive_folders (proposal_id);

ALTER TABLE public.google_drive_folders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.google_drive_folders FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.google_drive_folders TO service_role;

DROP POLICY IF EXISTS "Deny authenticated access to google_drive_folders" ON public.google_drive_folders;
CREATE POLICY "Deny authenticated access to google_drive_folders"
    ON public.google_drive_folders
    AS RESTRICTIVE
    FOR ALL
    TO authenticated
    USING (false)
    WITH CHECK (false);


-- ------------------------------------------------------------------------------
-- 4. PROPOSAL DOCUMENTS TABLE & PRIVATE SUPABASE STORAGE BUCKET
--    Stores temporary Supabase Storage references while Pending, and Google Drive
--    file/folder metadata + reliable transfer status after Admin acceptance.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.proposal_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    proposal_id UUID NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
    document_type VARCHAR(40) NOT NULL DEFAULT 'approval_letter'
        CHECK (document_type IN ('approval_letter', 'proposal', 'supporting')),
    storage_bucket VARCHAR(100) NOT NULL DEFAULT 'proposal-documents',
    storage_path TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    mime_type VARCHAR(255) NOT NULL,
    file_size BIGINT NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
    letter_id TEXT,
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Google Drive transfer & verification metadata (updated strictly by backend service_role)
    drive_connection_id UUID REFERENCES public.google_drive_connections(id) ON DELETE SET NULL,
    drive_account_email TEXT,
    drive_root_folder_id TEXT,
    drive_year_folder_id TEXT,
    drive_category_folder_id TEXT,
    drive_reference_folder_id TEXT,
    drive_file_id TEXT,
    drive_filename TEXT,
    drive_mime_type TEXT,
    drive_file_size BIGINT,
    drive_md5_checksum TEXT,
    transfer_status VARCHAR(30) NOT NULL DEFAULT 'pending_approval'
        CHECK (transfer_status IN ('pending_approval', 'queued', 'uploading', 'verifying', 'completed', 'failed')),
    transfer_attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TIMESTAMPTZ,
    transferred_at TIMESTAMPTZ,
    verified_at TIMESTAMPTZ,
    supabase_deleted_at TIMESTAMPTZ,
    last_error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_proposal_documents_bucket_path UNIQUE (storage_bucket, storage_path)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_proposal_documents_drive_file
    ON public.proposal_documents (drive_connection_id, drive_file_id)
    WHERE drive_file_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_proposal_documents_proposal_id
    ON public.proposal_documents (proposal_id);

CREATE INDEX IF NOT EXISTS idx_proposal_documents_transfer_status
    ON public.proposal_documents (transfer_status)
    WHERE transfer_status IN ('queued', 'uploading', 'verifying', 'failed');

ALTER TABLE public.proposal_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.proposal_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.proposal_documents TO authenticated;
GRANT ALL ON TABLE public.proposal_documents TO service_role;

DROP POLICY IF EXISTS "Proposal documents select own or admin" ON public.proposal_documents;
CREATE POLICY "Proposal documents select own or admin"
    ON public.proposal_documents
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles AS pr
            WHERE pr.id = auth.uid()
              AND LOWER(pr.role) IN ('admin', 'hod')
        )
        OR uploaded_by = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.proposals AS p
            WHERE p.id = proposal_documents.proposal_id
              AND p.faculty_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Faculty can insert documents for own pending proposals" ON public.proposal_documents;
CREATE POLICY "Faculty can insert documents for own pending proposals"
    ON public.proposal_documents
    FOR INSERT
    TO authenticated
    WITH CHECK (
        uploaded_by = auth.uid()
        AND storage_bucket = 'proposal-documents'
        AND storage_path !~ '(^|/)\.\.(/|$)'
        AND transfer_status = 'pending_approval'
        AND drive_file_id IS NULL
        AND EXISTS (
            SELECT 1 FROM public.proposals AS p
            WHERE p.id = proposal_id
              AND p.faculty_id = auth.uid()
              AND LOWER(p.status) IN ('pending', 'under review')
        )
    );

-- Private Supabase Storage bucket for temporary proposal documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'proposal-documents',
    'proposal-documents',
    false,
    10485760,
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

DROP POLICY IF EXISTS "Proposal documents storage select own or admin" ON storage.objects;
CREATE POLICY "Proposal documents storage select own or admin"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'proposal-documents'
        AND (
            EXISTS (
                SELECT 1 FROM public.profiles AS pr
                WHERE pr.id = auth.uid()
                  AND LOWER(pr.role) IN ('admin', 'hod')
            )
            OR EXISTS (
                SELECT 1
                FROM public.proposal_documents AS pd
                JOIN public.proposals AS p ON p.id = pd.proposal_id
                WHERE pd.storage_bucket = 'proposal-documents'
                  AND pd.storage_path = name
                  AND p.faculty_id = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS "Proposal documents storage upload own pending" ON storage.objects;
CREATE POLICY "Proposal documents storage upload own pending"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'proposal-documents'
        AND name !~ '(^|/)\.\.(/|$)'
        AND EXISTS (
            SELECT 1 FROM public.proposals AS p
            WHERE p.id::text = (storage.foldername(name))[1]
              AND p.faculty_id = auth.uid()
              AND LOWER(p.status) IN ('pending', 'under review')
        )
    );


-- ------------------------------------------------------------------------------
-- 5. EXTEND public.settlement_documents FOR GOOGLE DRIVE METADATA & RELIABILITY
--    Preserves all existing rows, storage_path NOT NULL, and unique constraints.
--    Note: Authenticated users only have SELECT & INSERT on settlement_documents;
--    only backend service_role can update Drive transfer columns.
-- ------------------------------------------------------------------------------
ALTER TABLE public.settlement_documents
    ADD COLUMN IF NOT EXISTS drive_connection_id UUID REFERENCES public.google_drive_connections(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS drive_account_email TEXT,
    ADD COLUMN IF NOT EXISTS drive_root_folder_id TEXT,
    ADD COLUMN IF NOT EXISTS drive_year_folder_id TEXT,
    ADD COLUMN IF NOT EXISTS drive_category_folder_id TEXT,
    ADD COLUMN IF NOT EXISTS drive_reference_folder_id TEXT,
    ADD COLUMN IF NOT EXISTS drive_file_id TEXT,
    ADD COLUMN IF NOT EXISTS drive_filename TEXT,
    ADD COLUMN IF NOT EXISTS drive_mime_type TEXT,
    ADD COLUMN IF NOT EXISTS drive_file_size BIGINT,
    ADD COLUMN IF NOT EXISTS drive_md5_checksum TEXT,
    ADD COLUMN IF NOT EXISTS transfer_status VARCHAR(30) NOT NULL DEFAULT 'pending_approval',
    ADD COLUMN IF NOT EXISTS transfer_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS transferred_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS supabase_deleted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_error TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.settlement_documents'::regclass
          AND conname = 'chk_settlement_documents_transfer_status'
    ) THEN
        ALTER TABLE public.settlement_documents
            ADD CONSTRAINT chk_settlement_documents_transfer_status
            CHECK (transfer_status IN ('pending_approval', 'queued', 'uploading', 'verifying', 'completed', 'failed'));
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_settlement_documents_drive_file
    ON public.settlement_documents (drive_connection_id, drive_file_id)
    WHERE drive_file_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_settlement_documents_transfer_status
    ON public.settlement_documents (transfer_status)
    WHERE transfer_status IN ('queued', 'uploading', 'verifying', 'failed');


-- ------------------------------------------------------------------------------
-- 6. UPDATED_AT TRIGGERS FOR NEW TABLES
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_drive_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_google_drive_connections_updated_at ON public.google_drive_connections;
CREATE TRIGGER trg_google_drive_connections_updated_at
    BEFORE UPDATE ON public.google_drive_connections
    FOR EACH ROW
    EXECUTE FUNCTION public.set_drive_updated_at();

DROP TRIGGER IF EXISTS trg_google_drive_folders_updated_at ON public.google_drive_folders;
CREATE TRIGGER trg_google_drive_folders_updated_at
    BEFORE UPDATE ON public.google_drive_folders
    FOR EACH ROW
    EXECUTE FUNCTION public.set_drive_updated_at();

DROP TRIGGER IF EXISTS trg_proposal_documents_updated_at ON public.proposal_documents;
CREATE TRIGGER trg_proposal_documents_updated_at
    BEFORE UPDATE ON public.proposal_documents
    FOR EACH ROW
    EXECUTE FUNCTION public.set_drive_updated_at();

DROP TRIGGER IF EXISTS trg_settlement_documents_updated_at ON public.settlement_documents;
CREATE TRIGGER trg_settlement_documents_updated_at
    BEFORE UPDATE ON public.settlement_documents
    FOR EACH ROW
    EXECUTE FUNCTION public.set_drive_updated_at();

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ==============================================================================
-- ROLLBACK CONSIDERATIONS (Reference Only — Do NOT run blindly in production)
-- ==============================================================================
-- 1. If zero Google Drive transfers have completed, you may revert:
--      DROP TABLE IF EXISTS public.proposal_documents;
--      DROP TABLE IF EXISTS public.google_drive_folders;
--      DROP TABLE IF EXISTS public.google_drive_oauth_states;
--      DROP TABLE IF EXISTS public.google_drive_connections;
--      ALTER TABLE public.settlement_documents
--          DROP COLUMN IF EXISTS drive_connection_id,
--          DROP COLUMN IF EXISTS drive_account_email,
--          ... ;
-- 2. Once documents have been transferred to Google Drive and temporary Supabase
--    Storage files have been deleted (supabase_deleted_at IS NOT NULL), DO NOT
--    drop proposal_documents or the Drive columns on settlement_documents without
--    archiving the Drive file ID mappings first.
-- ==============================================================================
