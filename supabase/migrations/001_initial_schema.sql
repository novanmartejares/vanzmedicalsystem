-- ============================================================================
-- Medical Examination & Compliance Management System — Initial Schema & RLS
-- Idempotent PostgreSQL / Supabase Migration
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUM TYPES (Idempotent)
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('admin', 'doctor', 'encoder');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.qc_status AS ENUM ('pending_qc', 'qc_approved', 'flagged');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.doctor_role_type AS ENUM (
    'pathologist',
    'medtech',
    'radiologist',
    'medical_examiner'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.mer_exam_type AS ENUM ('APE', 'PEME');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.fitness_class AS ENUM ('CLASS_A', 'CLASS_B', 'CLASS_C', 'PENDING');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 2. UPDATED_AT TRIGGER HELPER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. CORE TABLES
-- ----------------------------------------------------------------------------

-- 3.1 Profiles (linked 1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  role public.user_role NOT NULL DEFAULT 'encoder',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_active ON public.profiles(is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.2 Doctors & Clinical Signatories
CREATE TABLE IF NOT EXISTS public.doctors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  credentials text NOT NULL DEFAULT '',
  role_type public.doctor_role_type NOT NULL,
  prc_license_no text NOT NULL DEFAULT '',
  ptr_no text DEFAULT '',
  is_default_signatory boolean NOT NULL DEFAULT false,
  signature_storage_path text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_doctors_role_type ON public.doctors(role_type);
CREATE INDEX IF NOT EXISTS idx_doctors_profile_id ON public.doctors(profile_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doctors_unique_name_role
  ON public.doctors(lower(full_name), role_type);

DROP TRIGGER IF EXISTS trg_doctors_updated_at ON public.doctors;
CREATE TRIGGER trg_doctors_updated_at
  BEFORE UPDATE ON public.doctors
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.3 Compliance Batches
CREATE TABLE IF NOT EXISTS public.compliance_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  company_email text,
  exam_period text,
  source_filename text,
  raw_upload_path text,
  total_patients integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_compliance_batches_active
  ON public.compliance_batches(is_active, created_at DESC);

DROP TRIGGER IF EXISTS trg_compliance_batches_updated_at ON public.compliance_batches;
CREATE TRIGGER trg_compliance_batches_updated_at
  BEFORE UPDATE ON public.compliance_batches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.4 Patients (Master Compliance List)
CREATE TABLE IF NOT EXISTS public.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.compliance_batches(id) ON DELETE CASCADE,
  row_no integer,
  employee_name text NOT NULL,
  normalized_name text NOT NULL,
  company text,
  employee_no text,
  age integer,
  gender text,
  civil_status text,
  birth_date text,
  address text,
  hmo_no text,
  id_no text,
  exam_date text,
  package_tests text,
  additional_tests text,
  compliance_status text NOT NULL DEFAULT 'PENDING',
  remarks text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_batch_identity
  ON public.patients(batch_id, normalized_name, COALESCE(hmo_no, ''));
CREATE INDEX IF NOT EXISTS idx_patients_batch_id ON public.patients(batch_id);
CREATE INDEX IF NOT EXISTS idx_patients_normalized_name ON public.patients(normalized_name);
CREATE INDEX IF NOT EXISTS idx_patients_hmo_no ON public.patients(hmo_no);
CREATE INDEX IF NOT EXISTS idx_patients_company ON public.patients(company);
CREATE INDEX IF NOT EXISTS idx_patients_status ON public.patients(compliance_status);

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.5 APE Laboratory Results (CBC, Urinalysis, Fecalysis, Chemistry)
CREATE TABLE IF NOT EXISTS public.ape_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid UNIQUE NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  patient_no text,
  exam_date text,
  requested_by text,
  -- Hematology (CBC)
  hemoglobin text,
  hematocrit text,
  wbc text,
  rbc text,
  neutrophils text,
  lymphocytes text,
  eosinophils text,
  monocytes text,
  stabs text,
  basophils text,
  platelet_count text,
  blood_type text,
  rh_type text,
  esr text,
  -- Urinalysis
  urine_color text,
  urine_turbidity text,
  urine_specific_gravity text,
  urine_reaction text,
  urine_protein text,
  urine_sugar text,
  urine_rbc text,
  urine_wbc text,
  urine_amorphous text,
  urine_epithelial_cells text,
  urine_bacteria text,
  urine_uric_acid text,
  urine_mucus_thread text,
  urine_calcium_oxalate text,
  urine_yeast_cells text,
  -- Fecalysis
  fecal_color text,
  fecal_consistency text,
  fecal_rbc text,
  fecal_pus_cells text,
  fecal_ova_parasites text,
  -- Additional Chemistry / Serology tests: [{ test_name, normal_value, result }]
  chemistry_results jsonb NOT NULL DEFAULT '[]'::jsonb,
  lab_remarks text,
  -- Signatories
  medtech_id uuid REFERENCES public.doctors(id) ON DELETE SET NULL,
  pathologist_id uuid REFERENCES public.doctors(id) ON DELETE SET NULL,
  -- Quality Control
  qc_status public.qc_status NOT NULL DEFAULT 'pending_qc',
  qc_notes text,
  qc_approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qc_approved_at timestamptz,
  flagged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  flagged_at timestamptz,
  encoded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ape_results_qc_status ON public.ape_results(qc_status);
CREATE INDEX IF NOT EXISTS idx_ape_results_patient_id ON public.ape_results(patient_id);

DROP TRIGGER IF EXISTS trg_ape_results_updated_at ON public.ape_results;
CREATE TRIGGER trg_ape_results_updated_at
  BEFORE UPDATE ON public.ape_results
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.6 MER Results (APE MER & PEME MER)
CREATE TABLE IF NOT EXISTS public.mer_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid UNIQUE NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  mer_type public.mer_exam_type NOT NULL DEFAULT 'APE',
  exam_no text,
  exam_date text,
  company text,
  address text,
  civil_status text,
  birth_date text,
  employee_no text,
  hmo_account_no text,
  -- Medical History
  past_medical_history text DEFAULT 'Unremarkable',
  present_illness text DEFAULT 'Unremarkable',
  family_history text DEFAULT 'Unremarkable',
  personal_social_history text DEFAULT 'Unremarkable',
  lmp text,
  -- Vitals & Physical Exam
  height_cm numeric(6,2),
  weight_kg numeric(6,2),
  bmi numeric(5,2),
  pulse_rate integer DEFAULT 80,
  blood_pressure text DEFAULT '120/80',
  visual_acuity_right text DEFAULT '20/20',
  visual_acuity_left text DEFAULT '20/20',
  -- Physical Findings A-M: { A: { status: 1|2|3|null, remarks: string|null }, ... }
  physical_findings jsonb NOT NULL DEFAULT '{
    "A": {"status": 1, "remarks": null},
    "B": {"status": 1, "remarks": null},
    "C": {"status": 1, "remarks": null},
    "D": {"status": 1, "remarks": null},
    "E": {"status": 1, "remarks": null},
    "F": {"status": 1, "remarks": null},
    "G": {"status": 1, "remarks": null},
    "H": {"status": 1, "remarks": null},
    "I": {"status": 1, "remarks": null},
    "J": {"status": 1, "remarks": null},
    "K": {"status": 1, "remarks": null},
    "L": {"status": 1, "remarks": null},
    "M": {"status": null, "remarks": null}
  }'::jsonb,
  -- Diagnostic Exam
  chest_xray_no text,
  chest_xray_impression text DEFAULT 'Normal',
  -- Laboratory Summary
  lab_cbc text DEFAULT 'Normal',
  lab_urinalysis text DEFAULT 'Normal',
  lab_fecalysis text,
  lab_ecg text,
  lab_pap_smear text,
  lab_pregnancy_test text,
  lab_hbsag text,
  lab_drug_test text,
  lab_additional_1_label text,
  lab_additional_1_result text,
  lab_additional_2_label text,
  lab_additional_2_result text,
  -- Diagnoses & Recommendations (up to 7 each)
  diagnoses jsonb NOT NULL DEFAULT '["Essentially Normal"]'::jsonb,
  recommendations jsonb NOT NULL DEFAULT '["Physically Fit."]'::jsonb,
  -- PEME Fitness Classification
  fitness_class public.fitness_class,
  include_covid_disclaimer boolean NOT NULL DEFAULT false,
  -- Signatory
  examiner_id uuid REFERENCES public.doctors(id) ON DELETE SET NULL,
  -- Quality Control
  qc_status public.qc_status NOT NULL DEFAULT 'pending_qc',
  qc_notes text,
  qc_approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qc_approved_at timestamptz,
  flagged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  flagged_at timestamptz,
  encoded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mer_results_qc_status ON public.mer_results(qc_status);
CREATE INDEX IF NOT EXISTS idx_mer_results_patient_id ON public.mer_results(patient_id);
CREATE INDEX IF NOT EXISTS idx_mer_results_mer_type ON public.mer_results(mer_type);

DROP TRIGGER IF EXISTS trg_mer_results_updated_at ON public.mer_results;
CREATE TRIGGER trg_mer_results_updated_at
  BEFORE UPDATE ON public.mer_results
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.7 Chest X-Ray / Roentgenological Results
CREATE TABLE IF NOT EXISTS public.xray_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid UNIQUE NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  xray_no text,
  exam_date text,
  company text,
  examination_type text NOT NULL DEFAULT 'CHEST PA',
  finding_code integer DEFAULT 1,
  site_code integer DEFAULT 1,
  site_label text,
  findings text NOT NULL DEFAULT E'No abnormal opacity seen in the visualized lung fields.\nHeart is not enlarged.\nPulmonary vascularity is within normal limits.\nVisualized sulci and hemidiaphragm are unremarkable.\nThe visualized osseous structures appear intact.',
  impression text NOT NULL DEFAULT 'Unremarkable radiographic chest findings',
  -- Signatory
  radiologist_id uuid REFERENCES public.doctors(id) ON DELETE SET NULL,
  -- Quality Control
  qc_status public.qc_status NOT NULL DEFAULT 'pending_qc',
  qc_notes text,
  qc_approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qc_approved_at timestamptz,
  flagged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  flagged_at timestamptz,
  encoded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_xray_results_qc_status ON public.xray_results(qc_status);
CREATE INDEX IF NOT EXISTS idx_xray_results_patient_id ON public.xray_results(patient_id);

DROP TRIGGER IF EXISTS trg_xray_results_updated_at ON public.xray_results;
CREATE TRIGGER trg_xray_results_updated_at
  BEFORE UPDATE ON public.xray_results
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.8 Reference Lookups (NORMAL VALUE, CHEST PA, Diags and Recos, dropdown presets)
CREATE TABLE IF NOT EXISTS public.reference_lookups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  code text,
  label text NOT NULL,
  value text,
  secondary_value text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reference_lookups_unique
  ON public.reference_lookups(category, COALESCE(code, ''), label);
CREATE INDEX IF NOT EXISTS idx_reference_lookups_category
  ON public.reference_lookups(category, sort_order);

DROP TRIGGER IF EXISTS trg_reference_lookups_updated_at ON public.reference_lookups;
CREATE TRIGGER trg_reference_lookups_updated_at
  BEFORE UPDATE ON public.reference_lookups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.9 Clinic Settings (Singleton)
CREATE TABLE IF NOT EXISTS public.clinic_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  clinic_name text NOT NULL DEFAULT 'STO. DOMINGO DIAGNOSTIC AND MEDICAL CLINIC CORP.',
  clinic_address text NOT NULL DEFAULT 'Rm. 303-304 Luz Bldg., 111 Quezon Avenue, Brgy. Sto. Domingo, Quezon City',
  clinic_contact text NOT NULL DEFAULT 'Tel no: 8-516-6155 / 8-241-7117 | Cell: 0929-362-1788 / 0917-628-7723',
  clinic_email text NOT NULL DEFAULT 'sto.domingo.tertiary@gmail.com',
  logo_storage_path text,
  default_peme_disclaimer text DEFAULT 'Important Disclaimer: The presence or absence of Coronavirus Disease 2019 (COVID-19) infection cannot be confirmed by this medical examination report since Real Time Reverse Transcriptase - Polymerase Chain Reaction (rRT-PCR) test was neither performed by the patient nor evaluated by our Medical Doctor. Furthermore, COVID-19 screening is not a part of Pre-Employment Medical Examination package hence was not used as a parameter upon giving and tagging the Medical Classification.',
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_clinic_settings_updated_at ON public.clinic_settings;
CREATE TRIGGER trg_clinic_settings_updated_at
  BEFORE UPDATE ON public.clinic_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.10 Audit Logs (Tracks uploads, edits, QC actions, user/doctor changes, ZIP downloads)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text,
  actor_role public.user_role,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);

-- ----------------------------------------------------------------------------
-- 4. AUTH TRIGGER: AUTOMATIC PROFILE CREATION ON SIGNUP / ADMIN CREATE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  assigned_role public.user_role := 'encoder';
  meta_role text;
BEGIN
  -- Read role only from server-controlled app_metadata, never user_metadata
  meta_role := NEW.raw_app_meta_data ->> 'role';
  IF meta_role IN ('admin', 'doctor', 'encoder') THEN
    assigned_role := meta_role::public.user_role;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(COALESCE(NEW.email, ''), '@', 1)),
    assigned_role,
    true
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 5. SECURITY DEFINER ROLE & SPECIALTY HELPERS FOR RLS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_doctor_specialty()
RETURNS public.doctor_role_type
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT d.role_type
  FROM public.doctors d
  INNER JOIN public.profiles p ON p.id = d.profile_id
  WHERE d.profile_id = auth.uid()
    AND d.is_active = true
    AND p.is_active = true
    AND p.role = 'doctor'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.current_doctor_specialty() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_doctor_specialty() TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ape_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mer_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xray_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reference_lookups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 6.1 profiles
DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_self_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
CREATE POLICY "profiles_admin_all" ON public.profiles
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 6.2 doctors (signatory metadata readable by active staff; write restricted to admin)
DROP POLICY IF EXISTS "doctors_select_staff" ON public.doctors;
CREATE POLICY "doctors_select_staff" ON public.doctors
  FOR SELECT TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "doctors_admin_all" ON public.doctors;
CREATE POLICY "doctors_admin_all" ON public.doctors
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 6.3 compliance_batches
DROP POLICY IF EXISTS "batches_select_staff" ON public.compliance_batches;
CREATE POLICY "batches_select_staff" ON public.compliance_batches
  FOR SELECT TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "batches_encoder_insert" ON public.compliance_batches;
CREATE POLICY "batches_encoder_insert" ON public.compliance_batches
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('admin', 'encoder'));

