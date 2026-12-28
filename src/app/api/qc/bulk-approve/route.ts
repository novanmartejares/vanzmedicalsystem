import { NextResponse } from "next/server";
import {
  canDoctorReviewExam,
  logAuditEvent,
  requireApiRole,
} from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { chunkArray } from "@/lib/parsers/utils";
import type { ExamKind } from "@/types/database";

const TABLE_MAP: Record<ExamKind, "ape_results" | "mer_results" | "xray_results"> = {
  ape: "ape_results",
  mer: "mer_results",
  xray: "xray_results",
};

/**
 * POST /api/qc/bulk-approve
 * Allows Specialty Doctors (or Admins) to batch-approve selected pending_qc records in their specialty.
 */
export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const examKind = String(body.examKind ?? "") as ExamKind;
    const recordIds = Array.isArray(body.recordIds)
      ? [...new Set(body.recordIds.map(String).filter(Boolean))]
      : [];

    if (!["ape", "mer", "xray"].includes(examKind)) {
      return NextResponse.json({ error: "Invalid examKind" }, { status: 400 });
    }
    if (recordIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one Pending QC record to bulk approve." },
        { status: 400 }
      );
    }
    if (recordIds.length > 200) {
      return NextResponse.json(
        { error: "Bulk QC approval is limited to 200 records per batch." },
        { status: 400 }
      );
    }

    if (ctx.profile.role === "doctor" && !canDoctorReviewExam(ctx.doctor?.role_type, examKind)) {
      return NextResponse.json(
        { error: "Access denied: exam type is outside your assigned clinical specialty." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      qc_status: "qc_approved",
      qc_notes: null,
      qc_approved_by: ctx.userId,
      qc_approved_at: nowIso,
    };

    // Attach approving doctor's signatory ID automatically
    if (ctx.doctor) {
      if (examKind === "ape") {
        if (ctx.doctor.role_type === "pathologist") patch.pathologist_id = ctx.doctor.id;
        else if (ctx.doctor.role_type === "medtech") patch.medtech_id = ctx.doctor.id;
      } else if (examKind === "xray" && ctx.doctor.role_type === "radiologist") {
        patch.radiologist_id = ctx.doctor.id;
      } else if (examKind === "mer" && ctx.doctor.role_type === "medical_examiner") {
        patch.examiner_id = ctx.doctor.id;
      }
    }

    const supabase = await createClient();
    let approvedCount = 0;

    for (const chunk of chunkArray(recordIds, 100)) {
      const { data, error } = await supabase
        .from(TABLE_MAP[examKind])
        .update(patch)
        .in("id", chunk)
        .eq("qc_status", "pending_qc")
        .select("id");

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      approvedCount += data?.length ?? 0;
    }

    await logAuditEvent(ctx, {
      action: "qc_bulk_approved",
      entityType: `${examKind}_result`,
      entityId: null,
      metadata: {
        exam_kind: examKind,
        requested_count: recordIds.length,
        approved_count: approvedCount,
        doctor_id: ctx.doctor?.id ?? null,
      },
    });

    return NextResponse.json({
      ok: true,
      approvedCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bulk QC approval failed" },
      { status: 500 }
    );
  }
}
