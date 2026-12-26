import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const createUserSchema = z.object({
  email: z.string().email("Valid email address is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  full_name: z.string().min(2, "Full name is required"),
  role: z.enum(["admin", "doctor", "encoder"]),
  doctor_id: z.string().uuid().nullable().optional(),
});

export async function GET() {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const admin = createAdminClient();
    const [{ data: profiles, error: pErr }, { data: doctors, error: dErr }] =
      await Promise.all([
        admin
          .from("profiles")
          .select("*")
          .order("created_at", { ascending: false }),
        admin
          .from("doctors")
          .select("id, profile_id, full_name, credentials, role_type, prc_license_no, is_active")
          .order("full_name", { ascending: true }),
      ]);

    if (pErr) throw pErr;
    if (dErr) throw dErr;

    const doctorByProfile = new Map(
      (doctors ?? [])
        .filter((d) => d.profile_id)
        .map((d) => [d.profile_id as string, d])
    );

    const enriched = (profiles ?? []).map((p) => ({
      ...p,
      linked_doctor: doctorByProfile.get(p.id) ?? null,
    }));

    return NextResponse.json({ users: enriched, doctors: doctors ?? [] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list users" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid user payload" },
        { status: 400 }
      );
    }

    const { email, password, full_name, role, doctor_id } = parsed.data;
    const admin = createAdminClient();

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: email.trim().toLowerCase(),
      password,
      email_confirm: true,
      app_metadata: { role },
      user_metadata: { full_name: full_name.trim() },
    });

    if (createErr || !created.user) {
      return NextResponse.json(
        { error: createErr?.message ?? "Failed to create auth user" },
        { status: 400 }
      );
    }

    const userId = created.user.id;

    // Ensure profile row matches requested role & full_name
    const { data: profile, error: profErr } = await admin
      .from("profiles")
      .upsert(
        {
          id: userId,
          email: email.trim().toLowerCase(),
          full_name: full_name.trim(),
          role,
          is_active: true,
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    if (role === "doctor" && doctor_id) {
      await admin
        .from("doctors")
        .update({ profile_id: null })
        .eq("profile_id", userId);
      await admin
        .from("doctors")
        .update({ profile_id: userId })
        .eq("id", doctor_id);
    }

    await logAuditEvent(ctx, {
      action: "user_created",
      entityType: "profile",
      entityId: userId,
      metadata: { email: profile.email, role, doctor_id: doctor_id ?? null },
    });

    return NextResponse.json({ user: profile }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create user" },
      { status: 500 }
    );
  }
}
