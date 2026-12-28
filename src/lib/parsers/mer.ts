import type {
  FitnessClass,
  MerExamType,
  PhysicalFindingKey,
  PhysicalFindingsMap,
} from "@/types/database";
import {
  findSheet,
  getMaxPopulatedRow,
  normalizeName,
  readCell,
  readCellRawNumber,
  readSelectedSheets,
  sanitizeInteger,
  sanitizeNameValue,
} from "./utils";

const FINDING_COL_PAIRS: Array<{
  key: PhysicalFindingKey;
  codeCol: string;
  remarkCol: string;
}> = [
  { key: "A", codeCol: "W", remarkCol: "AJ" },
  { key: "B", codeCol: "X", remarkCol: "AK" },
  { key: "C", codeCol: "Y", remarkCol: "AL" },
  { key: "D", codeCol: "Z", remarkCol: "AM" },
  { key: "E", codeCol: "AA", remarkCol: "AN" },
  { key: "F", codeCol: "AB", remarkCol: "AO" },
  { key: "G", codeCol: "AC", remarkCol: "AP" },
  { key: "H", codeCol: "AD", remarkCol: "AQ" },
  { key: "I", codeCol: "AE", remarkCol: "AR" },
  { key: "J", codeCol: "AF", remarkCol: "AS" },
  { key: "K", codeCol: "AG", remarkCol: "AT" },
  { key: "L", codeCol: "AH", remarkCol: "AU" },
  { key: "M", codeCol: "AI", remarkCol: "AV" },
];

const DIAG_COLS = ["BG", "BH", "BI", "BJ", "BK", "BL", "BM"];
const RECO_COLS = ["BN", "BO", "BP", "BQ", "BR", "BS", "BT"];

export interface ParsedMerRow {
  slotIndex: number;
  merType: MerExamType;
  examNo: string | null;
  patientName: string;
  normalizedName: string;
  employeeNo: string | null;
  hmoAccountNo: string | null;
  address: string | null;
  examDate: string | null;
  company: string | null;
  gender: string | null;
  civilStatus: string | null;
  birthDate: string | null;
  age: number | null;
  pastMedicalHistory: string | null;
  presentIllness: string | null;
  familyHistory: string | null;
  personalSocialHistory: string | null;
  lmp: string | null;
  heightCm: number | null;
  weightKg: number | null;
  bmi: number | null;
  pulseRate: number | null;
  bloodPressure: string | null;
  visualAcuityRight: string | null;
  visualAcuityLeft: string | null;
  physicalFindings: PhysicalFindingsMap;
  chestXrayNo: string | null;
  chestXrayImpression: string | null;
  labCbc: string | null;
  labUrinalysis: string | null;
  labFecalysis: string | null;
  labEcg: string | null;
  labPapSmear: string | null;
  labPregnancyTest: string | null;
  labHbsag: string | null;
  labDrugTest: string | null;
  labAdditional1Label: string | null;
  labAdditional1Result: string | null;
  labAdditional2Label: string | null;
  labAdditional2Result: string | null;
  diagnoses: string[];
  recommendations: string[];
  fitnessClass: FitnessClass | null;
  includeCovidDisclaimer: boolean;
}

export interface MerParseResult {
  detectedType: MerExamType;
  metadata: {
    company: string | null;
    examDate: string | null;
    medicalExaminer: string | null;
  };
  rows: ParsedMerRow[];
  skippedBlankSlots: number;
  warnings: string[];
}

function parseFindingStatus(raw: string | null): 1 | 2 | 3 | null {
  if (!raw) return null;
  const n = Number(raw);
  if (n === 1 || n === 2 || n === 3) return n;
  const u = raw.toUpperCase();
  if (u === "N" || u === "(N)" || u === "NORMAL") return 1;
  if (u === "P" || u === "(P)" || u === "POSITIVE") return 2;
  if (u === "REFUSED") return 3;
  return null;
}

function inferFitnessClass(
  merType: MerExamType,
  diagnoses: string[],
  recommendations: string[]
): FitnessClass | null {
  if (merType !== "PEME") return null;
  const combined = [...diagnoses, ...recommendations].join(" ").toUpperCase();
  if (combined.includes("CLASS C") || combined.includes("UNFIT")) return "CLASS_C";
  if (combined.includes("PENDING") || combined.includes("INCOMPLETE")) return "PENDING";
  if (combined.includes("CLASS B")) return "CLASS_B";
  if (
    combined.includes("CLASS A") ||
    combined.includes("ESSENTIALLY NORMAL") ||
    combined.includes("PHYSICALLY FIT")
  ) {
    return "CLASS_A";
  }
  return "PENDING";
}

