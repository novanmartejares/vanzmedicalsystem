import {
  buildSparseRowMap,
  normalizeName,
  readSelectedSheets,
  sanitizeCellValue,
  sanitizeInteger,
  sanitizeNameValue,
} from "./utils";

export interface ParsedComplianceMetadata {
  companyName: string;
  companyEmail: string | null;
  examPeriod: string | null;
}

export interface ParsedCompliancePatient {
  rowNo: number | null;
  employeeName: string;
  normalizedName: string;
  company: string | null;
  age: number | null;
  gender: string | null;
  hmoNo: string | null;
  examDate: string | null;
  packageTests: string | null;
  additionalTests: string | null;
  complianceStatus: string;
  remarks: string | null;
}

export interface ComplianceParseResult {
  metadata: ParsedComplianceMetadata;
  patients: ParsedCompliancePatient[];
  skippedRows: number;
  warnings: string[];
}

function extractLabeledValue(raw: string | null | undefined, prefix: string): string | null {
  if (!raw) return null;
  const regex = new RegExp(`^${prefix}\\s*:?\\s*`, "i");
  const stripped = raw.replace(regex, "").trim();
  return stripped || null;
}

function normalizeGender(val: string | null): string | null {
  if (!val) return null;
  const u = val.trim().toUpperCase();
  if (u === "M" || u === "MALE") return "Male";
  if (u === "F" || u === "FEMALE") return "Female";
  return val.trim();
}

export function parseComplianceWorkbook(
  data: Buffer | Uint8Array | ArrayBuffer,
  fallbackCompanyName = "Imported Compliance Batch"
): ComplianceParseResult {
  const { workbook, foundSheets } = readSelectedSheets(data, ["COMPLIANCE"]);
  const sheetName = foundSheets[0];
  const ws = workbook.Sheets[sheetName];
  const warnings: string[] = [];

  if (!ws) {
    throw new Error("Could not locate the COMPLIANCE worksheet in the uploaded workbook.");
  }

  const rowMap = buildSparseRowMap(ws);
  const populatedRowNums = [...rowMap.keys()].sort((a, b) => a - b);

  // Extract metadata from row 2 (or scan top 5 rows for COMPANY: / EMAIL: / DATE:)
  let companyName = fallbackCompanyName;
  let companyEmail: string | null = null;
  let examPeriod: string | null = null;
  let headerRow = 3;

  for (const r of populatedRowNums) {
    if (r > 10) break;
    const row = rowMap.get(r) ?? {};
    const values = Object.values(row).filter(Boolean) as string[];

    for (const v of values) {
      if (/^COMPANY\s*:/i.test(v)) {
        const extracted = extractLabeledValue(v, "COMPANY");
        if (extracted) companyName = extracted;
      } else if (/^EMAIL\s*:/i.test(v)) {
        companyEmail = extractLabeledValue(v, "EMAIL");
      } else if (/^DATE\s*:/i.test(v)) {
        examPeriod = extractLabeledValue(v, "DATE");
      }
    }

    // Detect header row containing EMPLOYEE NAME
    if (row["B"] && /EMPLOYEE\s*NAME/i.test(row["B"])) {
      headerRow = r;
    }
  }

  const patients: ParsedCompliancePatient[] = [];
  const seenKeys = new Set<string>();
  let skippedRows = 0;
  let consecutiveEmpty = 0;
  const maxPopulatedRow = populatedRowNums.length > 0 ? populatedRowNums[populatedRowNums.length - 1] : headerRow;

  for (let r = headerRow + 1; r <= maxPopulatedRow; r++) {
    const row = rowMap.get(r);
    if (!row) {
      consecutiveEmpty++;
      if (consecutiveEmpty >= 50) break;
      continue;
    }

    const employeeName = sanitizeNameValue(row["B"]);
    if (!employeeName) {
      // Stray row without employee name (e.g., orphan serial number)
      const hasOtherData = Object.values(row).some((v) => v !== null);
      if (hasOtherData) skippedRows++;
      consecutiveEmpty++;
      if (consecutiveEmpty >= 50) break;
      continue;
    }

    consecutiveEmpty = 0;
    const normalizedName = normalizeName(employeeName);
    const hmoNo = sanitizeCellValue(row["F"]);
    const dedupeKey = `${normalizedName}::${hmoNo ?? ""}`;

    if (seenKeys.has(dedupeKey)) {
      warnings.push(`Row ${r}: duplicate entry for "${employeeName}" (${hmoNo ?? "no HMO"}) — latest row kept.`);
      const idx = patients.findIndex(
        (p) => `${p.normalizedName}::${p.hmoNo ?? ""}` === dedupeKey
      );
      if (idx !== -1) patients.splice(idx, 1);
    }
    seenKeys.add(dedupeKey);

    patients.push({
      rowNo: sanitizeInteger(row["A"]),
      employeeName,
      normalizedName,
      company: sanitizeCellValue(row["C"]) ?? companyName,
      age: sanitizeInteger(row["D"]),
      gender: normalizeGender(sanitizeCellValue(row["E"])),
      hmoNo,
      examDate: sanitizeCellValue(row["G"]),
      packageTests: sanitizeCellValue(row["H"]),
      additionalTests: sanitizeCellValue(row["I"]),
      complianceStatus: (sanitizeCellValue(row["J"]) ?? "PENDING").toUpperCase(),
      remarks: sanitizeCellValue(row["K"]),
    });
  }

  return {
    metadata: {
      companyName,
      companyEmail,
      examPeriod,
    },
    patients,
    skippedRows,
    warnings,
  };
}
