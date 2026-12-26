import { PDFDocument } from "pdf-lib";
import type { ClinicSettings, Patient, XrayResult } from "@/types/database";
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

export interface XrayPdfInput {
  clinic: Pick<
    ClinicSettings,
    "clinic_name" | "clinic_address" | "clinic_contact" | "clinic_email"
  >;
  logoBytes?: Uint8Array | Buffer | null;
  patient: Pick<
    Patient,
    "employee_name" | "company" | "age" | "gender" | "hmo_no" | "id_no" | "exam_date"
  >;
  xray: XrayResult;
  radiologist: SignatoryRenderData;
}

export async function generateXrayPdf(input: XrayPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const fonts = await embedStandardFonts(doc);
  const contentWidth = A4_WIDTH - MARGIN_X * 2;
  const { patient, xray } = input;

  let y = await drawClinicHeader(
    page,
    doc,
    fonts,
    input.clinic,
    "ROENTGENOLOGICAL REPORT",
    "Department of Radiology & Diagnostic Imaging",
    input.logoBytes
  );

  // Patient Particulars Box
  y -= 16;
  const infoH = 74;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - infoH,
    width: contentWidth,
    height: infoH,
    color: COLORS.lightBg,
    borderColor: COLORS.border,
    borderWidth: 0.6,
  });

  const leftX = MARGIN_X + 12;
  const rightX = MARGIN_X + contentWidth * 0.58;
  const rows: Array<[string, string, string, string]> = [
    [
      "Name:",
      safeText(patient.employee_name, "-"),
      "Date:",
      safeText(xray.exam_date ?? patient.exam_date, "-"),
    ],
    [
      "Company:",
      safeText(xray.company ?? patient.company, "-"),
      "X-Ray No.:",
      safeText(xray.xray_no, "-"),
    ],
    [
      "Age / Sex:",
      `${safeText(patient.age, "-")} / ${safeText(patient.gender, "-")}`,
      "HMO No.:",
      safeText(patient.hmo_no, "-"),
    ],
    [
      "Examination:",
      safeText(xray.examination_type, "CHEST PA"),
      "ID No.:",
      safeText(patient.id_no, "-"),
    ],
  ];

  let ry = y - 16;
  for (const [l1, v1, l2, v2] of rows) {
    page.drawText(l1, { x: leftX, y: ry, size: 8.5, font: fonts.bold, color: COLORS.muted });
    page.drawText(truncateToWidth(v1, fonts.bold, 9.0, 210), {
      x: leftX + 74,
      y: ry,
      size: 9.0,
      font: fonts.bold,
      color: COLORS.text,
    });
    page.drawText(l2, { x: rightX, y: ry, size: 8.5, font: fonts.bold, color: COLORS.muted });
    page.drawText(truncateToWidth(v2, fonts.regular, 8.8, 130), {
      x: rightX + 64,
      y: ry,
      size: 8.8,
      font: fonts.regular,
      color: COLORS.text,
    });
    ry -= 16;
  }

  y -= infoH + 28;

  // Examination Title Banner
  const examBanner = safeText(
    xray.site_label ? `${xray.examination_type} (${xray.site_label})` : xray.examination_type,
    "CHEST PA"
  );
  page.drawText(examBanner.toUpperCase(), {
    x: MARGIN_X + 6,
    y,
    size: 11.5,
    font: fonts.bold,
    color: COLORS.navy,
  });
  page.drawLine({
    start: { x: MARGIN_X, y: y - 6 },
    end: { x: MARGIN_X + contentWidth, y: y - 6 },
    thickness: 0.7,
    color: COLORS.border,
  });

  y -= 32;

  // FINDINGS Section
  page.drawText("FINDINGS:", {
    x: MARGIN_X + 6,
    y,
    size: 10,
    font: fonts.bold,
    color: COLORS.navy,
  });
  y -= 20;

  const findingLines = wrapText(xray.findings, fonts.regular, 10.2, contentWidth - 40);
  for (const line of findingLines) {
    page.drawText(line, {
      x: MARGIN_X + 24,
      y,
      size: 10.2,
      font: fonts.regular,
      color: COLORS.text,
    });
    y -= 17;
  }

  y -= 26;

  // IMPRESSION Section (Highlighted Callout)
  const impLines = wrapText(xray.impression, fonts.bold, 10.5, contentWidth - 44);
  const impBoxH = Math.max(54, 28 + impLines.length * 16);

  page.drawRectangle({
    x: MARGIN_X,
    y: y - impBoxH,
    width: contentWidth,
    height: impBoxH,
    color: COLORS.accentBg,
    borderColor: COLORS.teal,
    borderWidth: 0.8,
  });

  page.drawText("IMPRESSION:", {
    x: MARGIN_X + 12,
    y: y - 18,
    size: 9.8,
    font: fonts.bold,
    color: COLORS.navy,
  });

  let iy = y - 36;
  for (const line of impLines) {
    page.drawText(line, {
      x: MARGIN_X + 24,
      y: iy,
      size: 10.5,
      font: fonts.bold,
      color: COLORS.navy,
    });
    iy -= 16;
  }

  // Radiologist Signature Block
  await drawSignatureBlock(page, doc, fonts, {
    x: A4_WIDTH / 2 - 125,
    y: 120,
    width: 250,
    signatory: input.radiologist,
  });

  drawFooterWatermark(page, fonts, xray.qc_status, xray.qc_approved_at);

  return doc.save();
}
