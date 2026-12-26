import JSZip from "jszip";
import type {
  ApeResult,
  ClinicSettings,
  MerResult,
  Patient,
  XrayResult,
} from "@/types/database";
import { sanitizeFilename } from "@/lib/parsers/utils";
import { generateApeLabPdf } from "./ape-lab-pdf";
import { generateMerPdf } from "./mer-pdf";
import { generateXrayPdf } from "./xray-pdf";
import type { SignatoryRenderData } from "./helpers";

export interface PatientExportBundleInput {
  clinic: Pick<
    ClinicSettings,
    | "clinic_name"
    | "clinic_address"
    | "clinic_contact"
    | "clinic_email"
    | "default_peme_disclaimer"
  >;
  logoBytes?: Uint8Array | Buffer | null;
  patient: Patient;
  ape: ApeResult | null;
  mer: MerResult | null;
  xray: XrayResult | null;
  signatories: {
    medtech: SignatoryRenderData;
    pathologist: SignatoryRenderData;
    examiner: SignatoryRenderData;
    radiologist: SignatoryRenderData;
  };
}

export interface GeneratedPatientFiles {
  folderName: string;
  zipFilename: string;
  files: Array<{ name: string; bytes: Uint8Array }>;
}

export async function generatePatientReportPdfs(
  bundle: PatientExportBundleInput
): Promise<GeneratedPatientFiles> {
  const folderName = sanitizeFilename(bundle.patient.employee_name);
  const files: Array<{ name: string; bytes: Uint8Array }> = [];

  if (bundle.ape) {
    const apePdf = await generateApeLabPdf({
      clinic: bundle.clinic,
      logoBytes: bundle.logoBytes,
      patient: bundle.patient,
      ape: bundle.ape,
      medtech: bundle.signatories.medtech,
      pathologist: bundle.signatories.pathologist,
    });
    files.push({ name: "APE_Lab_Result.pdf", bytes: apePdf });
  }

  if (bundle.mer) {
    const merPdf = await generateMerPdf({
      clinic: bundle.clinic,
      logoBytes: bundle.logoBytes,
      patient: bundle.patient,
      mer: bundle.mer,
      examiner: bundle.signatories.examiner,
    });
    files.push({ name: "MER_Report.pdf", bytes: merPdf });
  }

  if (bundle.xray) {
    const xrayPdf = await generateXrayPdf({
      clinic: bundle.clinic,
      logoBytes: bundle.logoBytes,
      patient: bundle.patient,
      xray: bundle.xray,
      radiologist: bundle.signatories.radiologist,
    });
    files.push({ name: "XRay_Report.pdf", bytes: xrayPdf });
  }

  return {
    folderName,
    zipFilename: `${folderName}.zip`,
    files,
  };
}

export async function buildSinglePatientZip(
  bundle: PatientExportBundleInput
): Promise<{ filename: string; buffer: Buffer; includedFiles: string[] }> {
  const generated = await generatePatientReportPdfs(bundle);
  const zip = new JSZip();

  for (const f of generated.files) {
    zip.file(f.name, f.bytes);
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return {
    filename: generated.zipFilename,
    buffer,
    includedFiles: generated.files.map((f) => f.name),
  };
}

export async function buildBulkPatientsZip(
  bundles: PatientExportBundleInput[],
  archiveStem = "MEDICAL_RESULTS_BULK_EXPORT"
): Promise<{ filename: string; buffer: Buffer; patientCount: number }> {
  const zip = new JSZip();
  const usedFolders = new Map<string, number>();
  const csvRows = [
    "Employee Name,Company,HMO No,APE Status,MER Status,XRay Status,Folder,Files Included",
  ];

  for (const bundle of bundles) {
    const generated = await generatePatientReportPdfs(bundle);
    const count = (usedFolders.get(generated.folderName) ?? 0) + 1;
    usedFolders.set(generated.folderName, count);
    const uniqueFolder =
      count === 1 ? generated.folderName : `${generated.folderName}_${count}`;

    const folder = zip.folder(uniqueFolder);
    if (folder) {
      for (const f of generated.files) {
        folder.file(f.name, f.bytes);
      }
    }

    const csvEscape = (v: string | null | undefined) =>
      `"${String(v ?? "").replace(/"/g, '""')}"`;

    csvRows.push(
      [
        csvEscape(bundle.patient.employee_name),
        csvEscape(bundle.patient.company),
        csvEscape(bundle.patient.hmo_no),
        csvEscape(bundle.ape?.qc_status ?? "missing"),
        csvEscape(bundle.mer?.qc_status ?? "missing"),
        csvEscape(bundle.xray?.qc_status ?? "missing"),
        csvEscape(uniqueFolder),
        csvEscape(generated.files.map((f) => f.name).join("; ")),
      ].join(",")
    );
  }

  zip.file("RELEASE_MANIFEST.csv", csvRows.join("\n"));

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return {
    filename: `${sanitizeFilename(archiveStem)}_${dateStamp}.zip`,
    buffer,
    patientCount: bundles.length,
  };
}
