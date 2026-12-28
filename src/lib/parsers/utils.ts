import * as XLSX from "xlsx";

const EXCEL_ERROR_REGEX = /^#(VALUE|DIV\/0|REF|NAME\?|N\/A|NUM|NULL|GETTING_DATA)!?$/i;

export function sanitizeCellValue(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return String(raw);
  }
  if (typeof raw === "boolean") {
    return raw ? "TRUE" : "FALSE";
  }
  const str = String(raw)
    .replace(/\u00A0/g, " ")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!str) return null;
  if (EXCEL_ERROR_REGEX.test(str)) return null;
  return str;
}

export function sanitizeNumber(raw: unknown): number | null {
  const s = sanitizeCellValue(raw);
  if (s === null) return null;
  const cleaned = s.replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function sanitizeInteger(raw: unknown): number | null {
  const n = sanitizeNumber(raw);
  if (n === null) return null;
  return Math.round(n);
}

/**
 * Strips Excel errors, whitespace-only values, and formula zero placeholders ("0") for text fields.
 */
export function sanitizeNameValue(raw: unknown): string | null {
  const s = sanitizeCellValue(raw);
  if (!s || s === "0" || s === "-" || s === "N/A") return null;
  return s.replace(/\s+/g, " ");
}

/**
 * Normalizes a person's name for deterministic matching:
 * uppercases, strips diacritics (Ñ -> N), strips punctuation, collapses whitespace.
 */
export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Token-sorted name key (ignores single-letter middle initials) for order-insensitive fallback matching.
 */
export function normalizeNameTokenKey(name: string): string {
  const tokens = normalizeName(name)
    .split(" ")
    .filter((t) => t.length > 1);
  return tokens.sort().join(" ");
}

/**
 * Produces a filesystem-safe ZIP/PDF stem from a patient's name, e.g. JAVIER_JOHN_CEASAR_V
 */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "PATIENT_REPORT";
}

export function readCell(ws: XLSX.WorkSheet | undefined, col: string, row1Based: number): string | null {
  if (!ws) return null;
  const cell = ws[`${col}${row1Based}`] as XLSX.CellObject | undefined;
  if (!cell) return null;
  if (cell.t === "e") return null; // Excel error cell (#VALUE!, #DIV/0!, etc.)
  // Prefer formatted display text if not an error; fallback to raw value
  if (cell.w !== undefined && cell.w !== null) {
    const cleanedW = sanitizeCellValue(cell.w);
    if (cleanedW !== null) return cleanedW;
  }
  return sanitizeCellValue(cell.v);
}

export function readCellRawNumber(
  ws: XLSX.WorkSheet | undefined,
  col: string,
  row1Based: number
): number | null {
  if (!ws) return null;
  const cell = ws[`${col}${row1Based}`] as XLSX.CellObject | undefined;
  if (!cell || cell.t === "e") return null;
  if (typeof cell.v === "number" && Number.isFinite(cell.v)) return cell.v;
  return sanitizeNumber(cell.w ?? cell.v);
}

/**
 * Builds a sparse map of populated rows directly from worksheet keys.
 * Prevents iterating through 1,048,575 trailing blank formatted rows.
 */
export function buildSparseRowMap(
  ws: XLSX.WorkSheet
): Map<number, Record<string, string | null>> {
  const rowMap = new Map<number, Record<string, string | null>>();
  for (const key of Object.keys(ws)) {
    if (key.startsWith("!")) continue;
    const cell = ws[key] as XLSX.CellObject | undefined;
    if (!cell || cell.t === "e") continue;
    const val = sanitizeCellValue(cell.w !== undefined ? cell.w : cell.v);
    if (val === null) continue;
    const decoded = XLSX.utils.decode_cell(key);
    const row1 = decoded.r + 1;
    const colLetter = XLSX.utils.encode_col(decoded.c);
    let rowObj = rowMap.get(row1);
    if (!rowObj) {
      rowObj = {};
      rowMap.set(row1, rowObj);
    }
    rowObj[colLetter] = val;
  }
  return rowMap;
}

export function findSheet(
  workbook: XLSX.WorkBook,
  wantedName: string
): XLSX.WorkSheet | undefined {
  if (workbook.Sheets[wantedName]) return workbook.Sheets[wantedName];
  const target = wantedName.trim().toLowerCase();
  const matchKey = workbook.SheetNames.find(
    (s) => s.trim().toLowerCase() === target
  );
  return matchKey ? workbook.Sheets[matchKey] : undefined;
}

/**
 * Computes the highest populated 1-based row number from sparse worksheet keys,
 * avoiding 1,048,575 trailing blank formatted rows while still supporting continuation
 * workbooks that exceed 500 slots.
 */