DROP POLICY IF EXISTS "batches_encoder_update" ON public.compliance_batches;
CREATE POLICY "batches_encoder_update" ON public.compliance_batches
  FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('admin', 'encoder'))
  WITH CHECK (public.current_user_role() IN ('admin', 'encoder'));

DROP POLICY IF EXISTS "batches_admin_delete" ON public.compliance_batches;
CREATE POLICY "batches_admin_delete" ON public.compliance_batches
  FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');

-- 6.4 patients
DROP POLICY IF EXISTS "patients_select_staff" ON public.patients;
CREATE POLICY "patients_select_staff" ON public.patients
  FOR SELECT TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "patients_encoder_insert" ON public.patients;
CREATE POLICY "patients_encoder_insert" ON public.patients
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('admin', 'encoder'));

DROP POLICY IF EXISTS "patients_encoder_update" ON public.patients;
CREATE POLICY "patients_encoder_update" ON public.patients
  FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('admin', 'encoder'))
  WITH CHECK (public.current_user_role() IN ('admin', 'encoder'));

DROP POLICY IF EXISTS "patients_admin_delete" ON public.patients;
CREATE POLICY "patients_admin_delete" ON public.patients
  FOR DELETE TO authenticated
  USING (public.current_user_role() = 'admin');

-- 6.5 ape_results (Pathologist / MedTech specialty scope + Encoder locked after qc_approved)
DROP POLICY IF EXISTS "ape_admin_all" ON public.ape_results;
CREATE POLICY "ape_admin_all" ON public.ape_results
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "ape_encoder_select" ON public.ape_results;
CREATE POLICY "ape_encoder_select" ON public.ape_results
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'encoder');

