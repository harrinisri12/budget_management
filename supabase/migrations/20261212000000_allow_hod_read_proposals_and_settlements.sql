-- Ensure HOD users have strictly read-only (SELECT) access to department proposals,
-- settlements, and their supporting documents without granting any write permissions.

DROP POLICY IF EXISTS "HOD can view all proposals" ON public.proposals;
CREATE POLICY "HOD can view all proposals"
  ON public.proposals
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (
          LOWER(COALESCE(p.role, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) LIKE '%department head%'
        )
    )
  );

DROP POLICY IF EXISTS "HOD can view all proposal documents" ON public.proposal_documents;
CREATE POLICY "HOD can view all proposal documents"
  ON public.proposal_documents
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (
          LOWER(COALESCE(p.role, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) LIKE '%department head%'
        )
    )
  );

DROP POLICY IF EXISTS "HOD can view all settlements" ON public.settlements;
CREATE POLICY "HOD can view all settlements"
  ON public.settlements
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (
          LOWER(COALESCE(p.role, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) LIKE '%department head%'
        )
    )
  );

DROP POLICY IF EXISTS "HOD can view all settlement documents" ON public.settlement_documents;
CREATE POLICY "HOD can view all settlement documents"
  ON public.settlement_documents
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (
          LOWER(COALESCE(p.role, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) = 'hod'
          OR LOWER(COALESCE(p.designation, '')) LIKE '%department head%'
        )
    )
  );
