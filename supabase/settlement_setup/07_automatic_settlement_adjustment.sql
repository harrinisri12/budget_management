-- ==============================================================================
-- 07_automatic_settlement_adjustment.sql
-- College Budget Management System — Automatic Budget Adjustment & Security Fix
-- ==============================================================================
-- RUN ORDER: Execute manually in Supabase SQL Editor on top of 01–05 scripts.
-- WHAT THIS SCRIPT DOES:
--   1. Fixes public.guard_settlement_document_mutation() to run as
--      SECURITY DEFINER SET search_path = public, pg_temp so faculty settlement
--      uploads can acquire FOR SHARE on public.settlements without granting
--      direct UPDATE privilege on settlements to authenticated.
--   2. Refines public.accept_proposal(UUID, TEXT) to enforce atomic reservation
--      of approved proposal amounts, single 'Approved' transaction creation,
--      duplicate-approval prevention, and safe department fallback.
--   3. Updates public.accept_settlement(UUID, TEXT) to remove manual
--      RECONCILIATION_REQUIRED blocking and automatically handle:
--        - Verified reserved proposals (reservation_status = 'reserved' OR 1
--          linked Approved transaction): releases approved_amount reservation
--          and records actual_amount (old_spent - approved + actual).
--        - Verified unreserved proposals (reservation_status = 'not_reserved'):
--          adds actual_amount (old_spent + actual).
--        - Legacy unverified proposals (reservation_status IS NULL AND 0
--          linked Approved transactions, e.g. ₹5,001 ASSOCIATION history):
--          accepts settlement and records Settled transaction cleanly WITHOUT
--          guessing reservation provenance or silently altering spent_amount.
--   4. Does NOT alter historical financial balances, delete any rows, or modify
--      the ₹5,001 ASSOCIATION balance.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. FIX DOCUMENT TRIGGER SECURITY CONTEXT (Fixes "permission denied for table settlements")
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_settlement_document_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_target_settlement_id UUID;
    v_settlement RECORD;
