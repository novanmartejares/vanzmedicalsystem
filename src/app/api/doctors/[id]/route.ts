import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const updateDoctorSchema = z.object({
  full_name: z.string().min(2).optional(),
  credentials: z.string().optional(),
  role_type: z
    .enum(["pathologist", "medtech", "radiologist", "medical_examiner"])
    .optional(),
  prc_license_no: z.string().optional(),
  ptr_no: z.string().nullable().optional(),
  is_default_signatory: z.boolean().optional(),
  profile_id: z.string().uuid().nullable().optional(),
  is_active: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateDoctorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid doctor update" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const supabase = await createClient();

    const { data: existing, error: fetchErr } = await supabase
      .from("doctors")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Doctor not found" }, { status: 404 });
    }

    const targetRoleType = input.role_type ?? existing.role_type;
    if (input.is_default_signatory) {
      await supabase
        .from("doctors")
        .update({ is_default_signatory: false })
        .eq("role_type", targetRoleType)
        .neq("id", id);
    }

    if (input.profile_id) {
      await supabase
        .from("doctors")
        .update({ profile_id: null })
        .eq("profile_id", input.profile_id)
        .neq("id", id);
    }

    const { data, error } = await supabase
      .from("doctors")
      .update({
        ...(input.full_name !== undefined && { full_name: input.full_name.trim() }),
        ...(input.credentials !== undefined && { credentials: input.credentials.trim() }),
        ...(input.role_type !== undefined && { role_type: input.role_type }),
        ...(input.prc_license_no !== undefined && {
          prc_license_no: input.prc_license_no.trim(),
        }),
        ...(input.ptr_no !== undefined && { ptr_no: input.ptr_no?.trim() || null }),
        ...(input.is_default_signatory !== undefined && {
          is_default_signatory: input.is_default_signatory,
        }),
        ...(input.profile_id !== undefined && { profile_id: input.profile_id }),
        ...(input.is_active !== undefined && { is_active: input.is_active }),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: "doctor_updated",
      entityType: "doctor",
      entityId: id,
      metadata: { full_name: data.full_name, role_type: data.role_type },
    });

    return NextResponse.json({ doctor: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update doctor" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;
  const supabase = await createClient();
  const { error } = await supabase.from("doctors").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAuditEvent(ctx, {
    action: "doctor_deleted",
    entityType: "doctor",
    entityId: id,
  });

  return NextResponse.json({ ok: true });
}
