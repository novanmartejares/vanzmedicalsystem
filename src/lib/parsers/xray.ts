import {
  findSheet,
  getMaxPopulatedRow,
  normalizeName,
  readCell,
  readSelectedSheets,
  sanitizeInteger,
  sanitizeNameValue,
} from "./utils";

export const DEFAULT_CHEST_PA_FINDINGS: Record<
  number,
  { findings: string; defaultImpression: string }
> = {
  1: {
    findings: [
      "No abnormal opacity seen in the visualized lung fields.",
      "Heart is not enlarged.",
      "Pulmonary vascularity is within normal limits.",
      "Visualized sulci and hemidiaphragm are unremarkable.",
      "The visualized osseous structures appear intact.",
    ].join("\n"),
    defaultImpression: "Unremarkable radiographic chest findings",
  },
  2: {
    findings: "Suspicious densities noted.\nSuggested Apico-Lordotic view.",
    defaultImpression: "Suspicious densities; Suggested Apico-Lordotic view",
  },
  3: {
    findings: "Mild dextroscoliosis thoracic spine.\nOtherwise normal chest.",
    defaultImpression: "Mild dextroscoliosis, thoracic spine; Otherwise normal chest",
  },
  4: {
    findings: [
      "There are fibrotic densities.",
      "The heart is not enlarged.",
      "The aorta is calcified.",
      "Diaphragm and bony thorax are unremarkable.",
    ].join("\n"),
    defaultImpression: "Fibrotic densities; Calcified aorta",
  },
  5: {
    findings: "Prominent aorta.\nOtherwise normal chest.",
    defaultImpression: "Prominent aorta; Otherwise normal chest",
  },
  6: {
    findings: "Atheromatous aorta.\nOtherwise normal chest.",
    defaultImpression: "Atheromatous aorta; Otherwise normal chest",
  },
};

export const DEFAULT_CHEST_PA_SITES: Record<number, string> = {
  1: "",
  2: "Right Upper Lobe",
  3: "Left Upper Lobe",
  4: "Right Apex",
  5: "Left Apex",
  6: "Both Apices",
  7: "Right Middle Lobe",
  8: "Left Middle Lobe",
};

export interface ParsedXrayRow {
  slotIndex: number;
  xrayNo: string | null;
  patientName: string;
  normalizedName: string;
  age: number | null;
  gender: string | null;
  idNo: string | null;
  hmoNo: string | null;
  examDate: string | null;
  company: string | null;
  examinationType: string;
  findingCode: number | null;
  siteCode: number | null;
  siteLabel: string | null;
  findings: string;
  impression: string;
}

export interface XrayParseResult {
  metadata: {
    examDate: string | null;
    company: string | null;
  };
  rows: ParsedXrayRow[];
  skippedBlankSlots: number;
  warnings: string[];
}

export function parseXrayWorkbook(
  data: Buffer | Uint8Array | ArrayBuffer
): XrayParseResult {
  const { workbook } = readSelectedSheets(data, [
    "LOG IN",
    "MASTERLIST",
    "CHEST PA",
  ]);

  const wsLogin = findSheet(workbook, "LOG IN");
  const wsMaster = findSheet(workbook, "MASTERLIST");
  const wsChestPa = findSheet(workbook, "CHEST PA");

  const warnings: string[] = [];

  if (!wsMaster) {
    throw new Error(
      "Could not locate the MASTERLIST sheet in the uploaded Chest X-Ray workbook."
    );
  }

  const examDate = readCell(wsLogin, "D", 7);
  const company = readCell(wsLogin, "D", 9);

  // Build site map from CHEST PA sheet if present (rows 26-40)
  const siteMap: Record<number, string> = { ...DEFAULT_CHEST_PA_SITES };
  if (wsChestPa) {
    for (let r = 25; r <= 45; r++) {
      const code = sanitizeInteger(readCell(wsChestPa, "A", r));
      const label = readCell(wsChestPa, "B", r);
      if (code && label) {
        siteMap[code] = label;
      }
    }
  }

  const rows: ParsedXrayRow[] = [];
  let skippedBlankSlots = 0;

  const maxRow = getMaxPopulatedRow(wsMaster, 509, 5000);
  for (let r = 10; r <= maxRow; r++) {
    const idx = r - 10;
    const patientName = sanitizeNameValue(readCell(wsMaster, "D", r));
    if (!patientName) {
      // Only count as skipped slot if template row marker exists
      if (readCell(wsMaster, "B", r) !== null || readCell(wsMaster, "C", r) !== null) {
        skippedBlankSlots++;
      }
      continue;
    }

    const findingCode = sanitizeInteger(readCell(wsMaster, "G", r)) ?? 1;
    const siteCode = sanitizeInteger(readCell(wsMaster, "H", r));
    const siteLabel = siteCode && siteMap[siteCode] ? siteMap[siteCode] : null;
    const preset = DEFAULT_CHEST_PA_FINDINGS[findingCode] ?? DEFAULT_CHEST_PA_FINDINGS[1];

    const findingsText = siteLabel
      ? `${preset.findings}\nSite: ${siteLabel}`
      : preset.findings;

    const rawImpression = readCell(wsMaster, "I", r);
    const impression = rawImpression || preset.defaultImpression;

    rows.push({
      slotIndex: idx + 1,
      xrayNo: readCell(wsMaster, "C", r) ?? readCell(wsMaster, "B", r),
      patientName,
      normalizedName: normalizeName(patientName),
      age: sanitizeInteger(readCell(wsMaster, "E", r)),
      gender: readCell(wsMaster, "F", r),
      idNo: readCell(wsMaster, "J", r),
      hmoNo: readCell(wsMaster, "K", r),
      examDate,
      company,
      examinationType: "CHEST PA",
      findingCode,
      siteCode,
      siteLabel,
      findings: findingsText,
      impression,
    });
  }

  if (rows.length === 0) {
    warnings.push(
      "No populated patient rows were found in MASTERLIST (blank template rows with default normal impressions were safely ignored)."
    );
  }

  return {
    metadata: { examDate, company },
    rows,
    skippedBlankSlots,
    warnings,
  };
}
