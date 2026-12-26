import { NextResponse } from "next/server";
import {
  canDoctorReviewExam,
  logAuditEvent,
  requireApiRole,
} from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import type { ExamKind } from "@/types/database";

const TABLE_MAP: Record<ExamKind, "ape_results" | "mer_results" | "xray_results"> = {
  ape: "ape_results",
  mer: "mer_results",
  xray: "xray_results",
};

const EDITABLE_CLINICAL_FIELDS: Record<ExamKind, string[]> = {
  ape: [
    "hemoglobin",
    "hematocrit",
    "wbc",
    "rbc",
    "neutrophils",
    "lymphocytes",
    "eosinophils",
    "monocytes",
    "stabs",
    "basophils",
    "platelet_count",
    "blood_type",
    "rh_type",
    "esr",
    "urine_color",
    "urine_turbidity",
    "urine_specific_gravity",
    "urine_reaction",
    "urine_protein",
    "urine_sugar",
    "urine_rbc",
    "urine_wbc",
    "urine_amorphous",
    "urine_epithelial_cells",
    "urine_bacteria",
    "urine_uric_acid",
    "urine_mucus_thread",
    "urine_calcium_oxalate",
    "urine_yeast_cells",
    "fecal_color",
    "fecal_consistency",
    "fecal_rbc",
    "fecal_pus_cells",
    "fecal_ova_parasites",
    "chemistry_results",
    "lab_remarks",
    "medtech_id",
    "pathologist_id",
  ],
  mer: [
    "mer_type",
    "past_medical_history",
    "present_illness",
    "family_history",
    "personal_social_history",
    "lmp",
    "height_cm",
    "weight_kg",
    "bmi",
    "pulse_rate",
    "blood_pressure",
    "visual_acuity_right",
    "visual_acuity_left",
    "physical_findings",
    "chest_xray_no",
    "chest_xray_impression",
    "lab_cbc",
    "lab_urinalysis",
    "lab_fecalysis",
    "lab_ecg",
    "lab_pap_smear",
    "lab_pregnancy_test",
    "lab_hbsag",
    "lab_drug_test",
    "lab_additional_1_label",
    "lab_additional_1_result",
    "lab_additional_2_label",
    "lab_additional_2_result",
    "diagnoses",
    "recommendations",
    "fitness_class",
    "include_covid_disclaimer",
    "examiner_id",
  ],
  xray: [
    "xray_no",
    "examination_type",
    "finding_code",
    "site_code",
    "site_label",
    "findings",
    "impression",
    "radiologist_id",
  ],
};

export async function POST(
  request: Request,
  context: { params: Promise<{ examType: string; recordId: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { examType, recordId } = await context.params;
  if (!["ape", "mer", "xray"].includes(examType)) {
    return NextResponse.json({ error: "Invalid examType" }, { status: 400 });
  }
  const kind = examType as ExamKind;

  if (ctx.profile.role === "doctor" && !canDoctorReviewExam(ctx.doctor?.role_type, kind)) {
    return NextResponse.json(
      { error: "Access denied: this exam type is outside your assigned clinical specialty." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const action = String(body.action ?? ""); // 'approve' | 'flag' | 'unlock' | 'save'
    if (!["approve", "flag", "unlock", "save"].includes(action)) {
      return NextResponse.json({ error: "Invalid QC action." }, { status: 400 });
    }

    if (action === "unlock" && ctx.profile.role !== "admin") {
      return NextResponse.json(
        { error: "Only Admins can unlock a QC-approved record." },
        { status: 403 }
      );
    }

    const qcNotes = typeof body.qc_notes === "string" ? body.qc_notes.trim() : "";
    if (action === "flag" && !qcNotes) {
      return NextResponse.json(
        { error: "Revision notes are required when flagging an exam." },
        { status: 400 }
      );
    }

    const patch: Record<string, unknown> = {};
    const updates = (body.updates ?? {}) as Record<string, unknown>;
    for (const key of EDITABLE_CLINICAL_FIELDS[kind]) {
      if (updates[key] !== undefined) {
        patch[key] = updates[key] === "" ? null : updates[key];
      }
    }

    if (kind === "mer") {
      const h = patch.height_cm ? Number(patch.height_cm) : null;
      const w = patch.weight_kg ? Number(patch.weight_kg) : null;
      if (h && w && h > 0) {
        patch.bmi = Math.round((w / ((h / 100) * (h / 100))) * 10) / 10;
      }
    }

    const nowIso = new Date().toISOString();

    if (action === "approve") {
      patch.qc_status = "qc_approved";
      patch.qc_notes = null;
      patch.qc_approved_by = ctx.userId;
      patch.qc_approved_at = nowIso;

      // Bind the approving doctor's signatory ID automatically if they have a linked doctor profile
      if (ctx.doctor) {
        if (kind === "ape") {
          if (ctx.doctor.role_type === "pathologist") {
            patch.pathologist_id = ctx.doctor.id;
          } else if (ctx.doctor.role_type === "medtech") {
            patch.medtech_id = ctx.doctor.id;
          }
        } else if (kind === "xray" && ctx.doctor.role_type === "radiologist") {
          patch.radiologist_id = ctx.doctor.id;
        } else if (kind === "mer" && ctx.doctor.role_type === "medical_examiner") {
          patch.examiner_id = ctx.doctor.id;
        }
      }
    } else if (action === "flag") {
      patch.qc_status = "flagged";
      patch.qc_notes = qcNotes;
      patch.flagged_by = ctx.userId;
      patch.flagged_at = nowIso;
      patch.qc_approved_by = null;
      patch.qc_approved_at = null;
    } else if (action === "unlock") {
      patch.qc_status = "pending_qc";
      patch.qc_approved_by = null;
      patch.qc_approved_at = null;
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from(TABLE_MAP[kind])
      .update(patch)
      .eq("id", recordId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action:
        action === "approve"
          ? "qc_approved"
          : action === "flag"
          ? "qc_flagged"
          : action === "unlock"
          ? "qc_unlocked"
          : "qc_saved",
      entityType: `${kind}_result`,
      entityId: recordId,
      metadata: {
        patient_id: data.patient_id,
        qc_notes: action === "flag" ? qcNotes : null,
        doctor_id: ctx.doctor?.id ?? null,
      },
    });

    return NextResponse.json({ record: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "QC action failed" },
      { status: 500 }
    );
  }
}
