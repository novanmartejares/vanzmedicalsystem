import { PDFDocument } from "pdf-lib";
import {
  PHYSICAL_EXAM_LABELS,
  type ClinicSettings,
  type MerResult,
  type Patient,
  type PhysicalFindingKey,
} from "@/types/database";
import {
  A4_HEIGHT,
  A4_WIDTH,
  COLORS,
  MARGIN_X,
  drawClinicHeader,
  drawFooterWatermark,
  drawSignatureBlock,
  embedStandardFonts,
  safeText,
  truncateToWidth,
  wrapText,
  type SignatoryRenderData,
} from "./helpers";

export interface MerPdfInput {
  clinic: Pick<
    ClinicSettings,
    | "clinic_name"
    | "clinic_address"
    | "clinic_contact"
    | "clinic_email"
    | "default_peme_disclaimer"
  >;
  logoBytes?: Uint8Array | Buffer | null;
  patient: Pick<
    Patient,
    | "employee_name"
    | "company"
    | "age"
    | "gender"
    | "hmo_no"
    | "employee_no"
    | "address"
    | "civil_status"
    | "birth_date"
    | "exam_date"
  >;
  mer: MerResult;
  examiner: SignatoryRenderData;
}

const FINDING_KEYS: PhysicalFindingKey[] = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
];

const FITNESS_LEGEND: Array<{ code: string; label: string }> = [
  { code: "CLASS_A", label: "CLASS A - PHYSICALLY FIT FOR ANY WORK" },
  { code: "CLASS_B", label: "CLASS B - PHYSICALLY FIT BUT WITH MINOR AILMENT(S)" },
  {
    code: "CLASS_C",
    label:
      "CLASS C - UNFIT BUT UPGRADABLE TO CLASS B AFTER APPROPRIATE CLEARANCE / TREATMENT",
  },
  {
    code: "PENDING",
    label: "PENDING - INCOMPLETE LABS OR PHYSICAL EXAM OR SUBJECT FOR ADDITIONAL TEST",
  },
];

