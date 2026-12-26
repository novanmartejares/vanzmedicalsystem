import { createAdminClient } from "@/lib/supabase/admin";
import type {
  ClinicSettings,
  Doctor,
  NormalizedPatientRow,
} from "@/types/database";
import type { PatientExportBundleInput } from "./zip-builder";
import type { SignatoryRenderData } from "./helpers";

const DEFAULT_CLINIC: Pick<
  ClinicSettings,
  | "clinic_name"
  | "clinic_address"
  | "clinic_contact"
  | "clinic_email"
  | "logo_storage_path"
  | "default_peme_disclaimer"
> = {
  clinic_name: "STO. DOMINGO DIAGNOSTIC AND MEDICAL CLINIC CORP.",
  clinic_address:
    "Rm. 303-304 Luz Bldg., 111 Quezon Avenue, Brgy. Sto. Domingo, Quezon City",
  clinic_contact:
    "Tel no: 8-516-6155 / 8-241-7117 | Cell: 0929-362-1788 / 0917-628-7723",
  clinic_email: "sto.domingo.tertiary@gmail.com",
  logo_storage_path: null,
  default_peme_disclaimer:
    "Important Disclaimer: The presence or absence of Coronavirus Disease 2019 (COVID-19) infection cannot be confirmed by this medical examination report since rRT-PCR test was neither performed nor evaluated by our Medical Doctor.",
};

/**
 * Loads clinic metadata, logo bytes, doctors, and private signature PNGs strictly on the server
 * via the Service Role / Secret Key client so raw signature files are never exposed to browsers.
 */
export async function loadExportContext() {
  const admin = createAdminClient();
  const [{ data: clinicRow }, { data: doctorsRows }] = await Promise.all([
    admin.from("clinic_settings").select("*").eq("id", 1).maybeSingle<ClinicSettings>(),
    admin.from("doctors").select("*").eq("is_active", true),
  ]);

  const clinic = clinicRow ?? DEFAULT_CLINIC;
  const doctors = (doctorsRows ?? []) as Doctor[];
  const doctorById = new Map(doctors.map((d) => [d.id, d]));

  // Download optional clinic logo
  let logoBytes: Uint8Array | null = null;
  if (clinic.logo_storage_path) {
    try {
      const { data: blob } = await admin.storage
        .from("clinic-assets")
        .download(clinic.logo_storage_path);
      if (blob) logoBytes = new Uint8Array(await blob.arrayBuffer());
    } catch {
      logoBytes = null;
    }
  }

  // Lazy cache for downloaded private doctor signature PNGs
  const sigCache = new Map<string, Uint8Array | null>();

  async function getSignatureBytes(doctor: Doctor | null): Promise<Uint8Array | null> {
    if (!doctor?.signature_storage_path) return null;
    if (sigCache.has(doctor.signature_storage_path)) {
      return sigCache.get(doctor.signature_storage_path) ?? null;
    }
    try {
      const { data: blob } = await admin.storage
        .from("doctor-signatures")
        .download(doctor.signature_storage_path);
      const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : null;
      sigCache.set(doctor.signature_storage_path, bytes);
      return bytes;
    } catch {
      sigCache.set(doctor.signature_storage_path, null);
      return null;
    }
  }

  function resolveDoctor(
    explicitId: string | null | undefined,
    roleType: Doctor["role_type"]
  ): Doctor | null {
    if (explicitId && doctorById.has(explicitId)) {
      return doctorById.get(explicitId) ?? null;
    }
    return (
      doctors.find((d) => d.role_type === roleType && d.is_default_signatory) ??
      doctors.find((d) => d.role_type === roleType) ??
      null
    );
  }

  async function buildBundleInput(
    patientRow: NormalizedPatientRow
  ): Promise<PatientExportBundleInput> {
    const medtechDoc = resolveDoctor(patientRow.ape?.medtech_id, "medtech");
    const pathDoc = resolveDoctor(patientRow.ape?.pathologist_id, "pathologist");
    const examDoc = resolveDoctor(patientRow.mer?.examiner_id, "medical_examiner");
    const radDoc = resolveDoctor(patientRow.xray?.radiologist_id, "radiologist");

    // Only attach signature image bytes when the exam is QC-approved
    const [medtechSig, pathSig, examSig, radSig] = await Promise.all([
      patientRow.ape?.qc_status === "qc_approved"
        ? getSignatureBytes(medtechDoc)
        : Promise.resolve(null),
      patientRow.ape?.qc_status === "qc_approved"
        ? getSignatureBytes(pathDoc)
        : Promise.resolve(null),
      patientRow.mer?.qc_status === "qc_approved"
        ? getSignatureBytes(examDoc)
        : Promise.resolve(null),
      patientRow.xray?.qc_status === "qc_approved"
        ? getSignatureBytes(radDoc)
        : Promise.resolve(null),
    ]);

    const signatories: {
      medtech: SignatoryRenderData;
      pathologist: SignatoryRenderData;
      examiner: SignatoryRenderData;
      radiologist: SignatoryRenderData;
    } = {
      medtech: {
        doctor: medtechDoc,
        fallbackName: "Medical Technologist",
        roleLabel: "Medical Technologist",
        signatureBytes: medtechSig,
      },
      pathologist: {
        doctor: pathDoc,
        fallbackName: "Pathologist",
        roleLabel: "Pathologist",
        signatureBytes: pathSig,
      },
      examiner: {
        doctor: examDoc,
        fallbackName: "Medical Examiner",
        roleLabel: "Medical Examiner",
        signatureBytes: examSig,
      },
      radiologist: {
        doctor: radDoc,
        fallbackName: "Radiologist",
        roleLabel: "Radiologist",
        signatureBytes: radSig,
      },
    };

    return {
      clinic,
      logoBytes,
      patient: patientRow,
      ape: patientRow.ape,
      mer: patientRow.mer,
      xray: patientRow.xray,
      signatories,
    };
  }

  return { buildBundleInput };
}
