-- ============================================================================
-- Performance Optimizations:
-- 1. Consolidated InitPlan-cached RLS policies (resolves auth_rls_initplan &
--    multiple_permissive_policies warnings)
-- 2. Composite pagination index on patients
-- 3. SECURITY INVOKER Postgres RPCs for instant batch KPIs & SQL pagination
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. COMPOSITE SORTING INDEX
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_patients_batch_sort
  ON public.patients (batch_id, row_no NULLS LAST, employee_name);

-- ----------------------------------------------------------------------------
-- 2. CONSOLIDATED INITPLAN-OPTIMIZED RLS POLICIES
-- ----------------------------------------------------------------------------

-- 2.1 profiles
DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
DROP POLICY IF EXISTS "profiles_delete" ON public.profiles;

CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT public.current_user_role()) = 'admin'
  );

CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "profiles_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "profiles_delete" ON public.profiles
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.2 doctors
DROP POLICY IF EXISTS "doctors_select_staff" ON public.doctors;
DROP POLICY IF EXISTS "doctors_admin_all" ON public.doctors;
DROP POLICY IF EXISTS "doctors_select" ON public.doctors;
DROP POLICY IF EXISTS "doctors_insert" ON public.doctors;
DROP POLICY IF EXISTS "doctors_update" ON public.doctors;
DROP POLICY IF EXISTS "doctors_delete" ON public.doctors;

CREATE POLICY "doctors_select" ON public.doctors
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) IS NOT NULL);

CREATE POLICY "doctors_insert" ON public.doctors
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "doctors_update" ON public.doctors
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "doctors_delete" ON public.doctors
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.3 compliance_batches
DROP POLICY IF EXISTS "batches_select_staff" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_encoder_insert" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_encoder_update" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_admin_delete" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_select" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_insert" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_update" ON public.compliance_batches;
DROP POLICY IF EXISTS "batches_delete" ON public.compliance_batches;

CREATE POLICY "batches_select" ON public.compliance_batches
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) IS NOT NULL);

CREATE POLICY "batches_insert" ON public.compliance_batches
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) IN ('admin', 'encoder'));

CREATE POLICY "batches_update" ON public.compliance_batches
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) IN ('admin', 'encoder'))
  WITH CHECK ((SELECT public.current_user_role()) IN ('admin', 'encoder'));

CREATE POLICY "batches_delete" ON public.compliance_batches
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.4 patients
DROP POLICY IF EXISTS "patients_select_staff" ON public.patients;
DROP POLICY IF EXISTS "patients_encoder_insert" ON public.patients;
DROP POLICY IF EXISTS "patients_encoder_update" ON public.patients;
DROP POLICY IF EXISTS "patients_admin_delete" ON public.patients;
DROP POLICY IF EXISTS "patients_select" ON public.patients;
DROP POLICY IF EXISTS "patients_insert" ON public.patients;
DROP POLICY IF EXISTS "patients_update" ON public.patients;
DROP POLICY IF EXISTS "patients_delete" ON public.patients;

CREATE POLICY "patients_select" ON public.patients
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) IS NOT NULL);

CREATE POLICY "patients_insert" ON public.patients
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) IN ('admin', 'encoder'));

CREATE POLICY "patients_update" ON public.patients
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) IN ('admin', 'encoder'))
  WITH CHECK ((SELECT public.current_user_role()) IN ('admin', 'encoder'));

CREATE POLICY "patients_delete" ON public.patients
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.5 ape_results
DROP POLICY IF EXISTS "ape_admin_all" ON public.ape_results;
DROP POLICY IF EXISTS "ape_encoder_select" ON public.ape_results;
DROP POLICY IF EXISTS "ape_encoder_insert" ON public.ape_results;
DROP POLICY IF EXISTS "ape_encoder_update" ON public.ape_results;
DROP POLICY IF EXISTS "ape_doctor_select" ON public.ape_results;
DROP POLICY IF EXISTS "ape_doctor_update" ON public.ape_results;
DROP POLICY IF EXISTS "ape_select" ON public.ape_results;
DROP POLICY IF EXISTS "ape_insert" ON public.ape_results;
DROP POLICY IF EXISTS "ape_update" ON public.ape_results;
DROP POLICY IF EXISTS "ape_delete" ON public.ape_results;

