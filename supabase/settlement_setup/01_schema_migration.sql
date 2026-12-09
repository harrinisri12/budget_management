-- ==============================================================================
-- 01_schema_migration.sql
-- College Budget Management System — Settlement Schema Migration
-- ==============================================================================
-- RUN ORDER: #1 (After running and reviewing 00_diagnostic_queries.sql)
-- WHAT THIS SCRIPT DOES:
--   1. Adds nullable historical reservation tracking columns to public.proposals
--      (without inventing values for existing approved proposals).
--   2. Creates public.settlements (one active settlement per proposal, positive amounts,
--      Pending Admin Review / Accepted workflow, full submission & acceptance audit).
--   3. Creates public.settlement_documents (multi-file evidence metadata).
--   4. Safely migrates transactions_status_check to permit 'Settled' alongside
--      'Pending', 'Approved', and 'Rejected', and adds nullable settlement_id FK on
--      public.transactions with a partial unique index to prevent duplicate settlement
--      transactions without breaking multi-transaction proposal history.
--   5. Creates indexes and updated_at trigger on public.settlements.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. ADD RESERVATION PROVENANCE COLUMNS TO public.proposals
--    Left NULL on historical records until verified via evidence-based reconciliation.
-- ------------------------------------------------------------------------------
ALTER TABLE public.proposals
    ADD COLUMN IF NOT EXISTS reservation_status VARCHAR(30),
    ADD COLUMN IF NOT EXISTS reservation_reconciled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reservation_reconciled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reservation_reconciliation_note TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.proposals'::regclass
          AND conname = 'chk_proposals_reservation_status'
    ) THEN
        ALTER TABLE public.proposals
            ADD CONSTRAINT chk_proposals_reservation_status
            CHECK (reservation_status IS NULL OR reservation_status IN ('reserved', 'not_reserved'));
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. CREATE public.settlements TABLE
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    proposal_id UUID NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
    academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
    category_id UUID REFERENCES public.budget_categories(id) ON DELETE SET NULL,
    faculty_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    approved_amount NUMERIC(15, 2) NOT NULL CHECK (approved_amount > 0),
    actual_amount NUMERIC(15, 2) NOT NULL CHECK (actual_amount > 0),
    difference_amount NUMERIC(15, 2),
    status VARCHAR(30) NOT NULL DEFAULT 'Pending Admin Review'
        CHECK (status IN ('Pending Admin Review', 'Accepted')),
    faculty_remarks TEXT,
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    accepted_at TIMESTAMPTZ,
    admin_remarks TEXT,
    reservation_released BOOLEAN,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_historical_backfill BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_settlements_submitted_at_required
        CHECK (is_historical_backfill = true OR submitted_at IS NOT NULL),
    CONSTRAINT chk_settlements_accepted_metadata
        CHECK (
            (status = 'Pending Admin Review' AND accepted_at IS NULL AND reviewed_by IS NULL)
            OR (status = 'Accepted')
        )
);

-- Enforce at most ONE active settlement (Pending Admin Review or Accepted) per proposal
CREATE UNIQUE INDEX IF NOT EXISTS uq_settlements_one_active_per_proposal
    ON public.settlements (proposal_id)
    WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_settlements_proposal_id
    ON public.settlements (proposal_id);

CREATE INDEX IF NOT EXISTS idx_settlements_faculty_id
    ON public.settlements (faculty_id);

CREATE INDEX IF NOT EXISTS idx_settlements_status_submitted_at
    ON public.settlements (status, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_settlements_academic_year_category
    ON public.settlements (academic_year_id, category_id);

-- ------------------------------------------------------------------------------
-- 3. CREATE public.settlement_documents TABLE
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settlement_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id UUID NOT NULL REFERENCES public.settlements(id) ON DELETE CASCADE,
    storage_bucket VARCHAR(100) NOT NULL DEFAULT 'settlement-evidence',
    storage_path TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    mime_type VARCHAR(255) NOT NULL,
    file_size BIGINT NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_settlement_documents_bucket_path UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_settlement_documents_settlement_id
    ON public.settlement_documents (settlement_id);

CREATE INDEX IF NOT EXISTS idx_settlement_documents_uploaded_by
    ON public.settlement_documents (uploaded_by);

-- ------------------------------------------------------------------------------
-- 4. SAFELY UPDATE public.transactions FOR SETTLEMENT LINKAGE & 'Settled' STATUS
--    * Does NOT put a blanket UNIQUE constraint on transactions.proposal_id.
--    * Uses nullable settlement_id + partial unique index uq_transactions_settlement_id
--      so each accepted settlement produces/links at most 1 transaction while
--      preserving all legitimate proposal transaction history.
--    * Explicitly validates existing transaction statuses before migrating
--      transactions_status_check to allow ('Pending', 'Approved', 'Rejected', 'Settled').
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_unexpected_txn_statuses TEXT;
    v_con RECORD;
BEGIN
    SELECT STRING_AGG(DISTINCT COALESCE(status, '<NULL>'), ', ')
    INTO v_unexpected_txn_statuses
    FROM public.transactions
    WHERE status IS NULL
       OR status NOT IN ('Pending', 'Approved', 'Rejected', 'Settled');

    IF v_unexpected_txn_statuses IS NOT NULL THEN
        RAISE EXCEPTION 'Migration halted: Unexpected public.transactions.status value(s) found: [%]. Update or verify before expanding transactions_status_check.', v_unexpected_txn_statuses;
    END IF;

    FOR v_con IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.transactions'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
        EXECUTE format('ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;
END $$;

ALTER TABLE public.transactions
    ADD CONSTRAINT transactions_status_check
    CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Settled'));

ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS settlement_id UUID REFERENCES public.settlements(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_settlement_id
    ON public.transactions (settlement_id)
    WHERE settlement_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 5. DEDICATED updated_at TRIGGER FOR public.settlements
--    Uses a dedicated function name so existing public.set_updated_at() is untouched.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_settlement_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_settlements_set_updated_at ON public.settlements;
CREATE TRIGGER trg_settlements_set_updated_at
    BEFORE UPDATE ON public.settlements
    FOR EACH ROW
    EXECUTE FUNCTION public.set_settlement_updated_at();

NOTIFY pgrst, 'reload schema';

COMMIT;