export function parseMerWorkbook(
  data: Buffer | Uint8Array | ArrayBuffer,
  forcedType?: MerExamType
): MerParseResult {
  const { workbook, foundSheets } = readSelectedSheets(data, ["MER Database"]);
  const ws =
    findSheet(workbook, "MER Database") ??
    (foundSheets[0] ? workbook.Sheets[foundSheets[0]] : undefined);
  const warnings: string[] = [];

  if (!ws) {
    throw new Error(
      'Could not locate the "MER Database" sheet in the uploaded MER workbook.'
    );
  }

  // Detect APE vs PEME from Row 8 lab columns BD / BE / BF
  const colBDHeader = (readCell(ws, "BD", 8) ?? "").toUpperCase();
  const colBEHeader = (readCell(ws, "BE", 8) ?? "").toUpperCase();
  const colBFHeader = (readCell(ws, "BF", 8) ?? "").toUpperCase();
  const isPemeHeaders =
    colBDHeader.includes("PREGNANCY") ||
    colBEHeader.includes("HBSAG") ||
    colBFHeader.includes("DRUG");

  const detectedType: MerExamType = forcedType ?? (isPemeHeaders ? "PEME" : "APE");

  const company = readCell(ws, "C", 3);
  const defaultExamDate = readCell(ws, "C", 4);
  const medicalExaminer = readCell(ws, "C", 5);

  const rows: ParsedMerRow[] = [];
  let skippedBlankSlots = 0;

  // MER Database normally starts at row 10; scan up to actual populated end row (supports 151-271 & 500+ continuations)
  const maxRow = getMaxPopulatedRow(ws, 509, 5000);
  for (let r = 10; r <= maxRow; r++) {
    const idx = r - 10;
    const patientName = sanitizeNameValue(readCell(ws, "B", r));
    if (!patientName) {
      if (readCell(ws, "A", r) !== null) skippedBlankSlots++;
      continue;
    }

    const heightCm = readCellRawNumber(ws, "P", r);
    const weightKg = readCellRawNumber(ws, "Q", r);
    let bmi = readCellRawNumber(ws, "R", r);
    if (bmi === null && heightCm && weightKg && heightCm > 0) {
      const meters = heightCm / 100;
      bmi = Math.round((weightKg / (meters * meters)) * 10) / 10;
    }

    const physicalFindings = {} as PhysicalFindingsMap;
    for (const { key, codeCol, remarkCol } of FINDING_COL_PAIRS) {
      physicalFindings[key] = {
        status: parseFindingStatus(readCell(ws, codeCol, r)),
        remarks: readCell(ws, remarkCol, r),
      };
    }

    const diagnoses: string[] = [];
    for (const col of DIAG_COLS) {
      const val = readCell(ws, col, r);
      if (val) diagnoses.push(val);
    }

    const recommendations: string[] = [];
    for (const col of RECO_COLS) {
      const val = readCell(ws, col, r);
      if (val) recommendations.push(val);
    }

    rows.push({
      slotIndex: idx + 1,
      merType: detectedType,
      examNo: readCell(ws, "A", r),
      patientName,
      normalizedName: normalizeName(patientName),
      employeeNo: readCell(ws, "C", r),
      hmoAccountNo: readCell(ws, "D", r),
      address: readCell(ws, "E", r),
      examDate: readCell(ws, "F", r) ?? defaultExamDate,
      company,
      gender: readCell(ws, "G", r),
      civilStatus: readCell(ws, "H", r),
      birthDate: readCell(ws, "I", r),
      age: sanitizeInteger(readCell(ws, "J", r)),
      pastMedicalHistory: readCell(ws, "K", r) ?? "Unremarkable",
      presentIllness: readCell(ws, "L", r) ?? "Unremarkable",
      familyHistory: readCell(ws, "M", r) ?? "Unremarkable",
      personalSocialHistory: readCell(ws, "N", r) ?? "Unremarkable",
      lmp: readCell(ws, "O", r),
      heightCm,
      weightKg,
      bmi,
      pulseRate: sanitizeInteger(readCell(ws, "S", r)) ?? 80,
      bloodPressure: readCell(ws, "T", r) ?? "120/80",
      visualAcuityRight: readCell(ws, "U", r) ?? "20/20",
      visualAcuityLeft: readCell(ws, "V", r) ?? "20/20",
      physicalFindings,
      chestXrayNo: readCell(ws, "AW", r),
      chestXrayImpression: readCell(ws, "AX", r) ?? "Normal",
      labCbc: readCell(ws, "AY", r) ?? "Normal",
      labUrinalysis: readCell(ws, "BA", r) ?? "Normal",
      labFecalysis: readCell(ws, "BB", r),
      labEcg: readCell(ws, "BC", r),
      labPapSmear: detectedType === "APE" ? readCell(ws, "BD", r) : null,
      labPregnancyTest: detectedType === "PEME" ? readCell(ws, "BD", r) : null,
      labHbsag: detectedType === "PEME" ? readCell(ws, "BE", r) : null,
      labDrugTest: detectedType === "PEME" ? readCell(ws, "BF", r) : null,
      labAdditional1Label: detectedType === "APE" ? readCell(ws, "BE", 8) : null,
      labAdditional1Result: detectedType === "APE" ? readCell(ws, "BE", r) : null,
      labAdditional2Label: detectedType === "APE" ? readCell(ws, "BF", 8) : null,
      labAdditional2Result: detectedType === "APE" ? readCell(ws, "BF", r) : null,
      diagnoses: diagnoses.length > 0 ? diagnoses : ["Essentially Normal"],
      recommendations:
        recommendations.length > 0 ? recommendations : ["Physically Fit."],
      fitnessClass: inferFitnessClass(detectedType, diagnoses, recommendations),
      includeCovidDisclaimer: detectedType === "PEME",
    });
  }

  if (rows.length === 0) {
    warnings.push(
      `No populated patient rows were found in MER Database (${detectedType}); 500 blank template slots with pre-filled normal defaults were safely skipped.`
    );
  }

  return {
    detectedType,
    metadata: { company, examDate: defaultExamDate, medicalExaminer },
    rows,
    skippedBlankSlots,
    warnings,
  };
}