CREATE POLICY "ape_select" ON public.ape_results
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) IN ('admin', 'encoder')
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) IN ('pathologist', 'medtech')
    )
  );

CREATE POLICY "ape_insert" ON public.ape_results
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
      AND qc_approved_by IS NULL
      AND qc_approved_at IS NULL
    )
  );

CREATE POLICY "ape_update" ON public.ape_results
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
    )
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) IN ('pathologist', 'medtech')
    )
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
      AND qc_approved_by IS NULL
      AND qc_approved_at IS NULL
    )
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) IN ('pathologist', 'medtech')
    )
  );

CREATE POLICY "ape_delete" ON public.ape_results
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.6 xray_results
DROP POLICY IF EXISTS "xray_admin_all" ON public.xray_results;
DROP POLICY IF EXISTS "xray_encoder_select" ON public.xray_results;
DROP POLICY IF EXISTS "xray_encoder_insert" ON public.xray_results;
DROP POLICY IF EXISTS "xray_encoder_update" ON public.xray_results;
DROP POLICY IF EXISTS "xray_doctor_select" ON public.xray_results;
DROP POLICY IF EXISTS "xray_doctor_update" ON public.xray_results;
DROP POLICY IF EXISTS "xray_select" ON public.xray_results;
DROP POLICY IF EXISTS "xray_insert" ON public.xray_results;
DROP POLICY IF EXISTS "xray_update" ON public.xray_results;
DROP POLICY IF EXISTS "xray_delete" ON public.xray_results;

CREATE POLICY "xray_select" ON public.xray_results
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) IN ('admin', 'encoder')
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) = 'radiologist'
    )
  );

CREATE POLICY "xray_insert" ON public.xray_results
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
      AND qc_approved_by IS NULL
      AND qc_approved_at IS NULL
    )
  );

CREATE POLICY "xray_update" ON public.xray_results
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
    )
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) = 'radiologist'
    )
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
      AND qc_approved_by IS NULL
      AND qc_approved_at IS NULL
    )
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) = 'radiologist'
    )
  );

CREATE POLICY "xray_delete" ON public.xray_results
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.7 mer_results
DROP POLICY IF EXISTS "mer_admin_all" ON public.mer_results;
DROP POLICY IF EXISTS "mer_encoder_select" ON public.mer_results;
DROP POLICY IF EXISTS "mer_encoder_insert" ON public.mer_results;
DROP POLICY IF EXISTS "mer_encoder_update" ON public.mer_results;
DROP POLICY IF EXISTS "mer_doctor_select" ON public.mer_results;
DROP POLICY IF EXISTS "mer_doctor_update" ON public.mer_results;
DROP POLICY IF EXISTS "mer_select" ON public.mer_results;
DROP POLICY IF EXISTS "mer_insert" ON public.mer_results;
DROP POLICY IF EXISTS "mer_update" ON public.mer_results;
DROP POLICY IF EXISTS "mer_delete" ON public.mer_results;

CREATE POLICY "mer_select" ON public.mer_results
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) IN ('admin', 'encoder')
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) = 'medical_examiner'
    )
  );

CREATE POLICY "mer_insert" ON public.mer_results
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
      AND qc_approved_by IS NULL
      AND qc_approved_at IS NULL
    )
  );

CREATE POLICY "mer_update" ON public.mer_results
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
    )
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) = 'medical_examiner'
    )
  )
  WITH CHECK (
    (SELECT public.current_user_role()) = 'admin'
    OR (
      (SELECT public.current_user_role()) = 'encoder'
      AND qc_status IN ('pending_qc', 'flagged')
      AND qc_approved_by IS NULL
      AND qc_approved_at IS NULL
    )
    OR (
      (SELECT public.current_user_role()) = 'doctor'
      AND (SELECT public.current_doctor_specialty()) = 'medical_examiner'
    )
  );

