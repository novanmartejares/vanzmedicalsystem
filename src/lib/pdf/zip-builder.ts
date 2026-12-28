import JSZip from "jszip";
import {
  BlobWriter,
  Uint8ArrayReader,
  ZipWriter,
} from "@zip.js/zip.js";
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

export type ZipPasswordMode = "none" | "hmo" | "birthdate" | "custom";

export interface ZipPasswordOptions {
  mode: ZipPasswordMode;
  customPassword?: string | null;
}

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

/**
 * Resolves the password for a patient ZIP based on privacy mode (RA 10173 Data Privacy).
 * Returns null if no password applies or if the selected field is empty and no fallback is given.
 */
export function resolvePatientZipPassword(
  patient: Pick<Patient, "hmo_no" | "birth_date" | "employee_no">,
  options?: ZipPasswordOptions
): { password: string | null; hint: string } {
  if (!options || options.mode === "none") {
    return { password: null, hint: "Unencrypted" };
  }

  if (options.mode === "custom") {
    const pw = (options.customPassword ?? "").trim();
    return pw ? { password: pw, hint: "Custom Password" } : { password: null, hint: "Unencrypted" };
  }

  if (options.mode === "hmo") {
    const hmo = (patient.hmo_no ?? "").replace(/\s+/g, "").trim();
    if (hmo) return { password: hmo, hint: "HMO No." };
    const fallback = (options.customPassword ?? "").trim();
    if (fallback) return { password: fallback, hint: "Fallback Custom Password" };
    return { password: null, hint: "No HMO (Unencrypted)" };
  }

  if (options.mode === "birthdate") {
    const dob = (patient.birth_date ?? "").replace(/[^0-9]/g, "").trim();
    if (dob) return { password: dob, hint: "Birth Date (digits)" };
    const hmo = (patient.hmo_no ?? "").replace(/\s+/g, "").trim();
    if (hmo) return { password: hmo, hint: "Fallback HMO No." };
    const fallback = (options.customPassword ?? "").trim();
    if (fallback) return { password: fallback, hint: "Fallback Custom Password" };
    return { password: null, hint: "No Birth Date (Unencrypted)" };
  }

  return { password: null, hint: "Unencrypted" };
}

/**
 * Creates a password-protected ZIP buffer using standard ZipCrypto so Windows File Explorer,
 * macOS Finder, WinRAR, and 7-Zip can open it natively without extra software.
 */
async function createEncryptedZipBuffer(
  entries: Array<{ name: string; bytes: Uint8Array }>,
  password: string
): Promise<Buffer> {
  const writer = new ZipWriter(new BlobWriter("application/zip"), {
    password,
    zipCrypto: true,
    useWebWorkers: false,
  });

  for (const entry of entries) {
    await writer.add(entry.name, new Uint8ArrayReader(entry.bytes), {
      level: 6,
    });
  }

  const blob = await writer.close();
  const arrayBuf = await blob.arrayBuffer();
  return Buffer.from(arrayBuf);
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
  bundle: PatientExportBundleInput,
  passwordOptions?: ZipPasswordOptions
): Promise<{
  filename: string;
  buffer: Buffer;
  includedFiles: string[];
  isEncrypted: boolean;
  passwordHint: string;
}> {
  const generated = await generatePatientReportPdfs(bundle);
  const { password, hint } = resolvePatientZipPassword(
    bundle.patient,
    passwordOptions
  );

  if (password) {
    const buffer = await createEncryptedZipBuffer(generated.files, password);
    return {
      filename: generated.zipFilename,
      buffer,
      includedFiles: generated.files.map((f) => f.name),
      isEncrypted: true,
      passwordHint: hint,
    };
  }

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
    isEncrypted: false,
    passwordHint: hint,
  };
}

