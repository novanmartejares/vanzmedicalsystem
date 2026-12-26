export type UserRole = "admin" | "doctor" | "encoder";
export type QcStatus = "pending_qc" | "qc_approved" | "flagged";
export type DoctorRoleType =
  | "pathologist"
  | "medtech"
  | "radiologist"
  | "medical_examiner";
export type MerExamType = "APE" | "PEME";
export type FitnessClass = "CLASS_A" | "CLASS_B" | "CLASS_C" | "PENDING";
export type ExamKind = "ape" | "mer" | "xray";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Doctor {
  id: string;
  profile_id: string | null;
  full_name: string;
  credentials: string;
  role_type: DoctorRoleType;
  prc_license_no: string;
  ptr_no: string | null;
  is_default_signatory: boolean;
  signature_storage_path: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ComplianceBatch {
  id: string;
  company_name: string;
  company_email: string | null;
  exam_period: string | null;
  source_filename: string | null;
  raw_upload_path: string | null;
  total_patients: number;
  is_active: boolean;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Patient {
  id: string;
  batch_id: string;
  row_no: number | null;
  employee_name: string;
  normalized_name: string;
  company: string | null;
  employee_no: string | null;
  age: number | null;
  gender: string | null;
  civil_status: string | null;
  birth_date: string | null;
  address: string | null;
  hmo_no: string | null;
  id_no: string | null;
  exam_date: string | null;
  package_tests: string | null;
  additional_tests: string | null;
  compliance_status: string;
  remarks: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChemistryItem {
  test_name: string;
  normal_value: string;
  result: string;
}

export interface ApeResult {
  id: string;
  patient_id: string;
  patient_no: string | null;
  exam_date: string | null;
  requested_by: string | null;
  hemoglobin: string | null;
  hematocrit: string | null;
  wbc: string | null;
  rbc: string | null;
  neutrophils: string | null;
  lymphocytes: string | null;
  eosinophils: string | null;
  monocytes: string | null;
  stabs: string | null;
  basophils: string | null;
  platelet_count: string | null;
  blood_type: string | null;
  rh_type: string | null;
  esr: string | null;
  urine_color: string | null;
  urine_turbidity: string | null;
  urine_specific_gravity: string | null;
  urine_reaction: string | null;
  urine_protein: string | null;
  urine_sugar: string | null;
  urine_rbc: string | null;
  urine_wbc: string | null;
  urine_amorphous: string | null;
  urine_epithelial_cells: string | null;
  urine_bacteria: string | null;
  urine_uric_acid: string | null;
  urine_mucus_thread: string | null;
  urine_calcium_oxalate: string | null;
  urine_yeast_cells: string | null;
  fecal_color: string | null;
  fecal_consistency: string | null;
  fecal_rbc: string | null;
  fecal_pus_cells: string | null;
  fecal_ova_parasites: string | null;
  chemistry_results: ChemistryItem[];
  lab_remarks: string | null;
  medtech_id: string | null;
  pathologist_id: string | null;
  qc_status: QcStatus;
  qc_notes: string | null;
  qc_approved_by: string | null;
  qc_approved_at: string | null;
  flagged_by: string | null;
  flagged_at: string | null;
  encoded_by: string | null;
  created_at: string;
  updated_at: string;
}

export type PhysicalFindingKey =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M";

export interface PhysicalFindingEntry {
  /** 1 = Normal (N), 2 = Positive (P), 3 = Refused, null = Not Examined */
  status: 1 | 2 | 3 | null;
  remarks: string | null;
}

export type PhysicalFindingsMap = Record<PhysicalFindingKey, PhysicalFindingEntry>;

export const PHYSICAL_EXAM_LABELS: Record<PhysicalFindingKey, string> = {
  A: "DEVT, NUTRITION, BODY BUILT",
  B: "GENERAL APPEARANCE, SKIN",
  C: "EAR, NOSE, THROAT",
  D: "HEAD & EYES",
  E: "CHEST & LUNGS",
  F: "BREAST",
  G: "HEART",
  H: "ABDOMEN",
  I: "RECTAL",
  J: "GENITALS",
  K: "EXTREMITIES",
  L: "NEUROLOGY",
  M: "DENTAL",
};

export interface MerResult {
  id: string;
  patient_id: string;
  mer_type: MerExamType;
  exam_no: string | null;
  exam_date: string | null;
  company: string | null;
  address: string | null;
  civil_status: string | null;
  birth_date: string | null;
  employee_no: string | null;
  hmo_account_no: string | null;
  past_medical_history: string | null;
  present_illness: string | null;
  family_history: string | null;
  personal_social_history: string | null;
  lmp: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  bmi: number | null;
  pulse_rate: number | null;
  blood_pressure: string | null;
  visual_acuity_right: string | null;
  visual_acuity_left: string | null;
  physical_findings: PhysicalFindingsMap;
  chest_xray_no: string | null;
  chest_xray_impression: string | null;
  lab_cbc: string | null;
  lab_urinalysis: string | null;
  lab_fecalysis: string | null;
  lab_ecg: string | null;
  lab_pap_smear: string | null;
  lab_pregnancy_test: string | null;
  lab_hbsag: string | null;
  lab_drug_test: string | null;
  lab_additional_1_label: string | null;
  lab_additional_1_result: string | null;
  lab_additional_2_label: string | null;
  lab_additional_2_result: string | null;
  diagnoses: string[];
  recommendations: string[];
  fitness_class: FitnessClass | null;
  include_covid_disclaimer: boolean;
  examiner_id: string | null;
  qc_status: QcStatus;
  qc_notes: string | null;
  qc_approved_by: string | null;
  qc_approved_at: string | null;
  flagged_by: string | null;
  flagged_at: string | null;
  encoded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface XrayResult {
  id: string;
  patient_id: string;
  xray_no: string | null;
  exam_date: string | null;
  company: string | null;
  examination_type: string;
  finding_code: number | null;
  site_code: number | null;
  site_label: string | null;
  findings: string;
  impression: string;
  radiologist_id: string | null;
  qc_status: QcStatus;
  qc_notes: string | null;
  qc_approved_by: string | null;
  qc_approved_at: string | null;
  flagged_by: string | null;
  flagged_at: string | null;
  encoded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReferenceLookup {
  id: string;
  category: string;
  code: string | null;
  label: string;
  value: string | null;
  secondary_value: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClinicSettings {
  id: number;
  clinic_name: string;
  clinic_address: string;
  clinic_contact: string;
  clinic_email: string;
  logo_storage_path: string | null;
  default_peme_disclaimer: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: UserRole | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface PatientWithExams extends Patient {
  ape_results?: ApeResult | ApeResult[] | null;
  mer_results?: MerResult | MerResult[] | null;
  xray_results?: XrayResult | XrayResult[] | null;
}

export interface NormalizedPatientRow extends Patient {
  ape: ApeResult | null;
  mer: MerResult | null;
  xray: XrayResult | null;
  isReadyForRelease: boolean;
  hasFlaggedExam: boolean;
}

export function unwrapOne<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  if (Array.isArray(val)) return val[0] ?? null;
  return val;
}

export function normalizePatientWithExams(row: PatientWithExams): NormalizedPatientRow {
  const ape = unwrapOne(row.ape_results);
  const mer = unwrapOne(row.mer_results);
  const xray = unwrapOne(row.xray_results);
  const isReadyForRelease =
    ape?.qc_status === "qc_approved" &&
    mer?.qc_status === "qc_approved" &&
    xray?.qc_status === "qc_approved";
  const hasFlaggedExam =
    ape?.qc_status === "flagged" ||
    mer?.qc_status === "flagged" ||
    xray?.qc_status === "flagged";

  return {
    ...row,
    ape,
    mer,
    xray,
    isReadyForRelease,
    hasFlaggedExam,
  };
}