CREATE POLICY "mer_delete" ON public.mer_results
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.8 reference_lookups
DROP POLICY IF EXISTS "lookups_select_staff" ON public.reference_lookups;
DROP POLICY IF EXISTS "lookups_admin_all" ON public.reference_lookups;
DROP POLICY IF EXISTS "lookups_select" ON public.reference_lookups;
DROP POLICY IF EXISTS "lookups_insert" ON public.reference_lookups;
DROP POLICY IF EXISTS "lookups_update" ON public.reference_lookups;
DROP POLICY IF EXISTS "lookups_delete" ON public.reference_lookups;

CREATE POLICY "lookups_select" ON public.reference_lookups
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) IS NOT NULL);

CREATE POLICY "lookups_insert" ON public.reference_lookups
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "lookups_update" ON public.reference_lookups
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "lookups_delete" ON public.reference_lookups
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.9 clinic_settings
DROP POLICY IF EXISTS "clinic_settings_select_staff" ON public.clinic_settings;
DROP POLICY IF EXISTS "clinic_settings_admin_all" ON public.clinic_settings;
DROP POLICY IF EXISTS "clinic_settings_select" ON public.clinic_settings;
DROP POLICY IF EXISTS "clinic_settings_insert" ON public.clinic_settings;
DROP POLICY IF EXISTS "clinic_settings_update" ON public.clinic_settings;
DROP POLICY IF EXISTS "clinic_settings_delete" ON public.clinic_settings;

CREATE POLICY "clinic_settings_select" ON public.clinic_settings
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) IS NOT NULL);

CREATE POLICY "clinic_settings_insert" ON public.clinic_settings
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "clinic_settings_update" ON public.clinic_settings
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin')
  WITH CHECK ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "clinic_settings_delete" ON public.clinic_settings
  FOR DELETE TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

-- 2.10 audit_logs
DROP POLICY IF EXISTS "audit_logs_admin_select" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_insert_self" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;

CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_role()) = 'admin');

CREATE POLICY "audit_logs_insert" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) IS NOT NULL
    AND (
      actor_id = (SELECT auth.uid())
      OR (SELECT public.current_user_role()) = 'admin'
    )
  );

-- ----------------------------------------------------------------------------
-- 3. FAST SQL RPCs (SECURITY INVOKER — full RLS enforcement, zero over-fetch)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_batch_kpis(p_batch_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'totalPatients', COUNT(p.id),
    'apeUploaded', COUNT(a.id),
    'apeApproved', COUNT(*) FILTER (WHERE a.qc_status = 'qc_approved'),
    'merUploaded', COUNT(m.id),
    'merApproved', COUNT(*) FILTER (WHERE m.qc_status = 'qc_approved'),
    'xrayUploaded', COUNT(x.id),
    'xrayApproved', COUNT(*) FILTER (WHERE x.qc_status = 'qc_approved'),
    'flaggedCount', COUNT(*) FILTER (
      WHERE a.qc_status = 'flagged'
         OR m.qc_status = 'flagged'
         OR x.qc_status = 'flagged'
    ),
    'readyForRelease', COUNT(*) FILTER (
      WHERE a.qc_status = 'qc_approved'
        AND m.qc_status = 'qc_approved'
        AND x.qc_status = 'qc_approved'
    ),
    'companies', COALESCE(
      (
        SELECT jsonb_agg(DISTINCT p2.company ORDER BY p2.company)
        FROM public.patients p2
        WHERE p2.batch_id = p_batch_id
          AND p2.company IS NOT NULL
          AND btrim(p2.company) <> ''
      ),
      '[]'::jsonb
    )
  )
  FROM public.patients p
  LEFT JOIN public.ape_results a ON a.patient_id = p.id
  LEFT JOIN public.mer_results m ON m.patient_id = p.id
  LEFT JOIN public.xray_results x ON x.patient_id = p.id
  WHERE p.batch_id = p_batch_id;
$$;

