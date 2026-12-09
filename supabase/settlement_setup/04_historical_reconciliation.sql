-- ==============================================================================
-- 04_historical_reconciliation.sql
-- College Budget Management System — Evidence-Based Historical Reconciliation
-- ==============================================================================
-- RUN ORDER: #4 (After 03_database_functions.sql)
-- STRICT FINANCIAL SAFETY RULES:
--   * NEVER guesses reservations without evidence.
--   * NEVER modifies budget_categories.spent_amount automatically (does NOT touch ₹5,001).
--   * NEVER alters existing proposals.amount or deletes historical records.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. SAFE, EVIDENCE-BACKED MARKING ONLY:
--    Mark proposals.reservation_status = 'reserved' ONLY when an actual linked
--    'Approved' transaction exists in public.transactions matching proposal_id & amount.
--    (Does NOT mark proposals that have 0 linked transactions, such as the two
--     ASSOCIATION proposals totaling ₹5,001.)
-- ------------------------------------------------------------------------------
SELECT set_config('app.settlement_rpc', 'true', true);

UPDATE public.proposals AS p
SET
    reservation_status = 'reserved',
    reservation_reconciled_at = NOW(),
    reservation_reconciliation_note = 'Auto-verified via linked Approved transaction record.'
WHERE p.status = 'Approved'
  AND p.reservation_status IS NULL
  AND EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.proposal_id = p.id
        AND t.status = 'Approved'
        AND t.amount = p.amount
  );

-- ------------------------------------------------------------------------------
-- 2. SAFE BACKFILL FOR ANY EXISTING ALREADY-SETTLED PROPOSALS
--    Inserts read-only historical record in public.settlements WITHOUT inventing
--    submitted_at, reviewed_by, reservation_released, or fake evidence documents.
-- ------------------------------------------------------------------------------
INSERT INTO public.settlements (
    proposal_id,
    academic_year_id,
    category_id,
    faculty_id,
    approved_amount,
    actual_amount,
    difference_amount,
    status,
    submitted_at,
    reviewed_by,
    accepted_at,
    reservation_released,
    is_active,
    is_historical_backfill
)
SELECT
    p.id,
    p.academic_year_id,
    p.category_id,
    p.faculty_id,
    p.amount,
    p.settlement_amount,
    p.settlement_amount - p.amount,
    'Accepted',
    NULL,
    NULL,
    p.settled_at,
    NULL,
    true,
    true
FROM public.proposals AS p
WHERE p.status = 'Approved'
  AND p.settlement_status = 'settled'
  AND p.faculty_id IS NOT NULL
  AND p.amount IS NOT NULL AND p.amount > 0
  AND p.settlement_amount IS NOT NULL AND p.settlement_amount > 0
  AND NOT EXISTS (
      SELECT 1
      FROM public.settlements AS s
      WHERE s.proposal_id = p.id AND s.is_active = true
  );

COMMIT;

-- ------------------------------------------------------------------------------
-- 3. READ-ONLY DIAGNOSTIC: LIST ALL APPROVED PROPOSALS STILL REQUIRING RECONCILIATION
--    (e.g., the two ASSOCIATION proposals totaling ₹5,001 with no linked transactions)
-- ------------------------------------------------------------------------------
SELECT
    p.id AS proposal_id,
    p.proposal_number,
    p.title,
    p.amount AS approved_amount,
    p.settlement_status,
    p.reservation_status,
    bc.name AS category_name,
    bc.allocated_amount,
    bc.spent_amount AS category_stored_spent,
    (
        SELECT COALESCE(SUM(p2.amount), 0)
        FROM public.proposals AS p2
        WHERE p2.category_id = bc.id
          AND p2.status = 'Approved'
          AND COALESCE(p2.settlement_status, 'pending') <> 'settled'
    ) AS sum_approved_unsettled_in_category,
    (
        SELECT COUNT(*)
        FROM public.transactions AS t
        WHERE t.proposal_id = p.id
    ) AS linked_txn_count
FROM public.proposals AS p
LEFT JOIN public.budget_categories AS bc ON bc.id = p.category_id
WHERE p.status = 'Approved'
  AND COALESCE(p.settlement_status, 'pending') <> 'settled'
  AND p.reservation_status IS NULL
ORDER BY bc.name, p.created_at;

-- ------------------------------------------------------------------------------
-- 4. MANUAL RECONCILIATION GUIDANCE (DO NOT RUN BLINDLY!)
--    Once an Admin verifies against category ledger/accounts whether an unlinked
--    historical proposal (such as the ₹5,001 ASSOCIATION proposals) actually reserved
--    its amount in budget_categories.spent_amount, reconcile it either:
--      (a) Through the Admin Settlement UI's "Verify Historical Reservation" panel
--          (which calls public.reconcile_proposal_reservation with a written audit note), OR
--      (b) Manually as an authenticated admin in SQL Editor, e.g.:
--          SELECT public.reconcile_proposal_reservation(
--              '<PROPOSAL_UUID>'::uuid,
--              'reserved', -- or 'not_reserved'
--              'Verified against ASSOCIATION spent_amount (₹5,001 matches 2 approved proposals).'
--          );
-- ==============================================================================
