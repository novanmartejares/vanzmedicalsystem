import { NextResponse } from "next/server";
import { canDoctorReviewExam, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  generateApeLabPdf,
  generateMerPdf,
  generateXrayPdf,
} from "@/lib/pdf";
import { loadExportContext } from "@/lib/pdf/export-loader";
import { sanitizeFilename } from "@/lib/parsers/utils";
import {
  normalizePatientWithExams,
  type ExamKind,
  type PatientWithExams,
} from "@/types/database";

export const runtime = "nodejs";

/**
 * GET /api/preview/pdf/[patientId]/[examType]
 * Renders a single print-ready A4 PDF inline in the browser for review before QC approval or ZIP release.
 * Enforces doctor specialty scoping; private signature PNGs are only stamped if qc_status === 'qc_approved'.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ patientId: string; examType: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "doctor", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  const { patientId, examType } = await context.params;
  if (!["ape", "mer", "xray"].includes(examType)) {
    return NextResponse.json({ error: "Invalid examType" }, { status: 400 });
  }
  const kind = examType as ExamKind;

  if (ctx.profile.role === "doctor" && !canDoctorReviewExam(ctx.doctor?.role_type, kind)) {
    return NextResponse.json(
      { error: "Access denied: exam type is outside your assigned clinical specialty." },
      { status: 403 }
    );
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("patients")
      .select("*, ape_results(*), mer_results(*), xray_results(*)")
      .eq("id", patientId)
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Patient not found" }, { status: 404 });
    }

    const patient = normalizePatientWithExams(data as PatientWithExams);
    const loader = await loadExportContext();
    const bundle = await loader.buildBundleInput(patient);

    let pdfBytes: Uint8Array;
    let fileSuffix: string;

    if (kind === "ape") {
      if (!bundle.ape) {
        return NextResponse.json({ error: "No APE Lab record found." }, { status: 404 });
      }
      pdfBytes = await generateApeLabPdf({
        clinic: bundle.clinic,
        logoBytes: bundle.logoBytes,
        patient: bundle.patient,
        ape: bundle.ape,
        medtech: bundle.signatories.medtech,
        pathologist: bundle.signatories.pathologist,
      });
      fileSuffix = "APE_Lab_Result.pdf";
    } else if (kind === "mer") {
      if (!bundle.mer) {
        return NextResponse.json({ error: "No MER record found." }, { status: 404 });
      }
      pdfBytes = await generateMerPdf({
        clinic: bundle.clinic,
        logoBytes: bundle.logoBytes,
        patient: bundle.patient,
        mer: bundle.mer,
        examiner: bundle.signatories.examiner,
      });
      fileSuffix = "MER_Report.pdf";
    } else {
      if (!bundle.xray) {
        return NextResponse.json({ error: "No Chest X-Ray record found." }, { status: 404 });
      }
      pdfBytes = await generateXrayPdf({
        clinic: bundle.clinic,
        logoBytes: bundle.logoBytes,
        patient: bundle.patient,
        xray: bundle.xray,
        radiologist: bundle.signatories.radiologist,
      });
      fileSuffix = "XRay_Report.pdf";
    }

    const filename = `${sanitizeFilename(patient.employee_name)}_${fileSuffix}`;
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to render PDF preview" },
      { status: 500 }
    );
  }
}
