-- ==============================================================================
-- 05_validation_queries.sql
-- College Budget Management System — Post-Migration Read-Only Verification
-- ==============================================================================
-- RUN ORDER: #5 (After executing 01, 02, 03, and 04)
-- Execute each query individually in Supabase SQL Editor to verify setup integrity.
-- ==============================================================================

-- V1. Verify new tables, columns, and updated transactions_status_check
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('settlements', 'settlement_documents', 'proposals', 'transactions')
ORDER BY table_name, ordinal_position;

SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN (
    'public.settlements'::regclass,
    'public.settlement_documents'::regclass,
    'public.proposals'::regclass,
    'public.transactions'::regclass
)
  AND contype IN ('c', 'u', 'f')
ORDER BY table_name, conname;

-- V2. Verify indexes (including uq_settlements_one_active_per_proposal & uq_transactions_settlement_id)
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('settlements', 'settlement_documents', 'transactions')
ORDER BY tablename, indexname;

-- V3. Verify RLS enablement, policies, and table privileges
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('settlements', 'settlement_documents', 'proposals');

SELECT schemaname, tablename, policyname, permissive, cmd, roles, qual, with_check
FROM pg_policies
WHERE (schemaname = 'public' AND tablename IN ('settlements', 'settlement_documents', 'proposals'))
   OR (schemaname = 'storage' AND tablename = 'objects' AND (policyname ILIKE '%settlement%' OR COALESCE(qual, '') ILIKE '%settlement-evidence%'))
ORDER BY schemaname, tablename, policyname;

SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('settlements', 'settlement_documents')
ORDER BY table_name, grantee, privilege_type;

-- V4. Verify private storage bucket 'settlement-evidence'
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'settlement-evidence';

-- V5. Verify RPC signatures, SECURITY DEFINER, search_path, and grants
SELECT
    p.proname,
    p.oid::regprocedure AS signature,
    p.prosecdef AS security_definer,
    p.proconfig AS function_config,
    COALESCE(array_to_string(p.proacl, ', '), '<DEFAULT>') AS execute_acl
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'accept_settlement',
      'accept_proposal',
      'reconcile_proposal_reservation',
      'protect_proposal_settlement_fields',
      'guard_settlement_document_mutation'
  )
ORDER BY p.proname;

-- V6. Verify zero duplicate active settlements and zero duplicate settlement transactions
SELECT proposal_id, COUNT(*)
FROM public.settlements
WHERE is_active = true
GROUP BY proposal_id
HAVING COUNT(*) > 1;

SELECT settlement_id, COUNT(*)
FROM public.transactions
WHERE settlement_id IS NOT NULL
GROUP BY settlement_id
HAVING COUNT(*) > 1;

-- V7. Verify consistency between Accepted settlements and proposals.settlement_status = 'settled'
SELECT
    s.id AS settlement_id,
    s.proposal_id,
    s.status AS settlement_status_row,
    s.actual_amount,
    p.settlement_status AS proposal_settlement_status,
    p.settlement_amount AS proposal_settlement_amount
FROM public.settlements AS s
JOIN public.proposals AS p ON p.id = s.proposal_id
WHERE s.is_active = true
  AND (
      (s.status = 'Accepted' AND (COALESCE(p.settlement_status, '') <> 'settled' OR COALESCE(p.settlement_amount, -1) <> s.actual_amount))
      OR (s.status = 'Pending Admin Review' AND p.settlement_status = 'settled')
  );

-- V8. Check for orphaned metadata or orphaned storage files in settlement-evidence
SELECT sd.id, sd.storage_path
FROM public.settlement_documents AS sd
LEFT JOIN storage.objects AS obj ON obj.bucket_id = sd.storage_bucket AND obj.name = sd.storage_path
WHERE obj.id IS NULL;

SELECT obj.name, obj.created_at
FROM storage.objects AS obj
LEFT JOIN public.settlement_documents AS sd ON sd.storage_bucket = obj.bucket_id AND sd.storage_path = obj.name
WHERE obj.bucket_id = 'settlement-evidence' AND sd.id IS NULL;
