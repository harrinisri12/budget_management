-- ==============================================================================
-- 00_diagnostic_queries.sql
-- College Budget Management System — Pre-Migration Read-Only Diagnostics
-- ==============================================================================
-- PURPOSE:
--   Execute these queries ONE BY ONE in Supabase SQL Editor BEFORE running any
--   migration script. All queries are strictly READ-ONLY.
--   Share any unexpected outputs (especially Q1, Q2, Q5, Q7, Q9, Q10) before
--   running conditional parts of 01_schema_migration.sql or 04_historical_reconciliation.sql.
-- ==============================================================================

-- Q1. Inspect all existing tables, columns, data types, nullability, and defaults
--     (Pay special attention to public.transactions required/NOT NULL columns)
SELECT
    table_name,
    ordinal_position,
    column_name,
    data_type,
    udt_name,
    is_nullable,
    column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- Q2. Inspect ALL existing constraints (CHECK, UNIQUE, PK, FK + ON DELETE behavior)
--     Verify exact definitions of transactions_status_check, budget_categories checks,
--     proposals status/settlement_status checks, and profiles role checks.
SELECT
    conrelid::regclass AS table_name,
    conname AS constraint_name,
    contype AS constraint_type, -- p=PK, u=UNIQUE, c=CHECK, f=FK
    pg_get_constraintdef(oid) AS definition,
    NULLIF(confrelid, 0)::regclass AS referenced_table,
    confdeltype AS on_delete_action -- a=NO ACTION, r=RESTRICT, c=CASCADE, n=SET NULL
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY table_name, contype, conname;

-- Q3. Inspect all existing indexes in public schema
SELECT
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- Q4. Inspect RLS enablement and FORCE RLS on all public tables
SELECT
    n.nspname AS schema_name,
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    c.relforcerowsecurity AS force_rls_enabled
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY c.relname;

-- Q5. Inspect ALL existing RLS policies on public tables and storage.objects
--     Look closely at proposals policies (especially faculty UPDATE) and any broad
--     storage.objects policies lacking a bucket_id restriction.
SELECT
    schemaname,
    tablename,
    policyname,
    permissive,
    roles,
    cmd,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'public'
   OR (schemaname = 'storage' AND tablename = 'objects')
ORDER BY schemaname, tablename, policyname;

-- Q6. Inspect ALL existing triggers in public schema
SELECT
    event_object_table AS table_name,
    trigger_name,
    action_timing,
    event_manipulation,
    action_orientation,
    action_statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table, trigger_name;

-- Q7. Inspect ALL existing functions & execute permissions in public schema
--     (Includes is_admin, protect_proposal_admin_fields, calculate_category_budget,
--      sync_academic_year_budget_from_category, etc.)
SELECT
    p.proname AS function_name,
    p.oid::regprocedure AS signature,
    p.prosecdef AS is_security_definer,
    p.proconfig AS function_config,
    COALESCE(array_to_string(p.proacl, ', '), '<DEFAULT: PUBLIC EXECUTE>') AS execute_acl,
    pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname, p.oid::regprocedure::text;

-- Q8. Inspect existing Supabase Storage buckets
SELECT *
FROM storage.buckets
ORDER BY id;

-- Q9. Inspect existing proposals and linked transactions relationships
SELECT
    p.id AS proposal_id,
    p.proposal_number,
    p.title,
    p.status AS proposal_status,
    p.settlement_status,
    p.amount AS proposal_amount,
    p.settlement_amount,
    p.accepted_at,
    p.accepted_by,
    p.settled_at,
    bc.name AS category_name,
    COUNT(t.id) AS linked_transaction_count,
    ARRAY_AGG(t.id ORDER BY t.transaction_date, t.id) FILTER (WHERE t.id IS NOT NULL) AS linked_txn_ids,
    ARRAY_AGG(t.status ORDER BY t.transaction_date, t.id) FILTER (WHERE t.id IS NOT NULL) AS linked_txn_statuses,
    ARRAY_AGG(t.amount ORDER BY t.transaction_date, t.id) FILTER (WHERE t.id IS NOT NULL) AS linked_txn_amounts
FROM public.proposals AS p
LEFT JOIN public.budget_categories AS bc ON bc.id = p.category_id
LEFT JOIN public.transactions AS t ON t.proposal_id = p.id
GROUP BY p.id, p.proposal_number, p.title, p.status, p.settlement_status, p.amount,
         p.settlement_amount, p.accepted_at, p.accepted_by, p.settled_at, bc.name
ORDER BY p.created_at DESC;

-- Q10. Inspect existing transactions status distribution and any multi-transaction proposals
SELECT status, COUNT(*) AS row_count, COUNT(*) FILTER (WHERE proposal_id IS NULL) AS standalone_count
FROM public.transactions
GROUP BY status
ORDER BY row_count DESC;

SELECT proposal_id, COUNT(*) AS txn_count, ARRAY_AGG(status) AS statuses, ARRAY_AGG(amount) AS amounts
FROM public.transactions
WHERE proposal_id IS NOT NULL
GROUP BY proposal_id
HAVING COUNT(*) > 1;

-- Q11. Historical Category Reservation & Balance Audit (READ-ONLY)
--      Compares stored budget_categories.spent_amount against approved/settled proposals
--      and standalone transactions so unlinked reservations (such as ASSOCIATION ₹5,001)
--      can be verified before reconciliation.
WITH proposal_summary AS (
    SELECT
        category_id,
        COALESCE(SUM(amount) FILTER (WHERE status = 'Approved' AND COALESCE(settlement_status, 'pending') <> 'settled'), 0) AS approved_unsettled_total,
        COALESCE(SUM(COALESCE(settlement_amount, 0)) FILTER (WHERE status = 'Approved' AND settlement_status = 'settled'), 0) AS settled_total,
        COUNT(*) FILTER (WHERE status = 'Approved') AS approved_count
    FROM public.proposals
    GROUP BY category_id
),
txn_summary AS (
    SELECT
        category_id,
        COALESCE(SUM(amount) FILTER (WHERE proposal_id IS NOT NULL AND status = 'Approved'), 0) AS linked_approved_txns,
        COALESCE(SUM(amount) FILTER (WHERE proposal_id IS NULL AND status IN ('Approved', 'Settled')), 0) AS standalone_txns
    FROM public.transactions
    GROUP BY category_id
)
SELECT
    bc.id AS category_id,
    bc.academic_year_id,
    bc.name AS category_name,
    bc.allocated_amount,
    bc.spent_amount AS stored_spent_amount,
    COALESCE(ps.approved_count, 0) AS approved_proposal_count,
    COALESCE(ps.approved_unsettled_total, 0) AS approved_unsettled_proposals,
    COALESCE(ps.settled_total, 0) AS settled_proposals,
    COALESCE(ts.linked_approved_txns, 0) AS linked_approved_transactions,
    COALESCE(ts.standalone_txns, 0) AS standalone_transactions,
    bc.spent_amount - (
        COALESCE(ps.approved_unsettled_total, 0)
        + COALESCE(ps.settled_total, 0)
        + COALESCE(ts.standalone_txns, 0)
    ) AS delta_vs_proposals_plus_standalone
FROM public.budget_categories AS bc
LEFT JOIN proposal_summary AS ps ON ps.category_id = bc.id
LEFT JOIN txn_summary AS ts ON ts.category_id = bc.id
ORDER BY bc.academic_year_id, bc.name;