export async function generateMerPdf(input: MerPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const fonts = await embedStandardFonts(doc);
  const contentWidth = A4_WIDTH - MARGIN_X * 2;
  const { mer, patient } = input;

  const subtitle =
    mer.mer_type === "PEME"
      ? "Pre-Employment Medical Examination (PEME)"
      : "Annual Physical Examination (APE)";

  let y = await drawClinicHeader(
    page,
    doc,
    fonts,
    input.clinic,
    "MEDICAL EXAMINATION REPORT",
    subtitle,
    input.logoBytes
  );

  // Patient Particulars Box
  y -= 6;
  const boxH = 54;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - boxH,
    width: contentWidth,
    height: boxH,
    color: COLORS.lightBg,
    borderColor: COLORS.border,
    borderWidth: 0.5,
  });

  const pRows: Array<[string, string, string, string, string, string]> = [
    [
      "NAME:",
      safeText(patient.employee_name, "-"),
      "EXAM NO.:",
      safeText(mer.exam_no, "-"),
      "DATE:",
      safeText(mer.exam_date ?? patient.exam_date, "-"),
    ],
    [
      "COMPANY:",
      safeText(mer.company ?? patient.company, "-"),
      "SEX / AGE:",
      `${safeText(patient.gender, "-")} / ${safeText(patient.age, "-")}`,
      "STATUS:",
      safeText(mer.civil_status ?? patient.civil_status, "-"),
    ],
    [
      "ADDRESS:",
      safeText(mer.address ?? patient.address, "-"),
      "HMO / CARD:",
      safeText(mer.hmo_account_no ?? patient.hmo_no, "-"),
      "EMP NO.:",
      safeText(mer.employee_no ?? patient.employee_no, "-"),
    ],
  ];

  let py = y - 13;
  for (const [l1, v1, l2, v2, l3, v3] of pRows) {
    page.drawText(l1, { x: MARGIN_X + 6, y: py, size: 7, font: fonts.bold, color: COLORS.muted });
    page.drawText(truncateToWidth(v1, fonts.bold, 7.5, 195), { x: MARGIN_X + 54, y: py, size: 7.5, font: fonts.bold, color: COLORS.text });
    page.drawText(l2, { x: MARGIN_X + 256, y: py, size: 7, font: fonts.bold, color: COLORS.muted });
    page.drawText(truncateToWidth(v2, fonts.regular, 7.3, 96), { x: MARGIN_X + 306, y: py, size: 7.3, font: fonts.regular, color: COLORS.text });
    page.drawText(l3, { x: MARGIN_X + 408, y: py, size: 7, font: fonts.bold, color: COLORS.muted });
    page.drawText(truncateToWidth(v3, fonts.regular, 7.3, 66), { x: MARGIN_X + 448, y: py, size: 7.3, font: fonts.regular, color: COLORS.text });
    py -= 16;
  }

  y -= boxH + 7;

  // Medical History compact 2-column strip
  const histH = 38;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - histH,
    width: contentWidth,
    height: histH,
    borderColor: COLORS.border,
    borderWidth: 0.45,
  });

  const histLeftX = MARGIN_X + 6;
  const histRightX = MARGIN_X + contentWidth / 2 + 4;
  page.drawText("PAST MEDICAL HX:", { x: histLeftX, y: y - 11, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText(truncateToWidth(safeText(mer.past_medical_history, "Unremarkable"), fonts.regular, 7.1, 175), { x: histLeftX + 74, y: y - 11, size: 7.1, font: fonts.regular, color: COLORS.text });

  page.drawText("PRESENT ILLNESS:", { x: histRightX, y: y - 11, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText(truncateToWidth(safeText(mer.present_illness, "Unremarkable"), fonts.regular, 7.1, 170), { x: histRightX + 74, y: y - 11, size: 7.1, font: fonts.regular, color: COLORS.text });

  page.drawText("FAMILY HISTORY:", { x: histLeftX, y: y - 22, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText(truncateToWidth(safeText(mer.family_history, "Unremarkable"), fonts.regular, 7.1, 175), { x: histLeftX + 74, y: y - 22, size: 7.1, font: fonts.regular, color: COLORS.text });

  page.drawText("PERSONAL / SOCIAL:", { x: histRightX, y: y - 22, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText(truncateToWidth(safeText(mer.personal_social_history, "Unremarkable"), fonts.regular, 7.1, 160), { x: histRightX + 82, y: y - 22, size: 7.1, font: fonts.regular, color: COLORS.text });

  page.drawText("LMP (Females):", { x: histLeftX, y: y - 33, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText(safeText(mer.lmp, "-"), { x: histLeftX + 74, y: y - 33, size: 7.1, font: fonts.regular, color: COLORS.text });

  y -= histH + 8;

  // Section I. PHYSICAL EXAMINATION
  function drawBar(title: string, topY: number): number {
    page.drawRectangle({
      x: MARGIN_X,
      y: topY - 13,
      width: contentWidth,
      height: 13,
      color: COLORS.headerBg,
      borderColor: COLORS.border,
      borderWidth: 0.5,
    });
    page.drawText(title, {
      x: MARGIN_X + 6,
      y: topY - 9.5,
      size: 7.8,
      font: fonts.bold,
      color: COLORS.navy,
    });
    return topY - 13;
  }

  y = drawBar("I. PHYSICAL EXAMINATION", y);

  // Vitals row
  const vitalsH = 26;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - vitalsH,
    width: contentWidth,
    height: vitalsH,
    color: COLORS.lightBg,
    borderColor: COLORS.border,
    borderWidth: 0.4,
  });

  const vLine1 = `HEIGHT: ${safeText(mer.height_cm, "-")} cm     WEIGHT: ${safeText(mer.weight_kg, "-")} kg     BMI: ${safeText(mer.bmi, "-")}     PULSE RATE: ${safeText(mer.pulse_rate, "-")} bpm     BP: ${safeText(mer.blood_pressure, "-")}`;
  const vLine2 = `VISUAL ACUITY:   [R] ${safeText(mer.visual_acuity_right, "20/20")}      [L] ${safeText(mer.visual_acuity_left, "20/20")}`;
  page.drawText(vLine1, { x: MARGIN_X + 6, y: y - 10, size: 7.3, font: fonts.bold, color: COLORS.text });
  page.drawText(vLine2, { x: MARGIN_X + 6, y: y - 21, size: 7.2, font: fonts.regular, color: COLORS.text });
  y -= vitalsH;

  // Physical Findings Table (A - M)
  const rowH = 12.2;
  const colFindW = 190;
  const colNormW = 55;
  const colPosW = 55;
  const colRemW = contentWidth - colFindW - colNormW - colPosW;

  page.drawRectangle({
    x: MARGIN_X,
    y: y - rowH,
    width: contentWidth,
    height: rowH,
    color: COLORS.lightBg,
    borderColor: COLORS.border,
    borderWidth: 0.45,
  });
  page.drawText("FINDINGS", { x: MARGIN_X + 5, y: y - 9, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText("NORMAL", { x: MARGIN_X + colFindW + 10, y: y - 9, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText("POSITIVE", { x: MARGIN_X + colFindW + colNormW + 8, y: y - 9, size: 6.8, font: fonts.bold, color: COLORS.muted });
  page.drawText("REMARKS", { x: MARGIN_X + colFindW + colNormW + colPosW + 6, y: y - 9, size: 6.8, font: fonts.bold, color: COLORS.muted });
  y -= rowH;

  const findingsMap = mer.physical_findings || ({} as MerResult["physical_findings"]);
  for (const key of FINDING_KEYS) {
    const entry = findingsMap[key] ?? { status: null, remarks: null };
    page.drawRectangle({
      x: MARGIN_X,
      y: y - rowH,
      width: contentWidth,
      height: rowH,
      borderColor: COLORS.border,
      borderWidth: 0.3,
    });
    const label = `${key}. ${PHYSICAL_EXAM_LABELS[key]}`;
    page.drawText(label, { x: MARGIN_X + 5, y: y - 9, size: 6.8, font: fonts.regular, color: COLORS.text });

    const normText = entry.status === 1 ? "(N)" : entry.status === 3 ? "Refused" : "";
    const posText = entry.status === 2 ? "(P)" : "";

    if (normText) {
      page.drawText(normText, {
        x: MARGIN_X + colFindW + 18,
        y: y - 9,
        size: 6.9,
        font: fonts.bold,
        color: entry.status === 3 ? COLORS.muted : COLORS.navy,
      });
    }
    if (posText) {
      page.drawText(posText, {
        x: MARGIN_X + colFindW + colNormW + 20,
        y: y - 9,
        size: 6.9,
        font: fonts.bold,
        color: COLORS.navy,
      });
    }
    if (entry.remarks) {
      page.drawText(truncateToWidth(entry.remarks, fonts.regular, 6.8, colRemW - 8), {
        x: MARGIN_X + colFindW + colNormW + colPosW + 6,
        y: y - 9,
        size: 6.8,
        font: fonts.regular,
        color: COLORS.text,
      });
    }
    y -= rowH;
  }

  y -= 6;

  // Section II. DIAGNOSTIC EXAMINATION + III. LABORATORY EXAMINATION side-by-side
  const halfW = (contentWidth - 10) / 2;
  const rightX = MARGIN_X + halfW + 10;

  // Left: Diagnostic Exam & Diagnoses
  // Right: Lab Exam & Recommendations
  // Actually keep faithful vertical sections compactly so it fits cleanly on 1 A4 page!
  y = drawBar("II. DIAGNOSTIC EXAMINATION", y);
  page.drawRectangle({
    x: MARGIN_X,
    y: y - 16,
    width: contentWidth,
    height: 16,
    borderColor: COLORS.border,
    borderWidth: 0.4,
  });
  page.drawText(`CHEST X-RAY NO.: ${safeText(mer.chest_xray_no, "-")}`, {
    x: MARGIN_X + 6,
    y: y - 11,
    size: 7.2,
    font: fonts.bold,
    color: COLORS.text,
  });
  page.drawText(
    truncateToWidth(`IMPRESSION: ${safeText(mer.chest_xray_impression, "Normal")}`, fonts.regular, 7.2, 335),
    { x: MARGIN_X + 165, y: y - 11, size: 7.2, font: fonts.regular, color: COLORS.text }
  );
  y -= 21;

  // Section III. LABORATORY EXAMINATION (compact 2-column grid)
  y = drawBar("III. LABORATORY EXAMINATION", y);
  const labItems: Array<[string, string]> = [
    ["COMPLETE BLOOD COUNT w/ PLT", safeText(mer.lab_cbc, "-")],
    ["URINALYSIS (Urine)", safeText(mer.lab_urinalysis, "-")],
    ["FECALYSIS (Stool)", safeText(mer.lab_fecalysis, "-")],
    ["ECG", safeText(mer.lab_ecg, "-")],
  ];
  if (mer.mer_type === "PEME") {
    labItems.push(
      ["PREGNANCY TEST", safeText(mer.lab_pregnancy_test, "-")],
      ["HBsAg SCREENING", safeText(mer.lab_hbsag, "-")],
      ["DRUG TEST", safeText(mer.lab_drug_test, "-")]
    );
  } else {
    labItems.push(["PAP SMEAR", safeText(mer.lab_pap_smear, "-")]);
    if (mer.lab_additional_1_label || mer.lab_additional_1_result) {
      labItems.push([
        safeText(mer.lab_additional_1_label, "ADD-ON LAB 1"),
        safeText(mer.lab_additional_1_result, "-"),
      ]);
    }
    if (mer.lab_additional_2_label || mer.lab_additional_2_result) {
      labItems.push([
        safeText(mer.lab_additional_2_label, "ADD-ON LAB 2"),
        safeText(mer.lab_additional_2_result, "-"),
      ]);
    }
  }

  const labRowH = 12.5;
  const rowsNeeded = Math.ceil(labItems.length / 2);
  for (let i = 0; i < rowsNeeded; i++) {
    const leftItem = labItems[i * 2];
    const rightItem = labItems[i * 2 + 1];
    page.drawRectangle({
      x: MARGIN_X,
      y: y - labRowH,
      width: contentWidth,
      height: labRowH,
      borderColor: COLORS.border,
      borderWidth: 0.3,
    });
    if (leftItem) {
      page.drawText(truncateToWidth(leftItem[0], fonts.bold, 6.7, 132), {
        x: MARGIN_X + 5,
        y: y - 9,
        size: 6.7,
        font: fonts.bold,
        color: COLORS.muted,
      });
      page.drawText(truncateToWidth(leftItem[1], fonts.regular, 7.0, 118), {
        x: MARGIN_X + 140,
        y: y - 9,
        size: 7.0,
        font: fonts.regular,
        color: COLORS.text,
      });
    }
    if (rightItem) {
      page.drawText(truncateToWidth(rightItem[0], fonts.bold, 6.7, 120), {
        x: rightX,
        y: y - 9,
        size: 6.7,
        font: fonts.bold,
        color: COLORS.muted,
      });
      page.drawText(truncateToWidth(rightItem[1], fonts.regular, 7.0, 128), {
        x: rightX + 124,
        y: y - 9,
        size: 7.0,
        font: fonts.regular,
        color: COLORS.text,
      });
    }
    y -= labRowH;
  }

  y -= 6;

  // Section IV. DIAGNOSIS & V. RECOMMENDATION side-by-side boxes
  const diagBoxH = 74;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - 13,
    width: halfW,
    height: 13,
    color: COLORS.headerBg,
    borderColor: COLORS.border,
    borderWidth: 0.45,
  });
  page.drawText("IV. DIAGNOSIS", { x: MARGIN_X + 5, y: y - 9.5, size: 7.5, font: fonts.bold, color: COLORS.navy });

  page.drawRectangle({
    x: rightX,
    y: y - 13,
    width: halfW,
    height: 13,
    color: COLORS.headerBg,
    borderColor: COLORS.border,
    borderWidth: 0.45,
  });
  page.drawText("V. RECOMMENDATION", { x: rightX + 5, y: y - 9.5, size: 7.5, font: fonts.bold, color: COLORS.navy });

  y -= 13;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - diagBoxH,
    width: halfW,
    height: diagBoxH,
    borderColor: COLORS.border,
    borderWidth: 0.4,
  });
  page.drawRectangle({
    x: rightX,
    y: y - diagBoxH,
    width: halfW,
    height: diagBoxH,
    borderColor: COLORS.border,
    borderWidth: 0.4,
  });

  const diagList = (Array.isArray(mer.diagnoses) ? mer.diagnoses : []).filter(Boolean);
  let dy = y - 10;
  for (let i = 0; i < Math.min(diagList.length, 7); i++) {
    const line = `[${i + 1}] ${safeText(diagList[i])}`;
    page.drawText(truncateToWidth(line, fonts.regular, 7.0, halfW - 10), {
      x: MARGIN_X + 5,
      y: dy,
      size: 7.0,
      font: fonts.regular,
      color: COLORS.text,
    });
    dy -= 9.5;
  }

  const recoList = (Array.isArray(mer.recommendations) ? mer.recommendations : []).filter(Boolean);
  let ry = y - 10;
  for (let i = 0; i < Math.min(recoList.length, 7); i++) {
    const line = `[${i + 1}] ${safeText(recoList[i])}`;
    page.drawText(truncateToWidth(line, fonts.regular, 7.0, halfW - 10), {
      x: rightX + 5,
      y: ry,
      size: 7.0,
      font: fonts.regular,
      color: COLORS.text,
    });
    ry -= 9.5;
  }

  y -= diagBoxH + 8;

  // PEME Fitness Classification & Optional COVID-19 Disclaimer
  if (mer.mer_type === "PEME" || mer.fitness_class) {
    if (mer.include_covid_disclaimer && input.clinic.default_peme_disclaimer) {
      const discLines = wrapText(
        input.clinic.default_peme_disclaimer,
        fonts.italic,
        5.8,
        contentWidth - 8
      ).slice(0, 4);
      for (const dl of discLines) {
        page.drawText(dl, {
          x: MARGIN_X + 4,
          y,
          size: 5.8,
          font: fonts.italic,
          color: COLORS.muted,
        });
        y -= 7.2;
      }
      y -= 4;
    }

    // Classification Box on Left + Medical Examiner Signatory on Right
    const classBoxW = contentWidth * 0.57;
    const classBoxH = 62;
    page.drawRectangle({
      x: MARGIN_X,
      y: Math.max(40, y - classBoxH),
      width: classBoxW,
      height: classBoxH,
      color: COLORS.lightBg,
      borderColor: COLORS.border,
      borderWidth: 0.45,
    });

    let cy = Math.max(40, y - classBoxH) + classBoxH - 11;
    page.drawText("MEDICAL CLASSIFICATION / REMARKS:", {
      x: MARGIN_X + 6,
      y: cy,
      size: 6.8,
      font: fonts.bold,
      color: COLORS.navy,
    });
    cy -= 11;

    for (const item of FITNESS_LEGEND) {
      const selected = mer.fitness_class === item.code;
      const prefix = selected ? "[X] " : "[ ] ";
      page.drawText(
        truncateToWidth(`${prefix}${item.label}`, selected ? fonts.bold : fonts.regular, 6.2, classBoxW - 12),
        {
          x: MARGIN_X + 6,
          y: cy,
          size: 6.2,
          font: selected ? fonts.bold : fonts.regular,
          color: selected ? COLORS.teal : COLORS.text,
        }
      );
      cy -= 10.5;
    }

    await drawSignatureBlock(page, doc, fonts, {
      x: MARGIN_X + classBoxW + 12,
      y: 74,
      width: contentWidth - classBoxW - 12,
      signatory: input.examiner,
    });
  } else {
    // APE MER Signatory bottom right
    page.drawText("Evaluated By:", {
      x: A4_WIDTH - MARGIN_X - 210,
      y: 112,
      size: 7.5,
      font: fonts.bold,
      color: COLORS.muted,
    });
    await drawSignatureBlock(page, doc, fonts, {
      x: A4_WIDTH - MARGIN_X - 220,
      y: 74,
      width: 220,
      signatory: input.examiner,
    });
  }

  drawFooterWatermark(page, fonts, mer.qc_status, mer.qc_approved_at);

  return doc.save();
}