BEGIN
    v_target_settlement_id := COALESCE(NEW.settlement_id, OLD.settlement_id);

    SELECT id, status, is_active INTO v_settlement
    FROM public.settlements
    WHERE id = v_target_settlement_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Referenced settlement % does not exist.', v_target_settlement_id;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF v_settlement.status = 'Accepted' THEN
            IF EXISTS (SELECT 1 FROM public.settlements WHERE id = v_target_settlement_id) THEN
                RAISE EXCEPTION 'Evidence documents cannot be deleted after settlement acceptance.';
            END IF;
        END IF;
        RETURN OLD;
    END IF;

    IF v_settlement.is_active IS NOT TRUE OR v_settlement.status <> 'Pending Admin Review' THEN
        RAISE EXCEPTION 'Evidence documents can only be added while settlement is in "Pending Admin Review".';
    END IF;

    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. ATOMIC PROPOSAL APPROVAL RPC: public.accept_proposal
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_proposal(
    p_proposal_id UUID,
    p_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_admin_id UUID := auth.uid();
    v_caller_role TEXT;
    v_proposal RECORD;
    v_category RECORD;
    v_available_budget NUMERIC(15, 2);
    v_dept_id UUID;
    v_txn_num TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF p_proposal_id IS NULL THEN
        RAISE EXCEPTION 'Proposal ID is required.';
    END IF;

    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authorization failure: Authenticated administrator session is required.';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.profiles
    WHERE id = v_admin_id;

    IF v_caller_role IS NULL OR LOWER(v_caller_role) <> 'admin' THEN
        RAISE EXCEPTION 'Authorization failure: Only administrators can approve proposals.';
    END IF;

    SELECT * INTO v_proposal
    FROM public.proposals
    WHERE id = p_proposal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Proposal not found with ID: %', p_proposal_id;
    END IF;

    IF LOWER(COALESCE(v_proposal.status, '')) IN ('approved', 'accepted') THEN
        RAISE EXCEPTION 'Invalid status: Proposal has already been approved.';
    END IF;

    IF LOWER(COALESCE(v_proposal.status, '')) = 'rejected' THEN
        RAISE EXCEPTION 'Invalid status: Cannot approve a rejected proposal.';
    END IF;

    IF v_proposal.category_id IS NULL THEN
        RAISE EXCEPTION 'Cannot approve proposal: Associated budget category is required.';
    END IF;

    SELECT * INTO v_category
    FROM public.budget_categories
    WHERE id = v_proposal.category_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Associated budget category % not found.', v_proposal.category_id;
    END IF;

    v_available_budget := COALESCE(v_category.allocated_amount, 0) - COALESCE(v_category.spent_amount, 0);
    IF COALESCE(v_proposal.amount, 0) > v_available_budget THEN
        RAISE EXCEPTION 'Insufficient category budget. Available: ₹%, Required: ₹%', v_available_budget, v_proposal.amount;
    END IF;

    -- Reserve proposal amount in category spent_amount
    UPDATE public.budget_categories
    SET spent_amount = COALESCE(spent_amount, 0) + v_proposal.amount
    WHERE id = v_category.id;

    PERFORM set_config('app.settlement_rpc', 'true', true);

    UPDATE public.proposals
    SET
        status = 'Approved',
        accepted_at = v_now,
        accepted_by = v_admin_id,
        settlement_status = COALESCE(settlement_status, 'pending'),
        reservation_status = 'reserved',
        admin_remarks = COALESCE(NULLIF(TRIM(p_remarks), ''), admin_remarks),
        updated_at = v_now
    WHERE id = p_proposal_id;

    -- Create linked 'Approved' reservation transaction if one does not already exist
    IF NOT EXISTS (
        SELECT 1 FROM public.transactions
        WHERE proposal_id = p_proposal_id AND status = 'Approved'
    ) THEN
        SELECT department_id INTO v_dept_id
        FROM public.profiles
        WHERE id = v_proposal.faculty_id;

        IF v_dept_id IS NULL THEN
            SELECT id INTO v_dept_id
            FROM public.departments
            WHERE code = 'CSE'
            LIMIT 1;
        END IF;

        IF v_dept_id IS NULL THEN
            SELECT id INTO v_dept_id
            FROM public.departments
            LIMIT 1;
        END IF;

        v_txn_num := 'TXN-' || TO_CHAR(v_now, 'YYYYMMDD') || '-' ||
                     UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

        INSERT INTO public.transactions (
            transaction_number,
            department_id,
            category_id,
            proposal_id,
            amount,
            transaction_date,
            status,
            description,
            requested_by,
            vendor
        ) VALUES (
            v_txn_num,
            v_dept_id,
            v_proposal.category_id,
            p_proposal_id,
            v_proposal.amount,
            CURRENT_DATE,
            'Approved',
            COALESCE(v_proposal.title, 'Proposal') || ' (Approved Budget Reservation)',
            v_proposal.faculty_id,
            COALESCE(NULLIF(TRIM(v_proposal.guest_details), ''), 'Kongu Procurement')
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'proposalId', p_proposal_id,
        'status', 'Approved',
        'approvedAmount', v_proposal.amount,
        'reservationStatus', 'reserved'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_proposal(UUID, TEXT) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.accept_proposal(UUID, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. AUTOMATIC BUDGET ADJUSTMENT SETTLEMENT ACCEPTANCE RPC: public.accept_settlement
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_settlement(
    p_settlement_id UUID,
    p_admin_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
    v_admin_id UUID := auth.uid();
    v_caller_role TEXT;
    v_settlement RECORD;
    v_proposal RECORD;
    v_category RECORD;
    v_doc_count INTEGER := 0;
    v_invalid_path_count INTEGER := 0;
    v_missing_storage_count INTEGER := 0;
    v_approved_amount NUMERIC(15, 2);
    v_actual_amount NUMERIC(15, 2);
    v_diff NUMERIC(15, 2);
    v_release_reservation BOOLEAN;
    v_budget_adjusted BOOLEAN := false;
    v_new_spent NUMERIC(15, 2);
    v_remaining_budget NUMERIC(15, 2);
    v_now TIMESTAMPTZ := NOW();
    v_approved_txn_ids UUID[];
    v_approved_txn_count INTEGER := 0;
    v_updated_txn_rows INTEGER := 0;
    v_txn_num TEXT;
    v_dept_id UUID;
BEGIN
    IF p_settlement_id IS NULL THEN
        RAISE EXCEPTION 'Settlement ID is required.';
    END IF;

    -- 1. Strict JWT Admin verification
    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authorization failure: Authenticated administrator session is required.';
    END IF;

    SELECT role INTO v_caller_role
    FROM public.profiles
    WHERE id = v_admin_id;

    IF v_caller_role IS NULL OR LOWER(v_caller_role) <> 'admin' THEN
        RAISE EXCEPTION 'Authorization failure: Only administrators can accept settlements.';
    END IF;

    -- 2. Lock settlement row and verify Pending Admin Review
    SELECT * INTO v_settlement
    FROM public.settlements
    WHERE id = p_settlement_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Settlement not found with ID: %', p_settlement_id;
    END IF;

    IF v_settlement.is_active IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid settlement state: Settlement % is inactive.', p_settlement_id;
    END IF;

    IF v_settlement.status = 'Accepted' THEN
        RAISE EXCEPTION 'Duplicate acceptance prevented: Settlement % has already been accepted.', p_settlement_id;
    END IF;

    IF v_settlement.status <> 'Pending Admin Review' THEN
        RAISE EXCEPTION 'Invalid settlement status "%": Only "Pending Admin Review" settlements can be accepted.', v_settlement.status;
    END IF;

    v_actual_amount := v_settlement.actual_amount;
    IF v_actual_amount IS NULL OR v_actual_amount <= 0 THEN
        RAISE EXCEPTION 'Invalid actual expenditure amount: must be greater than 0.';
    END IF;

    -- 3. Lock evidence metadata and verify Storage objects exist in settlement-evidence
    PERFORM 1
    FROM public.settlement_documents
    WHERE settlement_id = p_settlement_id
    ORDER BY id
    FOR UPDATE;

    SELECT COUNT(*) INTO v_doc_count
    FROM public.settlement_documents
    WHERE settlement_id = p_settlement_id;

    IF v_doc_count < 1 THEN
        RAISE EXCEPTION 'Cannot accept settlement: at least one mandatory evidence document is required.';
    END IF;

    SELECT COUNT(*) INTO v_invalid_path_count
    FROM public.settlement_documents AS sd
    WHERE sd.settlement_id = p_settlement_id
      AND (
          sd.storage_bucket <> 'settlement-evidence'
          OR COALESCE(array_length(storage.foldername(sd.storage_path), 1), 0) < 2
          OR (storage.foldername(sd.storage_path))[1] <> v_settlement.faculty_id::text
          OR (storage.foldername(sd.storage_path))[2] <> p_settlement_id::text
      );

    IF v_invalid_path_count > 0 THEN
        RAISE EXCEPTION 'Evidence integrity failure: % document(s) have invalid storage bucket or path ownership.', v_invalid_path_count;
    END IF;

    SELECT COUNT(*) INTO v_missing_storage_count
    FROM public.settlement_documents AS sd
    WHERE sd.settlement_id = p_settlement_id
      AND NOT EXISTS (
          SELECT 1
          FROM storage.objects AS obj
          WHERE obj.bucket_id = sd.storage_bucket
            AND obj.name = sd.storage_path
      );

    IF v_missing_storage_count > 0 THEN
        RAISE EXCEPTION 'Evidence verification failure: % document(s) missing from Storage bucket "settlement-evidence".', v_missing_storage_count;
    END IF;

    -- 4. Lock associated proposal and guard against duplicate acceptance
    SELECT * INTO v_proposal
    FROM public.proposals
    WHERE id = v_settlement.proposal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Associated proposal not found with ID: %', v_settlement.proposal_id;
    END IF;

    IF v_proposal.status <> 'Approved' THEN
        RAISE EXCEPTION 'Cannot accept settlement: proposal status is "%" (must be Approved).', v_proposal.status;
    END IF;

    IF COALESCE(v_proposal.settlement_status, 'pending') = 'settled' THEN
        RAISE EXCEPTION 'Duplicate settlement prevented: proposal % is already marked settled.', v_proposal.id;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.settlements
        WHERE proposal_id = v_proposal.id
          AND status = 'Accepted'
          AND is_active = true
          AND id <> p_settlement_id
    ) THEN
        RAISE EXCEPTION 'Duplicate acceptance prevented: proposal % already has an Accepted settlement.', v_proposal.id;
    END IF;

    -- 5. Validate category & approved amount
    IF v_proposal.category_id IS NULL THEN
        RAISE EXCEPTION 'Financial integrity error: Proposal % has no associated budget category.', v_proposal.id;
    END IF;

    SELECT * INTO v_category
    FROM public.budget_categories
    WHERE id = v_proposal.category_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Associated budget category % not found.', v_proposal.category_id;
    END IF;

    v_approved_amount := COALESCE(v_settlement.approved_amount, v_proposal.amount);
    IF v_approved_amount IS NULL OR v_approved_amount <= 0 THEN
        RAISE EXCEPTION 'Financial integrity error: Invalid approved proposal amount (%).', v_approved_amount;
    END IF;

    -- 6. Guard against duplicate settlement transactions & lock any unlinked Approved txns
    IF EXISTS (
        SELECT 1 FROM public.transactions
        WHERE settlement_id = p_settlement_id
    ) THEN
        RAISE EXCEPTION 'Duplicate settlement transaction prevented for settlement %.', p_settlement_id;
    END IF;

    SELECT ARRAY_AGG(id), COUNT(*)
    INTO v_approved_txn_ids, v_approved_txn_count
    FROM (
        SELECT id
        FROM public.transactions
        WHERE proposal_id = v_proposal.id
          AND settlement_id IS NULL
          AND status = 'Approved'
        FOR UPDATE
    ) AS locked_txns;

    IF v_approved_txn_count > 1 THEN
        RAISE EXCEPTION 'Financial integrity error: % unlinked Approved transaction records exist for proposal %. Resolve duplicate transactions before accepting settlement.', v_approved_txn_count, v_proposal.id;
    END IF;

    -- 7. Automatic reservation adjustment & safe legacy compatibility
    --    * Newly approved & verified reserved proposals (reservation_status = 'reserved' OR 1 linked Approved txn):
    --        new_spent = old_spent - approved_amount + actual_amount
    --    * Verified not_reserved proposals:
    --        new_spent = old_spent + actual_amount
    --    * Legacy proposals without verified reservation_status and 0 linked Approved transactions:
    --        Preserve stored budget_categories.spent_amount without guessing or blocking acceptance.
    IF v_proposal.reservation_status = 'reserved' OR v_approved_txn_count = 1 THEN
        v_release_reservation := true;
        v_new_spent := COALESCE(v_category.spent_amount, 0) - v_approved_amount + v_actual_amount;
        v_budget_adjusted := true;
    ELSIF v_proposal.reservation_status = 'not_reserved' THEN
        v_release_reservation := false;
        v_new_spent := COALESCE(v_category.spent_amount, 0) + v_actual_amount;
        v_budget_adjusted := true;
    ELSE
        v_release_reservation := NULL;
        v_new_spent := COALESCE(v_category.spent_amount, 0);
        v_budget_adjusted := false;
    END IF;

    v_diff := v_actual_amount - v_approved_amount;

    -- 8. Update category spent_amount when provenance is verified (negative remaining allowed; no clamping)
    IF v_budget_adjusted THEN
        UPDATE public.budget_categories
        SET spent_amount = v_new_spent
        WHERE id = v_category.id;
    END IF;

    v_remaining_budget := COALESCE(v_category.allocated_amount, 0) - v_new_spent;

    -- 9. Mark settlement Accepted
    UPDATE public.settlements
    SET
        academic_year_id = COALESCE(academic_year_id, v_proposal.academic_year_id),
        category_id = v_proposal.category_id,
        approved_amount = v_approved_amount,
        difference_amount = v_diff,
        status = 'Accepted',
        reviewed_by = v_admin_id,
        accepted_at = v_now,
        admin_remarks = COALESCE(NULLIF(TRIM(p_admin_remarks), ''), admin_remarks),
        reservation_released = v_release_reservation,
        updated_at = v_now
    WHERE id = p_settlement_id;

    -- 10. Sync proposal settlement columns inside trusted RPC context
    --     Leave reservation_status NULL on legacy proposals whose provenance was unverified.
    PERFORM set_config('app.settlement_rpc', 'true', true);

    UPDATE public.proposals
    SET
        settlement_amount = v_actual_amount,
        settlement_status = 'settled',
        settled_at = v_now,
        reservation_status = CASE
            WHEN reservation_status IS NOT NULL THEN reservation_status
            WHEN v_release_reservation IS TRUE THEN 'reserved'
            WHEN v_release_reservation IS FALSE THEN 'not_reserved'
            ELSE NULL
        END,
        updated_at = v_now
    WHERE id = v_proposal.id;

    -- 11. Update the single linked Approved transaction OR insert 1 new Settled transaction
    IF v_approved_txn_count = 1 THEN
        UPDATE public.transactions
        SET
            amount = v_actual_amount,
            status = 'Settled',
            settlement_id = p_settlement_id,
            description = COALESCE(v_proposal.title, 'Proposal') || ' (Accepted Settlement)'
        WHERE id = v_approved_txn_ids[1];

        GET DIAGNOSTICS v_updated_txn_rows = ROW_COUNT;
        IF v_updated_txn_rows <> 1 THEN
            RAISE EXCEPTION 'Financial integrity error: Expected 1 updated transaction row, updated %.', v_updated_txn_rows;
        END IF;
    ELSE
        SELECT department_id INTO v_dept_id
        FROM public.profiles
        WHERE id = v_proposal.faculty_id;

        IF v_dept_id IS NULL THEN
            SELECT id INTO v_dept_id
            FROM public.departments
            WHERE code = 'CSE'
            LIMIT 1;
        END IF;

        IF v_dept_id IS NULL THEN
            SELECT id INTO v_dept_id
            FROM public.departments
            LIMIT 1;
        END IF;

        v_txn_num := 'TXN-' || TO_CHAR(v_now, 'YYYYMMDD') || '-' ||
                     UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

        INSERT INTO public.transactions (
            transaction_number,
            department_id,
            category_id,
            proposal_id,
            settlement_id,
            amount,
            transaction_date,
            status,
            description,
            requested_by,
            vendor
        ) VALUES (
            v_txn_num,
            v_dept_id,
            v_proposal.category_id,
            v_proposal.id,
            p_settlement_id,
            v_actual_amount,
            CURRENT_DATE,
            'Settled',
            COALESCE(v_proposal.title, 'Proposal') || ' (Accepted Settlement)',
            v_proposal.faculty_id,
            COALESCE(NULLIF(TRIM(v_proposal.guest_details), ''), 'Kongu Procurement')
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'settlementId', p_settlement_id,
        'proposalId', v_proposal.id,
        'status', 'Accepted',
        'approvedAmount', v_approved_amount,
        'actualAmount', v_actual_amount,
        'differenceAmount', v_diff,
        'reservationReleased', v_release_reservation,
        'budgetAdjusted', v_budget_adjusted,
        'categorySpentAmount', v_new_spent,
        'categoryRemainingBudget', v_remaining_budget,
        'reviewedBy', v_admin_id,
        'acceptedAt', v_now,
        'documentCount', v_doc_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_settlement(UUID, TEXT) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.accept_settlement(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
