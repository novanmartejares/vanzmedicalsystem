import {
  PDFDocument,
  PDFPage,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
} from "pdf-lib";
import type { ClinicSettings, Doctor } from "@/types/database";

export const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;
export const MARGIN_X = 36;

export const COLORS = {
  navy: rgb(0.06, 0.16, 0.27),
  teal: rgb(0.05, 0.58, 0.53),
  text: rgb(0.1, 0.14, 0.2),
  muted: rgb(0.36, 0.42, 0.5),
  border: rgb(0.78, 0.83, 0.88),
  lightBg: rgb(0.95, 0.97, 0.99),
  headerBg: rgb(0.9, 0.94, 0.98),
  accentBg: rgb(0.93, 0.98, 0.97),
  white: rgb(1, 1, 1),
  badgeGreen: rgb(0.07, 0.5, 0.28),
};

export interface PdfFonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
}

export async function embedStandardFonts(doc: PDFDocument): Promise<PdfFonts> {
  const [regular, bold, italic] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.HelveticaOblique),
  ]);
  return { regular, bold, italic };
}

/**
 * Normalizes strings to WinAnsi-safe text so StandardFonts.Helvetica never throws on exotic Unicode.
 */
export function safeText(val: string | number | null | undefined, fallback = ""): string {
  if (val === null || val === undefined) return fallback;
  const raw = String(val)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00B5|\u03BC/g, "u")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u00A0/g, " ");

  // Filter out any characters outside Latin-1 / WinAnsi printable range
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (
      code === 10 ||
      code === 13 ||
      (code >= 32 && code <= 126) ||
      (code >= 160 && code <= 255)
    ) {
      out += raw[i];
    } else {
      out += " ";
    }
  }
  return out.trim() || fallback;
}

export function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const cleaned = safeText(text);
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = "";

    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function truncateToWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string {
  const clean = safeText(text);
  if (!clean) return "";
  if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, fontSize) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

export async function embedImageSafe(
  doc: PDFDocument,
  bytes: Uint8Array | Buffer | null | undefined
): Promise<PDFImage | null> {
  if (!bytes || bytes.length < 24) return null;
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // Check PNG signature (89 50 4E 47 0D 0A 1A 0A) + IHDR chunk header
  const isPng =
    arr[0] === 0x89 &&
    arr[1] === 0x50 &&
    arr[2] === 0x4e &&
    arr[3] === 0x47 &&
    arr[4] === 0x0d &&
    arr[5] === 0x0a &&
    arr[6] === 0x1a &&
    arr[7] === 0x0a &&
    arr[12] === 0x49 &&
    arr[13] === 0x48 &&
    arr[14] === 0x44 &&
    arr[15] === 0x52;
  // Check JPEG signature (FF D8)
  const isJpg = arr[0] === 0xff && arr[1] === 0xd8;

  try {
    if (isPng) return await doc.embedPng(arr);
    if (isJpg) return await doc.embedJpg(arr);
    return null;
  } catch {
    return null;
  }
}

export interface SignatoryRenderData {
  doctor: Pick<Doctor, "full_name" | "credentials" | "prc_license_no" | "role_type"> | null;
  fallbackName?: string;
  roleLabel: string;
  signatureBytes?: Uint8Array | Buffer | null;
}

export async function drawClinicHeader(
  page: PDFPage,
  doc: PDFDocument,
  fonts: PdfFonts,
  clinic: Pick<
    ClinicSettings,
    "clinic_name" | "clinic_address" | "clinic_contact" | "clinic_email"
  >,
  reportTitle: string,
  reportSubtitle?: string,
  logoBytes?: Uint8Array | Buffer | null
): Promise<number> {
  const contentWidth = A4_WIDTH - MARGIN_X * 2;
  let y = A4_HEIGHT - 34;

  // Optional logo on top left
  const logoImage = await embedImageSafe(doc, logoBytes);
  if (logoImage) {
    const dims = logoImage.scaleToFit(46, 46);
    page.drawImage(logoImage, {
      x: MARGIN_X,
      y: y - 38,
      width: dims.width,
      height: dims.height,
    });
  }

  const centerX = A4_WIDTH / 2;
  const name = safeText(clinic.clinic_name, "MEDICAL DIAGNOSTIC CLINIC");
  const nameWidth = fonts.bold.widthOfTextAtSize(name, 12);
  page.drawText(name, {
    x: centerX - nameWidth / 2,
    y,
    size: 12,
    font: fonts.bold,
    color: COLORS.navy,
  });

  y -= 13;
  const addr = safeText(clinic.clinic_address);
  if (addr) {
    const addrWidth = fonts.regular.widthOfTextAtSize(addr, 7.5);
    page.drawText(addr, {
      x: centerX - addrWidth / 2,
      y,
      size: 7.5,
      font: fonts.regular,
      color: COLORS.muted,
    });
    y -= 10;
  }

  const contactLine = [safeText(clinic.clinic_contact), safeText(clinic.clinic_email)]
    .filter(Boolean)
    .join("  |  ");
  if (contactLine) {
    const contactWidth = fonts.regular.widthOfTextAtSize(contactLine, 7.2);
    page.drawText(contactLine, {
      x: centerX - contactWidth / 2,
      y,
      size: 7.2,
      font: fonts.regular,
      color: COLORS.muted,
    });
    y -= 10;
  }

  // Accent divider bar
  page.drawRectangle({
    x: MARGIN_X,
    y: y - 2,
    width: contentWidth,
    height: 2,
    color: COLORS.teal,
  });
  y -= 20;

  // Report title banner
  const bannerHeight = reportSubtitle ? 26 : 19;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - bannerHeight + 12,
    width: contentWidth,
    height: bannerHeight,
    color: COLORS.navy,
  });

  const titleSafe = safeText(reportTitle);
  const titleW = fonts.bold.widthOfTextAtSize(titleSafe, 10.5);
  page.drawText(titleSafe, {
    x: centerX - titleW / 2,
    y: reportSubtitle ? y - 1 : y - 3,
    size: 10.5,
    font: fonts.bold,
    color: COLORS.white,
  });

  if (reportSubtitle) {
    const subSafe = safeText(reportSubtitle);
    const subW = fonts.regular.widthOfTextAtSize(subSafe, 7.5);
    page.drawText(subSafe, {
      x: centerX - subW / 2,
      y: y - 11,
      size: 7.5,
      font: fonts.regular,
      color: rgb(0.84, 0.94, 0.94),
    });
  }

  return y - bannerHeight + 4;
}

