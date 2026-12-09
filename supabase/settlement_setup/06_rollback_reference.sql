-- ==============================================================================
-- 06_rollback_reference.sql
-- College Budget Management System — Non-Destructive Rollback Reference
-- ==============================================================================
-- IMPORTANT SAFETY NOTICE:
--   * Do NOT run destructive DROP TABLE statements if real faculty settlements,
--     evidence documents, or accepted settlement transactions already exist!
--   * Once live financial acceptances have run through accept_settlement(),
--     rolling back database state safely requires restoring from a pre-migration
--     Supabase backup / Point-In-Time Recovery (PITR) snapshot.
--   * Never delete historical proposals, settlements, transactions, or evidence.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- A. SAFE PRE-USAGE ROLLBACK (ONLY if zero new settlements/files were created)
--    Inspect counts first before considering any rollback:
-- ------------------------------------------------------------------------------
SELECT
    (SELECT COUNT(*) FROM public.settlements WHERE is_historical_backfill = false) AS live_settlement_count,
    (SELECT COUNT(*) FROM public.settlement_documents) AS document_count,
    (SELECT COUNT(*) FROM public.transactions WHERE settlement_id IS NOT NULL) AS settled_txn_count,
    (SELECT COUNT(*) FROM storage.objects WHERE bucket_id = 'settlement-evidence') AS storage_file_count;

-- ------------------------------------------------------------------------------
-- B. REVERSIBLE CODE/POLICY/FUNCTION ROLLBACK (Preserves all tables and records)
--    If you only need to disable the new RPCs/triggers/policies while preserving
--    all settlement rows, transaction rows, and evidence records:
-- ------------------------------------------------------------------------------
/*
BEGIN;

DROP FUNCTION IF EXISTS public.accept_settlement(UUID, TEXT);
DROP FUNCTION IF EXISTS public.reconcile_proposal_reservation(UUID, VARCHAR, TEXT);
DROP FUNCTION IF EXISTS public.accept_proposal(UUID, TEXT);

DROP TRIGGER IF EXISTS trg_protect_proposal_settlement_fields ON public.proposals;
DROP FUNCTION IF EXISTS public.protect_proposal_settlement_fields();

DROP TRIGGER IF EXISTS trg_guard_settlement_document_mutation ON public.settlement_documents;
DROP FUNCTION IF EXISTS public.guard_settlement_document_mutation();

DROP POLICY IF EXISTS "Restrict faculty proposal updates to pending own proposals" ON public.proposals;

NOTIFY pgrst, 'reload schema';

COMMIT;
*/

-- ------------------------------------------------------------------------------
-- C. ITEMS THAT REQUIRE MANUAL REVIEW / BACKUP RESTORE
--    1. transactions_status_check: Do NOT revert to ('Pending','Approved','Rejected')
--       if any row in public.transactions currently has status = 'Settled'.
--    2. budget_categories.spent_amount: Any acceptance processed by accept_settlement()
--       already updated spent_amount atomically; reverting spent_amount requires
--       PITR restore or manual accounting reconciliation.
--    3. storage.buckets / storage.objects: Supabase Storage blocks dropping a non-empty
--       bucket; private files in 'settlement-evidence' must be preserved or archived.
-- ==============================================================================