DROP POLICY IF EXISTS "ape_encoder_insert" ON public.ape_results;
CREATE POLICY "ape_encoder_insert" ON public.ape_results
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
    AND qc_approved_by IS NULL
    AND qc_approved_at IS NULL
  );

DROP POLICY IF EXISTS "ape_encoder_update" ON public.ape_results;
CREATE POLICY "ape_encoder_update" ON public.ape_results
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
  )
  WITH CHECK (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
    AND qc_approved_by IS NULL
    AND qc_approved_at IS NULL
  );

DROP POLICY IF EXISTS "ape_doctor_select" ON public.ape_results;
CREATE POLICY "ape_doctor_select" ON public.ape_results
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() IN ('pathologist', 'medtech')
  );

DROP POLICY IF EXISTS "ape_doctor_update" ON public.ape_results;
CREATE POLICY "ape_doctor_update" ON public.ape_results
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() IN ('pathologist', 'medtech')
  )
  WITH CHECK (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() IN ('pathologist', 'medtech')
  );

-- 6.6 xray_results (Radiologist specialty scope + Encoder locked after qc_approved)
DROP POLICY IF EXISTS "xray_admin_all" ON public.xray_results;
CREATE POLICY "xray_admin_all" ON public.xray_results
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "xray_encoder_select" ON public.xray_results;
CREATE POLICY "xray_encoder_select" ON public.xray_results
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'encoder');

