import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { normalizeName } from "@/lib/parsers/utils";
import { normalizePatientWithExams, type PatientWithExams } from "@/types/database";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("patients")
    .select("*, ape_results(*), mer_results(*), xray_results(*)")
    .eq("id", id)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Patient not found" }, { status: 404 });
  }

  return NextResponse.json({
    patient: normalizePatientWithExams(data as PatientWithExams),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const supabase = await createClient();

    const patch: Record<string, unknown> = { updated_by: ctx.userId };
    if (body.employee_name) {
      patch.employee_name = String(body.employee_name).trim();
      patch.normalized_name = normalizeName(String(body.employee_name));
    }
    const textFields = [
      "company",
      "employee_no",
      "gender",
      "civil_status",
      "birth_date",
      "address",
      "hmo_no",
      "id_no",
      "exam_date",
      "package_tests",
      "additional_tests",
      "compliance_status",
      "remarks",
    ];
    for (const f of textFields) {
      if (body[f] !== undefined) {
        patch[f] = body[f] === "" ? null : body[f];
      }
    }
    if (body.age !== undefined) {
      patch.age = body.age === "" || body.age === null ? null : Number(body.age);
    }

    const { data, error } = await supabase
      .from("patients")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: "patient_updated",
      entityType: "patient",
      entityId: id,
    });

    return NextResponse.json({ patient: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update patient" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  // Strictly Admin only
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;
  const supabase = await createClient();
  const { error } = await supabase.from("patients").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAuditEvent(ctx, {
    action: "patient_deleted",
    entityType: "patient",
    entityId: id,
  });

  return NextResponse.json({ ok: true });
}
