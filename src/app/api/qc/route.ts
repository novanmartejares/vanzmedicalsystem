import { NextResponse } from "next/server";
import {
  getAllowedExamKindsForDoctor,
  requireApiRole,
} from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import type { ExamKind } from "@/types/database";

export async function GET(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get("status") ?? "pending_qc"; // pending_qc | approved_by_me | flagged | all
  const requestedExam = searchParams.get("examType") as ExamKind | null;
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();

  let allowedKinds: ExamKind[];
  if (ctx.profile.role === "admin") {
    allowedKinds = requestedExam && ["ape", "mer", "xray"].includes(requestedExam)
      ? [requestedExam]
      : ["ape", "mer", "xray"];
  } else {
    allowedKinds = getAllowedExamKindsForDoctor(ctx.doctor?.role_type);
    if (allowedKinds.length === 0) {
      return NextResponse.json({
        items: [],
        allowedKinds: [],
        warning:
          "Your doctor account is not yet linked to a clinical specialty profile. Contact an Admin to link your profile under /users or /doctors.",
      });
    }
    if (requestedExam && allowedKinds.includes(requestedExam)) {
      allowedKinds = [requestedExam];
    }
  }

  const supabase = await createClient();
  const tableMap: Record<ExamKind, "ape_results" | "mer_results" | "xray_results"> = {
    ape: "ape_results",
    mer: "mer_results",
    xray: "xray_results",
  };

  interface QcQueueItem {
    examKind: ExamKind;
    record: Record<string, unknown>;
    patient: Record<string, unknown>;
  }

  const allItems: QcQueueItem[] = [];

  for (const kind of allowedKinds) {
    let query = supabase
      .from(tableMap[kind])
      .select(
        "*, patients!inner(id, employee_name, company, age, gender, hmo_no, employee_no, package_tests, additional_tests, compliance_status)"
      )
      .order("updated_at", { ascending: false })
      .limit(100);

    if (statusFilter === "pending_qc") {
      query = query.eq("qc_status", "pending_qc");
    } else if (statusFilter === "flagged") {
      query = query.eq("qc_status", "flagged");
    } else if (statusFilter === "approved_by_me") {
      query = query.eq("qc_status", "qc_approved").eq("qc_approved_by", ctx.userId);
    } else if (statusFilter === "qc_approved") {
      query = query.eq("qc_status", "qc_approved");
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    for (const row of data ?? []) {
      const { patients, ...record } = row as Record<string, unknown> & {
        patients: Record<string, unknown>;
      };
      if (search) {
        const hay = [
          patients?.employee_name,
          patients?.company,
          patients?.hmo_no,
          record?.exam_no,
          record?.xray_no,
          record?.patient_no,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) continue;
      }
      allItems.push({ examKind: kind, record, patient: patients });
    }
  }

  return NextResponse.json({
    items: allItems,
    allowedKinds,
    doctor: ctx.doctor,
  });
}