DROP POLICY IF EXISTS "xray_encoder_insert" ON public.xray_results;
CREATE POLICY "xray_encoder_insert" ON public.xray_results
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
    AND qc_approved_by IS NULL
    AND qc_approved_at IS NULL
  );

DROP POLICY IF EXISTS "xray_encoder_update" ON public.xray_results;
CREATE POLICY "xray_encoder_update" ON public.xray_results
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
  )
  WITH CHECK (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
    AND qc_approved_by IS NULL
    AND qc_approved_at IS NULL
  );

DROP POLICY IF EXISTS "xray_doctor_select" ON public.xray_results;
CREATE POLICY "xray_doctor_select" ON public.xray_results
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() = 'radiologist'
  );

DROP POLICY IF EXISTS "xray_doctor_update" ON public.xray_results;
CREATE POLICY "xray_doctor_update" ON public.xray_results
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() = 'radiologist'
  )
  WITH CHECK (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() = 'radiologist'
  );

-- 6.7 mer_results (Medical Examiner specialty scope + Encoder locked after qc_approved)
DROP POLICY IF EXISTS "mer_admin_all" ON public.mer_results;
CREATE POLICY "mer_admin_all" ON public.mer_results
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "mer_encoder_select" ON public.mer_results;
CREATE POLICY "mer_encoder_select" ON public.mer_results
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'encoder');

