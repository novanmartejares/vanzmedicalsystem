import { NextResponse } from "next/server";
import {
  canDoctorReviewExam,
  logAuditEvent,
  requireApiRole,
} from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import type { ExamKind } from "@/types/database";

const TABLE_BY_EXAM: Record<ExamKind, "ape_results" | "mer_results" | "xray_results"> = {
  ape: "ape_results",
  mer: "mer_results",
  xray: "xray_results",
};

const ALLOWED_FIELDS: Record<ExamKind, string[]> = {
  ape: [
    "patient_no",
    "exam_date",
    "requested_by",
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
    "exam_no",
    "exam_date",
    "company",
    "address",
    "civil_status",
    "birth_date",
    "employee_no",
    "hmo_account_no",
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
    "exam_date",
    "company",
    "examination_type",
    "finding_code",
    "site_code",
    "site_label",
    "findings",
    "impression",
    "radiologist_id",
  ],
};

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; examType: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id: patientId, examType } = await context.params;
  if (!["ape", "mer", "xray"].includes(examType)) {
    return NextResponse.json({ error: "Invalid examType" }, { status: 400 });
  }
  const kind = examType as ExamKind;
  const table = TABLE_BY_EXAM[kind];

  // Doctor specialty check
  if (ctx.profile.role === "doctor") {
    if (!canDoctorReviewExam(ctx.doctor?.role_type, kind)) {
      return NextResponse.json(
        { error: "Access denied: exam type is outside your assigned medical specialty." },
        { status: 403 }
      );
    }
  }

  try {
    const body = await request.json();
    const supabase = await createClient();

    const { data: existing } = await supabase
      .from(table)
      .select("id, qc_status")
      .eq("patient_id", patientId)
      .maybeSingle();

    // Encoder strict QC lock: cannot edit qc_approved records
    if (ctx.profile.role === "encoder" && existing?.qc_status === "qc_approved") {
      return NextResponse.json(
        {
          error:
            "This exam has already been QC-approved and locked by a doctor. Encoders cannot modify approved records.",
        },
        { status: 403 }
      );
    }

    // Doctor cannot create net-new exam records (only review/edit existing ones)
    if (ctx.profile.role === "doctor" && !existing) {
      return NextResponse.json(
        { error: "Doctors can only review and edit existing encoded exam records." },
        { status: 403 }
      );
    }

    const cleanData: Record<string, unknown> = { patient_id: patientId };
    for (const key of ALLOWED_FIELDS[kind]) {
      if (body[key] !== undefined) {
        cleanData[key] = body[key] === "" ? null : body[key];
      }
    }

    // Recompute BMI automatically for MER if height & weight provided
    if (kind === "mer") {
      const h = cleanData.height_cm ? Number(cleanData.height_cm) : null;
      const w = cleanData.weight_kg ? Number(cleanData.weight_kg) : null;
      if (h && w && h > 0) {
        cleanData.bmi = Math.round((w / ((h / 100) * (h / 100))) * 10) / 10;
      }
    }

    // Role-specific QC status handling
    if (ctx.profile.role === "encoder") {
      // Submitting / resubmitting always puts record into pending_qc and never approves
      cleanData.qc_status = "pending_qc";
      cleanData.qc_notes = null;
      cleanData.qc_approved_by = null;
      cleanData.qc_approved_at = null;
      cleanData.encoded_by = ctx.userId;
    } else if (ctx.profile.role === "admin") {
      if (body.unlock === true) {
        cleanData.qc_status = "pending_qc";
        cleanData.qc_approved_by = null;
        cleanData.qc_approved_at = null;
      } else if (!existing) {
        cleanData.qc_status = "pending_qc";
        cleanData.encoded_by = ctx.userId;
      }
    }

    const { data, error } = await supabase
      .from(table)
      .upsert(cleanData, { onConflict: "patient_id" })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: existing?.qc_status === "flagged" ? "exam_resubmitted" : "exam_edit",
      entityType: `${kind}_result`,
      entityId: data.id,
      metadata: {
        patient_id: patientId,
        previous_status: existing?.qc_status ?? "new",
        new_status: data.qc_status,
      },
    });

    return NextResponse.json({ record: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save exam record" },
      { status: 500 }
    );
  }
}
