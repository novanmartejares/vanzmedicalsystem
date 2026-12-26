import { PDFDocument } from "pdf-lib";
import type { ApeResult, ClinicSettings, Patient } from "@/types/database";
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
  type SignatoryRenderData,
} from "./helpers";

export interface ApeLabPdfInput {
  clinic: Pick<
    ClinicSettings,
    "clinic_name" | "clinic_address" | "clinic_contact" | "clinic_email"
  >;
  logoBytes?: Uint8Array | Buffer | null;
  patient: Pick<
    Patient,
    "employee_name" | "company" | "age" | "gender" | "hmo_no" | "id_no" | "exam_date"
  >;
  ape: ApeResult;
  medtech: SignatoryRenderData;
  pathologist: SignatoryRenderData;
}

export async function generateApeLabPdf(input: ApeLabPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const fonts = await embedStandardFonts(doc);
  const contentWidth = A4_WIDTH - MARGIN_X * 2;

  let y = await drawClinicHeader(
    page,
    doc,
    fonts,
    input.clinic,
    "LABORATORY EXAMINATION REPORT",
    "Hematology • Urinalysis • Fecalysis • Clinical Chemistry",
    input.logoBytes
  );

  // Patient Information Grid
  y -= 10;
  const infoHeight = 52;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - infoHeight,
    width: contentWidth,
    height: infoHeight,
    color: COLORS.lightBg,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });

  const leftColX = MARGIN_X + 8;
  const rightColX = MARGIN_X + contentWidth * 0.62;
  const infoRows: Array<[string, string, string, string]> = [
    [
      "Name:",
      safeText(input.patient.employee_name, "-"),
      "Date:",
      safeText(input.ape.exam_date ?? input.patient.exam_date, "-"),
    ],
    [
      "Requested By:",
      safeText(input.ape.requested_by ?? input.patient.company, "-"),
      "HMO No.:",
      safeText(input.patient.hmo_no, "-"),
    ],
    [
      "Age / Gender:",
      `${safeText(input.patient.age, "-")} / ${safeText(input.patient.gender, "-")}`,
      "Patient / ID No.:",
      [safeText(input.ape.patient_no), safeText(input.patient.id_no)]
        .filter(Boolean)
        .join(" / ") || "-",
    ],
  ];

  let iy = y - 14;
  for (const [lLabel, lVal, rLabel, rVal] of infoRows) {
    page.drawText(lLabel, {
      x: leftColX,
      y: iy,
      size: 7.8,
      font: fonts.bold,
      color: COLORS.muted,
    });
    page.drawText(truncateToWidth(lVal, fonts.bold, 8.2, 235), {
      x: leftColX + 66,
      y: iy,
      size: 8.2,
      font: fonts.bold,
      color: COLORS.text,
    });
    page.drawText(rLabel, {
      x: rightColX,
      y: iy,
      size: 7.8,
      font: fonts.bold,
      color: COLORS.muted,
    });
    page.drawText(truncateToWidth(rVal, fonts.regular, 8.0, 120), {
      x: rightColX + 68,
      y: iy,
      size: 8.0,
      font: fonts.regular,
      color: COLORS.text,
    });
    iy -= 15;
  }

  y -= infoHeight + 14;

  // Dual column top section: HEMATOLOGY (Left) & URINALYSIS (Right)
  const colGap = 12;
  const halfW = (contentWidth - colGap) / 2;
  const leftX = MARGIN_X;
  const rightX = MARGIN_X + halfW + colGap;

  function drawSectionHeader(x: number, topY: number, width: number, title: string) {
    page.drawRectangle({
      x,
      y: topY - 16,
      width,
      height: 16,
      color: COLORS.headerBg,
      borderColor: COLORS.border,
      borderWidth: 0.6,
    });
    page.drawText(title, {
      x: x + 6,
      y: topY - 11.5,
      size: 8.2,
      font: fonts.bold,
      color: COLORS.navy,
    });
  }

  function drawThreeColTable(
    x: number,
    startY: number,
    width: number,
    rows: Array<[string, string, string]>,
    colHeaders: [string, string, string] = ["Test", "Normal Values", "Result"]
  ): number {
    const rowH = 14.5;
    const c1 = width * 0.41;
    const c2 = width * 0.37;
    const c3 = width * 0.22;

    // Header row
    page.drawRectangle({
      x,
      y: startY - rowH,
      width,
      height: rowH,
      color: COLORS.lightBg,
      borderColor: COLORS.border,
      borderWidth: 0.5,
    });
    page.drawText(colHeaders[0], { x: x + 4, y: startY - 10.5, size: 7.2, font: fonts.bold, color: COLORS.muted });
    page.drawText(colHeaders[1], { x: x + c1 + 3, y: startY - 10.5, size: 7.2, font: fonts.bold, color: COLORS.muted });
    page.drawText(colHeaders[2], { x: x + c1 + c2 + 3, y: startY - 10.5, size: 7.2, font: fonts.bold, color: COLORS.muted });

    let cy = startY - rowH;
    for (let i = 0; i < rows.length; i++) {
      const [test, normal, result] = rows[i];
      if (i % 2 === 1) {
        page.drawRectangle({
          x,
          y: cy - rowH,
          width,
          height: rowH,
          color: rgbTint(),
        });
      }
      page.drawRectangle({
        x,
        y: cy - rowH,
        width,
        height: rowH,
        borderColor: COLORS.border,
        borderWidth: 0.35,
      });
      page.drawText(truncateToWidth(test, fonts.regular, 7.2, c1 - 6), {
        x: x + 4,
        y: cy - 10.5,
        size: 7.2,
        font: fonts.regular,
        color: COLORS.text,
      });
      page.drawText(truncateToWidth(normal, fonts.regular, 6.7, c2 - 5), {
        x: x + c1 + 3,
        y: cy - 10.5,
        size: 6.7,
        font: fonts.regular,
        color: COLORS.muted,
      });
      page.drawText(truncateToWidth(result || "-", fonts.bold, 7.3, c3 - 5), {
        x: x + c1 + c2 + 3,
        y: cy - 10.5,
        size: 7.3,
        font: fonts.bold,
        color: COLORS.navy,
      });
      cy -= rowH;
    }
    return cy;
  }

  const ape = input.ape;
  const hematologyRows: Array<[string, string, string]> = [
    ["Hemoglobin", "M:140-180 F:120-160", safeText(ape.hemoglobin, "-")],
    ["Hematocrit", "M:0.40-0.54 F:0.37-0.47", safeText(ape.hematocrit, "-")],
    ["WBC", "5-10 x 10^9/L", safeText(ape.wbc, "-")],
    ["RBC", "M:4.6-6.2 F:4.0-5.4", safeText(ape.rbc, "-")],
    ["Neutrophils", "40 - 75%", safeText(ape.neutrophils, "-")],
    ["Lymphocytes", "20 - 45%", safeText(ape.lymphocytes, "-")],
    ["Eosinophils", "1 - 5%", safeText(ape.eosinophils, "-")],
    ["Monocytes", "1 - 7%", safeText(ape.monocytes, "-")],
    ["Stabs", "0 - 1%", safeText(ape.stabs, "-")],
    ["Basophils", "1 - 2%", safeText(ape.basophils, "-")],
    ["Platelet Count", "150-450 x 10^9/L", safeText(ape.platelet_count, "-")],
    ["Blood Type", "-", safeText(ape.blood_type, "-")],
    ["Rh Type", "-", safeText(ape.rh_type, "-")],
    ["ESR", "F:0-20 M:0-10 mm/hr", safeText(ape.esr, "-")],
  ];

  const urinalysisRows: Array<[string, string, string]> = [
    ["Color", "Yellow", safeText(ape.urine_color, "-")],
    ["Turbidity", "Clear", safeText(ape.urine_turbidity, "-")],
    ["Specific Gravity", "Variable", safeText(ape.urine_specific_gravity, "-")],
    ["Reaction", "Usually Acidic", safeText(ape.urine_reaction, "-")],
    ["Sugar", "Negative", safeText(ape.urine_sugar, "-")],
    ["Protein", "Negative", safeText(ape.urine_protein, "-")],
    ["RBC", "0-2 /hpf", safeText(ape.urine_rbc, "-")],
    ["WBC", "0-4 /hpf", safeText(ape.urine_wbc, "-")],
    ["Bacteria", "-", safeText(ape.urine_bacteria, "-")],
    ["Epithelial Cell", "-", safeText(ape.urine_epithelial_cells, "-")],
    ["Amorphous Urates/Phos.", "-", safeText(ape.urine_amorphous, "-")],
    ["Mucus Thread", "-", safeText(ape.urine_mucus_thread, "-")],
    ["Uric Acid", "-", safeText(ape.urine_uric_acid, "-")],
    ["Calcium Oxalate", "-", safeText(ape.urine_calcium_oxalate, "-")],
    ["Yeast Cell", "-", safeText(ape.urine_yeast_cells, "-")],
  ];

  drawSectionHeader(leftX, y, halfW, "HEMATOLOGY (CBC)");
  const leftEndY = drawThreeColTable(leftX, y - 16, halfW, hematologyRows);

  drawSectionHeader(rightX, y, halfW, "URINALYSIS");
  const rightEndY = drawThreeColTable(rightX, y - 16, halfW, urinalysisRows);

  // Lower Section: FECALYSIS (Left) & CLINICAL CHEMISTRY / OTHERS (Right)
  const lowerY = Math.min(leftEndY, rightEndY) - 16;

  drawSectionHeader(leftX, lowerY, halfW, "FECALYSIS");
  const fecalRows: Array<[string, string, string]> = [
    ["Color", "Brown", safeText(ape.fecal_color, "-")],
    ["Consistency", "Formed / Soft", safeText(ape.fecal_consistency, "-")],
    ["RBC", "0-2 /hpf", safeText(ape.fecal_rbc, "-")],
    ["Pus Cells", "0-2 /hpf", safeText(ape.fecal_pus_cells, "-")],
    ["Ova / Parasites", "No Ova/Parasite Seen", safeText(ape.fecal_ova_parasites, "-")],
  ];
  const fecalEndY = drawThreeColTable(leftX, lowerY - 16, halfW, fecalRows);

  if (ape.lab_remarks) {
    page.drawText("Remarks:", {
      x: leftX + 2,
      y: fecalEndY - 14,
      size: 7.4,
      font: fonts.bold,
      color: COLORS.muted,
    });
    page.drawText(truncateToWidth(ape.lab_remarks, fonts.regular, 7.4, halfW - 44), {
      x: leftX + 42,
      y: fecalEndY - 14,
      size: 7.4,
      font: fonts.regular,
      color: COLORS.text,
    });
  }

  drawSectionHeader(rightX, lowerY, halfW, "CLINICAL CHEMISTRY / OTHERS");
  const chemItems = Array.isArray(ape.chemistry_results) ? ape.chemistry_results : [];
  const chemRows: Array<[string, string, string]> =
    chemItems.length > 0
      ? chemItems
          .slice(0, 11)
          .map((item) => [
            safeText(item.test_name, "-"),
            safeText(item.normal_value, "-"),
            safeText(item.result, "-"),
          ])
      : [["No additional chemistry tests encoded", "-", "-"]];
  drawThreeColTable(rightX, lowerY - 16, halfW, chemRows);

  // Dual Signatories at bottom
  const sigY = 86;
  await drawSignatureBlock(page, doc, fonts, {
    x: leftX,
    y: sigY,
    width: halfW,
    signatory: input.medtech,
  });
  await drawSignatureBlock(page, doc, fonts, {
    x: rightX,
    y: sigY,
    width: halfW,
    signatory: input.pathologist,
  });

  drawFooterWatermark(page, fonts, ape.qc_status, ape.qc_approved_at);

  return doc.save();
}

function rgbTint() {
  return COLORS.lightBg;
}
