-- ============================================================================
-- Batch Progress Summary RPC (SECURITY INVOKER — full RLS enforcement)
-- Powers fast per-batch completion progress bars in Batch Management UI
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_batches_with_progress()
RETURNS TABLE (
  id uuid,
  company_name text,
  company_email text,
  exam_period text,
  source_filename text,
  total_patients integer,
  is_active boolean,
  created_at timestamptz,
  actual_patients bigint,
  ape_uploaded bigint,
  ape_approved bigint,
  mer_uploaded bigint,
  mer_approved bigint,
  xray_uploaded bigint,
  xray_approved bigint,
  ready_for_release bigint,
  flagged_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    b.id,
    b.company_name,
    b.company_email,
    b.exam_period,
    b.source_filename,
    b.total_patients,
    b.is_active,
    b.created_at,
    COUNT(p.id) AS actual_patients,
    COUNT(a.id) AS ape_uploaded,
    COUNT(*) FILTER (WHERE a.qc_status = 'qc_approved') AS ape_approved,
    COUNT(m.id) AS mer_uploaded,
    COUNT(*) FILTER (WHERE m.qc_status = 'qc_approved') AS mer_approved,
    COUNT(x.id) AS xray_uploaded,
    COUNT(*) FILTER (WHERE x.qc_status = 'qc_approved') AS xray_approved,
    COUNT(*) FILTER (
      WHERE a.qc_status = 'qc_approved'
        AND m.qc_status = 'qc_approved'
        AND x.qc_status = 'qc_approved'
    ) AS ready_for_release,
    COUNT(*) FILTER (
      WHERE a.qc_status = 'flagged'
         OR m.qc_status = 'flagged'
         OR x.qc_status = 'flagged'
    ) AS flagged_count
  FROM public.compliance_batches b
  LEFT JOIN public.patients p ON p.batch_id = b.id
  LEFT JOIN public.ape_results a ON a.patient_id = p.id
  LEFT JOIN public.mer_results m ON m.patient_id = p.id
  LEFT JOIN public.xray_results x ON x.patient_id = p.id
  GROUP BY b.id
  ORDER BY b.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_batches_with_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_batches_with_progress() TO authenticated;