REVOKE ALL ON FUNCTION public.get_batch_kpis(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_batch_kpis(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.query_batch_patients(
  p_batch_id uuid,
  p_search text DEFAULT '',
  p_company text DEFAULT '',
  p_filter text DEFAULT 'all',
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  batch_id uuid,
  row_no integer,
  employee_name text,
  normalized_name text,
  company text,
  employee_no text,
  age integer,
  gender text,
  hmo_no text,
  exam_date text,
  package_tests text,
  additional_tests text,
  compliance_status text,
  remarks text,
  ape_id uuid,
  ape_qc_status public.qc_status,
  ape_qc_notes text,
  mer_id uuid,
  mer_type public.mer_exam_type,
  mer_qc_status public.qc_status,
  mer_qc_notes text,
  xray_id uuid,
  xray_qc_status public.qc_status,
  xray_qc_notes text,
  is_ready_for_release boolean,
  has_flagged_exam boolean,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH filtered AS (
    SELECT
      p.id,
      p.batch_id,
      p.row_no,
      p.employee_name,
      p.normalized_name,
      p.company,
      p.employee_no,
      p.age,
      p.gender,
      p.hmo_no,
      p.exam_date,
      p.package_tests,
      p.additional_tests,
      p.compliance_status,
      p.remarks,
      a.id AS ape_id,
      a.qc_status AS ape_qc_status,
      a.qc_notes AS ape_qc_notes,
      m.id AS mer_id,
      m.mer_type,
      m.qc_status AS mer_qc_status,
      m.qc_notes AS mer_qc_notes,
      x.id AS xray_id,
      x.qc_status AS xray_qc_status,
      x.qc_notes AS xray_qc_notes,
      (
        a.qc_status = 'qc_approved'
        AND m.qc_status = 'qc_approved'
        AND x.qc_status = 'qc_approved'
      ) AS is_ready_for_release,
      (
        a.qc_status = 'flagged'
        OR m.qc_status = 'flagged'
        OR x.qc_status = 'flagged'
      ) AS has_flagged_exam
    FROM public.patients p
    LEFT JOIN public.ape_results a ON a.patient_id = p.id
    LEFT JOIN public.mer_results m ON m.patient_id = p.id
    LEFT JOIN public.xray_results x ON x.patient_id = p.id
    WHERE p.batch_id = p_batch_id
      AND (
        COALESCE(btrim(p_company), '') = ''
        OR p.company = p_company
      )
      AND (
        COALESCE(btrim(p_search), '') = ''
        OR p.employee_name ILIKE '%' || btrim(p_search) || '%'
        OR COALESCE(p.hmo_no, '') ILIKE '%' || btrim(p_search) || '%'
        OR COALESCE(p.company, '') ILIKE '%' || btrim(p_search) || '%'
        OR COALESCE(p.employee_no, '') ILIKE '%' || btrim(p_search) || '%'
        OR COALESCE(p.compliance_status, '') ILIKE '%' || btrim(p_search) || '%'
        OR COALESCE(p.remarks, '') ILIKE '%' || btrim(p_search) || '%'
      )
      AND (
        CASE COALESCE(p_filter, 'all')
          WHEN 'ready' THEN (a.qc_status = 'qc_approved' AND m.qc_status = 'qc_approved' AND x.qc_status = 'qc_approved')
          WHEN 'flagged' THEN (a.qc_status = 'flagged' OR m.qc_status = 'flagged' OR x.qc_status = 'flagged')
          WHEN 'missing_any' THEN (a.id IS NULL OR m.id IS NULL OR x.id IS NULL)
          WHEN 'missing_ape' THEN (a.id IS NULL)
          WHEN 'missing_mer' THEN (m.id IS NULL)
          WHEN 'missing_xray' THEN (x.id IS NULL)
          WHEN 'pending_qc' THEN (a.qc_status = 'pending_qc' OR m.qc_status = 'pending_qc' OR x.qc_status = 'pending_qc')
          ELSE true
        END
      )
  )
  SELECT
    f.*,
    COUNT(*) OVER() AS total_count
  FROM filtered f
  ORDER BY f.row_no ASC NULLS LAST, f.employee_name ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 100))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.query_batch_patients(uuid, text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.query_batch_patients(uuid, text, text, text, integer, integer) TO authenticated;