export async function buildBulkPatientsZip(
  bundles: PatientExportBundleInput[],
  archiveStem = "MEDICAL_RESULTS_BULK_EXPORT",
  passwordOptions?: ZipPasswordOptions
): Promise<{
  filename: string;
  buffer: Buffer;
  patientCount: number;
  isEncrypted: boolean;
}> {
  const mode = passwordOptions?.mode ?? "none";
  const usedNames = new Map<string, number>();
  const csvEscape = (v: string | null | undefined) =>
    `"${String(v ?? "").replace(/"/g, '""')}"`;

  const csvRows = [
    "Employee Name,Company,HMO No,APE Status,MER Status,XRay Status,Archive Entry,Files Included,Protection",
  ];

  // Mode 1: Per-patient encrypted ZIP files inside an outer HR distribution ZIP (HMO or Birth Date)
  if (mode === "hmo" || mode === "birthdate") {
    const outerZip = new JSZip();

    for (const bundle of bundles) {
      const single = await buildSinglePatientZip(bundle, passwordOptions);
      const stem = single.filename.replace(/\.zip$/i, "");
      const count = (usedNames.get(stem) ?? 0) + 1;
      usedNames.set(stem, count);
      const uniqueZipName = count === 1 ? `${stem}.zip` : `${stem}_${count}.zip`;

      outerZip.file(uniqueZipName, single.buffer);

      csvRows.push(
        [
          csvEscape(bundle.patient.employee_name),
          csvEscape(bundle.patient.company),
          csvEscape(bundle.patient.hmo_no),
          csvEscape(bundle.ape?.qc_status ?? "missing"),
          csvEscape(bundle.mer?.qc_status ?? "missing"),
          csvEscape(bundle.xray?.qc_status ?? "missing"),
          csvEscape(uniqueZipName),
          csvEscape(single.includedFiles.join("; ")),
          csvEscape(single.passwordHint),
        ].join(",")
      );
    }

    outerZip.file("RELEASE_MANIFEST.csv", csvRows.join("\n"));

    const buffer = await outerZip.generateAsync({
      type: "nodebuffer",
      compression: "STORE", // Inner ZIPs are already compressed
    });

    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return {
      filename: `${sanitizeFilename(archiveStem)}_PROTECTED_${dateStamp}.zip`,
      buffer,
      patientCount: bundles.length,
      isEncrypted: true,
    };
  }

  // Mode 2: Standard folder layout (optionally encrypting the entire bulk archive with customPassword)
  const flatEntries: Array<{ name: string; bytes: Uint8Array }> = [];

  for (const bundle of bundles) {
    const generated = await generatePatientReportPdfs(bundle);
    const count = (usedNames.get(generated.folderName) ?? 0) + 1;
    usedNames.set(generated.folderName, count);
    const uniqueFolder =
      count === 1 ? generated.folderName : `${generated.folderName}_${count}`;

    for (const f of generated.files) {
      flatEntries.push({ name: `${uniqueFolder}/${f.name}`, bytes: f.bytes });
    }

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
        csvEscape(
          mode === "custom" && passwordOptions?.customPassword?.trim()
            ? "Archive Custom Password"
            : "Unencrypted"
        ),
      ].join(",")
    );
  }

  const manifestBytes = new TextEncoder().encode(csvRows.join("\n"));
  flatEntries.push({ name: "RELEASE_MANIFEST.csv", bytes: manifestBytes });

  const customPw =
    mode === "custom" ? (passwordOptions?.customPassword ?? "").trim() : "";

  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");

  if (customPw) {
    const buffer = await createEncryptedZipBuffer(flatEntries, customPw);
    return {
      filename: `${sanitizeFilename(archiveStem)}_PROTECTED_${dateStamp}.zip`,
      buffer,
      patientCount: bundles.length,
      isEncrypted: true,
    };
  }

  const zip = new JSZip();
  for (const entry of flatEntries) {
    zip.file(entry.name, entry.bytes);
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return {
    filename: `${sanitizeFilename(archiveStem)}_${dateStamp}.zip`,
    buffer,
    patientCount: bundles.length,
    isEncrypted: false,
  };
}