DROP POLICY IF EXISTS "mer_encoder_insert" ON public.mer_results;
CREATE POLICY "mer_encoder_insert" ON public.mer_results
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
    AND qc_approved_by IS NULL
    AND qc_approved_at IS NULL
  );

DROP POLICY IF EXISTS "mer_encoder_update" ON public.mer_results;
CREATE POLICY "mer_encoder_update" ON public.mer_results
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
  )
  WITH CHECK (
    public.current_user_role() = 'encoder'
    AND qc_status IN ('pending_qc', 'flagged')
    AND qc_approved_by IS NULL
    AND qc_approved_at IS NULL
  );

DROP POLICY IF EXISTS "mer_doctor_select" ON public.mer_results;
CREATE POLICY "mer_doctor_select" ON public.mer_results
  FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() = 'medical_examiner'
  );

DROP POLICY IF EXISTS "mer_doctor_update" ON public.mer_results;
CREATE POLICY "mer_doctor_update" ON public.mer_results
  FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() = 'medical_examiner'
  )
  WITH CHECK (
    public.current_user_role() = 'doctor'
    AND public.current_doctor_specialty() = 'medical_examiner'
  );

-- 6.8 reference_lookups
DROP POLICY IF EXISTS "lookups_select_staff" ON public.reference_lookups;
CREATE POLICY "lookups_select_staff" ON public.reference_lookups
  FOR SELECT TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "lookups_admin_all" ON public.reference_lookups;