export async function drawSignatureBlock(
  page: PDFPage,
  doc: PDFDocument,
  fonts: PdfFonts,
  opts: {
    x: number;
    y: number;
    width: number;
    signatory: SignatoryRenderData;
  }
): Promise<void> {
  const { x, y, width, signatory } = opts;
  const centerX = x + width / 2;

  // Draw optional digital signature PNG/JPG above the line
  const sigImg = await embedImageSafe(doc, signatory.signatureBytes);
  if (sigImg) {
    const dims = sigImg.scaleToFit(Math.min(width - 20, 120), 34);
    page.drawImage(sigImg, {
      x: centerX - dims.width / 2,
      y: y + 4,
      width: dims.width,
      height: dims.height,
    });
  }

  // Signature line
  page.drawLine({
    start: { x: x + 12, y },
    end: { x: x + width - 12, y },
    thickness: 0.7,
    color: COLORS.navy,
  });

  const fullName = signatory.doctor
    ? [signatory.doctor.full_name, signatory.doctor.credentials]
        .filter(Boolean)
        .join(", ")
    : signatory.fallbackName || "Authorized Signatory";

  const displayName = truncateToWidth(fullName.toUpperCase(), fonts.bold, 8.2, width);
  const nameW = fonts.bold.widthOfTextAtSize(displayName, 8.2);
  page.drawText(displayName, {
    x: centerX - nameW / 2,
    y: y - 11,
    size: 8.2,
    font: fonts.bold,
    color: COLORS.navy,
  });

  const roleText = safeText(signatory.roleLabel);
  const roleW = fonts.regular.widthOfTextAtSize(roleText, 7.5);
  page.drawText(roleText, {
    x: centerX - roleW / 2,
    y: y - 20,
    size: 7.5,
    font: fonts.regular,
    color: COLORS.text,
  });

  if (signatory.doctor?.prc_license_no) {
    const licText = safeText(`PRC Lic. No.: ${signatory.doctor.prc_license_no}`);
    const licW = fonts.regular.widthOfTextAtSize(licText, 7.2);
    page.drawText(licText, {
      x: centerX - licW / 2,
      y: y - 29,
      size: 7.2,
      font: fonts.regular,
      color: COLORS.muted,
    });
  }
}

export function drawFooterWatermark(
  page: PDFPage,
  fonts: PdfFonts,
  qcStatus: string,
  approvedAt?: string | null
) {
  const statusText =
    qcStatus === "qc_approved"
      ? `QC VERIFIED & ELECTRONICALLY SIGNED${approvedAt ? ` | Approved: ${approvedAt.slice(0, 10)}` : ""}`
      : `STATUS: ${qcStatus.toUpperCase()} (PRELIMINARY / UNAPPROVED COPY)`;

  page.drawText(safeText(statusText), {
    x: MARGIN_X,
    y: 18,
    size: 6.5,
    font: fonts.italic,
    color: qcStatus === "qc_approved" ? COLORS.badgeGreen : COLORS.muted,
  });

  const genNote = "Generated by Medical Examination & Compliance Management System";
  const w = fonts.regular.widthOfTextAtSize(genNote, 6.5);
  page.drawText(genNote, {
    x: A4_WIDTH - MARGIN_X - w,
    y: 18,
    size: 6.5,
    font: fonts.regular,
    color: COLORS.muted,
  });
}
