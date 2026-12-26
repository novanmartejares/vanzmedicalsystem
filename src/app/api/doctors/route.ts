import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const createDoctorSchema = z.object({
  full_name: z.string().min(2, "Doctor name is required"),
  credentials: z.string().default(""),
  role_type: z.enum(["pathologist", "medtech", "radiologist", "medical_examiner"]),
  prc_license_no: z.string().default(""),
  ptr_no: z.string().nullable().optional(),
  is_default_signatory: z.boolean().default(false),
  profile_id: z.string().uuid().nullable().optional(),
  is_active: z.boolean().default(true),
});

export async function GET() {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("doctors")
    .select("*")
    .order("role_type", { ascending: true })
    .order("is_default_signatory", { ascending: false })
    .order("full_name", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ doctors: data ?? [] });
}

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const parsed = createDoctorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid doctor payload" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const supabase = await createClient();

    if (input.is_default_signatory) {
      await supabase
        .from("doctors")
        .update({ is_default_signatory: false })
        .eq("role_type", input.role_type);
    }

    if (input.profile_id) {
      await supabase
        .from("doctors")
        .update({ profile_id: null })
        .eq("profile_id", input.profile_id);
    }

    const { data, error } = await supabase
      .from("doctors")
      .insert({
        full_name: input.full_name.trim(),
        credentials: input.credentials.trim(),
        role_type: input.role_type,
        prc_license_no: input.prc_license_no.trim(),
        ptr_no: input.ptr_no?.trim() || null,
        is_default_signatory: input.is_default_signatory,
        profile_id: input.profile_id ?? null,
        is_active: input.is_active,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: "doctor_created",
      entityType: "doctor",
      entityId: data.id,
      metadata: { full_name: data.full_name, role_type: data.role_type },
    });

    return NextResponse.json({ doctor: data }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create doctor" },
      { status: 500 }
    );
  }
}