export function getMaxPopulatedRow(
  ws: XLSX.WorkSheet | undefined,
  minEndRow = 509,
  hardCap = 5000
): number {
  if (!ws) return minEndRow;
  let maxRow = minEndRow;
  for (const key of Object.keys(ws)) {
    if (key.startsWith("!")) continue;
    const cell = ws[key] as XLSX.CellObject | undefined;
    if (!cell || cell.t === "e") continue;
    if (cell.v === undefined && cell.w === undefined) continue;
    const decoded = XLSX.utils.decode_cell(key);
    const row1 = decoded.r + 1;
    if (row1 <= hardCap && row1 > maxRow) {
      maxRow = row1;
    }
  }
  return maxRow;
}

/**
 * Reads only the specified sheets from an Excel ArrayBuffer / Buffer so 500-sheet .xls files parse fast.
 */
export function readSelectedSheets(
  data: Buffer | Uint8Array | ArrayBuffer,
  wantedSheets: string[]
): { workbook: XLSX.WorkBook; foundSheets: string[]; allSheetNames: string[] } {
  const buf = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const meta = XLSX.read(buf, { type: "array", bookSheets: true });
  const allSheetNames = meta.SheetNames || [];
  const foundSheets: string[] = [];

  for (const wanted of wantedSheets) {
    const exact = allSheetNames.find((s) => s === wanted);
    if (exact) {
      foundSheets.push(exact);
    } else {
      const fuzzy = allSheetNames.find(
        (s) => s.trim().toLowerCase() === wanted.trim().toLowerCase()
      );
      if (fuzzy && !foundSheets.includes(fuzzy)) {
        foundSheets.push(fuzzy);
      }
    }
  }

  const sheetsToRead = foundSheets.length > 0 ? foundSheets : allSheetNames.slice(0, 1);
  const workbook = XLSX.read(buf, {
    type: "array",
    sheets: sheetsToRead,
    cellText: true,
    cellDates: false,
  });

  return { workbook, foundSheets: sheetsToRead, allSheetNames };
}

export function chunkArray<T>(items: T[], chunkSize = 150): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export interface MatchablePatient {
  id: string;
  employee_name: string;
  normalized_name: string;
  hmo_no: string | null;
  employee_no: string | null;
  id_no: string | null;
  row_no: number | null;
}

export interface MatchResult {
  patientId: string | null;
  matchedName: string | null;
  confidence: "exact_hmo" | "exact_id" | "exact_name" | "fuzzy_name" | "unmatched";
}

export function buildPatientMatcher(patients: MatchablePatient[]) {
  const byHmo = new Map<string, MatchablePatient>();
  const byEmpNo = new Map<string, MatchablePatient>();
  const byNormName = new Map<string, MatchablePatient>();
  const byTokenKey = new Map<string, MatchablePatient>();

  for (const p of patients) {
    if (p.hmo_no) {
      const hmoKey = p.hmo_no.replace(/\s+/g, "").toUpperCase();
      if (hmoKey && !byHmo.has(hmoKey)) byHmo.set(hmoKey, p);
    }
    if (p.employee_no) {
      const empKey = p.employee_no.replace(/\s+/g, "").toUpperCase();
      if (empKey && !byEmpNo.has(empKey)) byEmpNo.set(empKey, p);
    }
    if (p.id_no) {
      const idKey = p.id_no.replace(/\s+/g, "").toUpperCase();
      if (idKey && !byEmpNo.has(idKey)) byEmpNo.set(idKey, p);
    }
    const norm = p.normalized_name || normalizeName(p.employee_name);
    if (norm && !byNormName.has(norm)) byNormName.set(norm, p);
    const tok = normalizeNameTokenKey(p.employee_name);
    if (tok && !byTokenKey.has(tok)) byTokenKey.set(tok, p);
  }

  return function match(candidate: {
    name?: string | null;
    hmoNo?: string | null;
    employeeNo?: string | null;
  }): MatchResult {
    // 1. Exact HMO match
    if (candidate.hmoNo) {
      const key = candidate.hmoNo.replace(/\s+/g, "").toUpperCase();
      const hit = byHmo.get(key);
      if (hit) {
        return {
          patientId: hit.id,
          matchedName: hit.employee_name,
          confidence: "exact_hmo",
        };
      }
    }

    // 2. Exact Employee/ID No match
    if (candidate.employeeNo) {
      const key = candidate.employeeNo.replace(/\s+/g, "").toUpperCase();
      const hit = byEmpNo.get(key);
      if (hit) {
        return {
          patientId: hit.id,
          matchedName: hit.employee_name,
          confidence: "exact_id",
        };
      }
    }

    // 3. Exact normalized name match
    if (candidate.name) {
      const norm = normalizeName(candidate.name);
      const hit = byNormName.get(norm);
      if (hit) {
        return {
          patientId: hit.id,
          matchedName: hit.employee_name,
          confidence: "exact_name",
        };
      }

      // 4. Token-sorted fuzzy name match (handles Last, First vs First Last & middle initials)
      const tok = normalizeNameTokenKey(candidate.name);
      const tokHit = byTokenKey.get(tok);
      if (tokHit) {
        return {
          patientId: tokHit.id,
          matchedName: tokHit.employee_name,
          confidence: "fuzzy_name",
        };
      }
    }

    return {
      patientId: null,
      matchedName: null,
      confidence: "unmatched",
    };
  };
}