CREATE POLICY "lookups_admin_all" ON public.reference_lookups
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 6.9 clinic_settings
DROP POLICY IF EXISTS "clinic_settings_select_staff" ON public.clinic_settings;
CREATE POLICY "clinic_settings_select_staff" ON public.clinic_settings
  FOR SELECT TO authenticated
  USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "clinic_settings_admin_all" ON public.clinic_settings;
CREATE POLICY "clinic_settings_admin_all" ON public.clinic_settings
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 6.10 audit_logs
DROP POLICY IF EXISTS "audit_logs_admin_select" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_select" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "audit_logs_insert_self" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_self" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (actor_id = auth.uid() OR public.current_user_role() = 'admin')
  );

-- ----------------------------------------------------------------------------
-- 7. STORAGE BUCKETS & STRICT STORAGE POLICIES
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('doctor-signatures', 'doctor-signatures', false, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp']),
  ('clinic-assets', 'clinic-assets', true, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  ('raw-uploads', 'raw-uploads', false, 52428800, ARRAY['application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'])
ON CONFLICT (id) DO NOTHING;

-- doctor-signatures: STRICTLY PRIVATE (Admin only via client; server-side PDF generator uses Service Role)
DROP POLICY IF EXISTS "doctor_signatures_admin_all" ON storage.objects;
CREATE POLICY "doctor_signatures_admin_all" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'doctor-signatures' AND public.current_user_role() = 'admin')
  WITH CHECK (bucket_id = 'doctor-signatures' AND public.current_user_role() = 'admin');

-- clinic-assets: readable by all authenticated staff (and public URL), writable by admin only
DROP POLICY IF EXISTS "clinic_assets_select" ON storage.objects;
CREATE POLICY "clinic_assets_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'clinic-assets');

DROP POLICY IF EXISTS "clinic_assets_admin_write" ON storage.objects;
CREATE POLICY "clinic_assets_admin_write" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'clinic-assets' AND public.current_user_role() = 'admin')
  WITH CHECK (bucket_id = 'clinic-assets' AND public.current_user_role() = 'admin');

-- raw-uploads: admin full access; encoder can upload & view raw spreadsheets
DROP POLICY IF EXISTS "raw_uploads_admin_all" ON storage.objects;
CREATE POLICY "raw_uploads_admin_all" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'raw-uploads' AND public.current_user_role() = 'admin')
  WITH CHECK (bucket_id = 'raw-uploads' AND public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "raw_uploads_encoder_insert" ON storage.objects;
CREATE POLICY "raw_uploads_encoder_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'raw-uploads' AND public.current_user_role() = 'encoder');

DROP POLICY IF EXISTS "raw_uploads_encoder_select" ON storage.objects;
CREATE POLICY "raw_uploads_encoder_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'raw-uploads' AND public.current_user_role() = 'encoder');

DROP POLICY IF EXISTS "raw_uploads_encoder_update" ON storage.objects;
CREATE POLICY "raw_uploads_encoder_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'raw-uploads' AND public.current_user_role() = 'encoder')
  WITH CHECK (bucket_id = 'raw-uploads' AND public.current_user_role() = 'encoder');
