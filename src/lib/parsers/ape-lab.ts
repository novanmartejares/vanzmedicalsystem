import type { ChemistryItem } from "@/types/database";
import {
  findSheet,
  getMaxPopulatedRow,
  normalizeName,
  readCell,
  readCellRawNumber,
  readSelectedSheets,
  sanitizeCellValue,
  sanitizeNameValue,
} from "./utils";

export interface ParsedApeLabRow {
  slotIndex: number;
  patientName: string;
  normalizedName: string;
  patientNo: string | null;
  hmoNo: string | null;
  idNo: string | null;
  examDate: string | null;
  requestedBy: string | null;
  // Hematology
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
  // Urinalysis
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
  // Fecalysis
  fecal_color: string | null;
  fecal_consistency: string | null;
  fecal_rbc: string | null;
  fecal_pus_cells: string | null;
  fecal_ova_parasites: string | null;
  chemistry_results: ChemistryItem[];
}

export interface ApeLabParseResult {
  metadata: {
    examDate: string | null;
    clinicOrCompany: string | null;
  };
  rows: ParsedApeLabRow[];
  skippedBlankSlots: number;
  warnings: string[];
}

function resolveComputedOrDiv(
  ws: Parameters<typeof readCell>[0],
  computedCol: string,
  rawCol: string,
  row: number,
  transform: (raw: number) => string
): string | null {
  const computed = readCell(ws, computedCol, row);
  if (computed !== null) return computed;
  const rawNum = readCellRawNumber(ws, rawCol, row);
  if (rawNum !== null) return transform(rawNum);
  return readCell(ws, rawCol, row);
}

export function parseApeLabWorkbook(
  data: Buffer | Uint8Array | ArrayBuffer
): ApeLabParseResult {
  const { workbook } = readSelectedSheets(data, [
    "LOG IN",
    "MASTERLIST",
    "CBC",
    "FECALYSIS",
    "URINALYSIS",
  ]);

  const wsLogin = findSheet(workbook, "LOG IN");
  const wsMaster = findSheet(workbook, "MASTERLIST");
  const wsCbc = findSheet(workbook, "CBC");
  const wsUrine = findSheet(workbook, "URINALYSIS");
  const wsFecal = findSheet(workbook, "FECALYSIS");

  const warnings: string[] = [];

  if (!wsMaster) {
    throw new Error(
      "Could not find the MASTERLIST sheet in the uploaded APE Lab workbook."
    );
  }

  const examDate = readCell(wsLogin, "D", 7);
  const clinicOrCompany = readCell(wsLogin, "D", 9);

  const rows: ParsedApeLabRow[] = [];
  let skippedBlankSlots = 0;

  // MASTERLIST rows 10..maxRow align with CBC rows 7+(r-10), URINALYSIS & FECALYSIS rows r
  const maxMasterRow = getMaxPopulatedRow(wsMaster, 509, 5000);
  for (let masterRow = 10; masterRow <= maxMasterRow; masterRow++) {
    const idx = masterRow - 10;
    const cbcRow = 7 + idx;
    const urineRow = masterRow;
    const fecalRow = masterRow;

    const patientName =
      sanitizeNameValue(readCell(wsMaster, "B", masterRow)) ??
      sanitizeNameValue(readCell(wsMaster, "F", masterRow));

    if (!patientName) {
      skippedBlankSlots++;
      continue;
    }

    const patientNo =
      sanitizeCellValue(readCell(wsMaster, "C", masterRow)) ??
      sanitizeCellValue(readCell(wsMaster, "A", masterRow));
    const hmoNo = sanitizeCellValue(readCell(wsMaster, "D", masterRow));
    const idNo = sanitizeCellValue(readCell(wsMaster, "E", masterRow));

    // CBC computed columns: E=D/100 (HCT), G=F/10 (WBC), I=H/100 (RBC), K=100-J (LYM)
    const hemoglobin = readCell(wsCbc, "C", cbcRow);
    const hematocrit = resolveComputedOrDiv(wsCbc, "E", "D", cbcRow, (n) =>
      (n / 100).toFixed(2)
    );
    const wbc = resolveComputedOrDiv(wsCbc, "G", "F", cbcRow, (n) =>
      (n / 10).toFixed(1)
    );
    const rbc = resolveComputedOrDiv(wsCbc, "I", "H", cbcRow, (n) =>
      (n / 100).toFixed(2)
    );
    const neutrophils = readCell(wsCbc, "J", cbcRow);
    let lymphocytes = readCell(wsCbc, "K", cbcRow);
    if (lymphocytes === null && neutrophils !== null) {
      const neuNum = Number(neutrophils);
      if (Number.isFinite(neuNum) && neuNum >= 0 && neuNum <= 100) {
        lymphocytes = String(Math.round(100 - neuNum));
      }
    }

    // Urinalysis specific gravity: E = D/1000 + 1
    const urineSpecificGravity = resolveComputedOrDiv(
      wsUrine,
      "E",
      "D",
      urineRow,
      (n) => (n / 1000 + 1).toFixed(3)
    );

    rows.push({
      slotIndex: idx + 1,
      patientName,
      normalizedName: normalizeName(patientName),
      patientNo,
      hmoNo,
      idNo,
      examDate,
      requestedBy: clinicOrCompany,
      hemoglobin,
      hematocrit,
      wbc,
      rbc,
      neutrophils,
      lymphocytes,
      eosinophils: readCell(wsCbc, "L", cbcRow),
      monocytes: readCell(wsCbc, "M", cbcRow),
      stabs: null,
      basophils: null,
      platelet_count: readCell(wsCbc, "N", cbcRow),
      blood_type: readCell(wsCbc, "O", cbcRow),
      rh_type: readCell(wsCbc, "P", cbcRow),
      esr: readCell(wsCbc, "Q", cbcRow),
      urine_color: readCell(wsUrine, "B", urineRow),
      urine_turbidity: readCell(wsUrine, "C", urineRow),
      urine_specific_gravity: urineSpecificGravity,
      urine_reaction: readCell(wsUrine, "F", urineRow),
      urine_protein: readCell(wsUrine, "G", urineRow),
      urine_sugar: readCell(wsUrine, "H", urineRow),
      urine_rbc: readCell(wsUrine, "I", urineRow),
      urine_wbc: readCell(wsUrine, "J", urineRow),
      urine_amorphous: readCell(wsUrine, "K", urineRow),
      urine_epithelial_cells: readCell(wsUrine, "L", urineRow),
      urine_bacteria: readCell(wsUrine, "M", urineRow),
      urine_uric_acid: readCell(wsUrine, "N", urineRow),
      urine_mucus_thread: readCell(wsUrine, "O", urineRow),
      urine_calcium_oxalate: readCell(wsUrine, "P", urineRow),
      urine_yeast_cells: readCell(wsUrine, "Q", urineRow),
      fecal_color: readCell(wsFecal, "C", fecalRow),
      fecal_consistency: readCell(wsFecal, "D", fecalRow),
      fecal_rbc: readCell(wsFecal, "E", fecalRow),
      fecal_pus_cells: readCell(wsFecal, "F", fecalRow),
      fecal_ova_parasites: readCell(wsFecal, "G", fecalRow),
      chemistry_results: [],
    });
  }

  if (rows.length === 0) {
    warnings.push(
      "No populated patient rows were found in MASTERLIST (blank template slots 1-500 were safely ignored)."
    );
  }

  return {
    metadata: { examDate, clinicOrCompany },
    rows,
    skippedBlankSlots,
    warnings,
  };
}
