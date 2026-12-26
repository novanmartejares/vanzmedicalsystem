import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const updateUserSchema = z.object({
  full_name: z.string().min(2).optional(),
  role: z.enum(["admin", "doctor", "encoder"]).optional(),
  is_active: z.boolean().optional(),
  doctor_id: z.string().uuid().nullable().optional(),
  new_password: z.string().min(8).optional(),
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
    const parsed = updateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update payload" },
        { status: 400 }
      );
    }

    const { full_name, role, is_active, doctor_id, new_password } = parsed.data;

    // Prevent admin from locking themselves out
    if (id === ctx.userId) {
      if (is_active === false) {
        return NextResponse.json(
          { error: "You cannot deactivate your own admin account." },
          { status: 400 }
        );
      }
      if (role && role !== "admin") {
        return NextResponse.json(
          { error: "You cannot demote your own admin account." },
          { status: 400 }
        );
      }
    }

    const admin = createAdminClient();

    // Update Supabase Auth metadata / password / ban status if changed
    const authUpdates: {
      app_metadata?: Record<string, unknown>;
      user_metadata?: Record<string, unknown>;
      password?: string;
      ban_duration?: string;
    } = {};

    if (role) authUpdates.app_metadata = { role };
    if (full_name) authUpdates.user_metadata = { full_name: full_name.trim() };
    if (new_password) authUpdates.password = new_password;
    if (is_active !== undefined) {
      authUpdates.ban_duration = is_active ? "none" : "876000h";
    }

    if (Object.keys(authUpdates).length > 0) {
      const { error: authErr } = await admin.auth.admin.updateUserById(
        id,
        authUpdates
      );
      if (authErr) {
        return NextResponse.json({ error: authErr.message }, { status: 400 });
      }
    }

    const profilePatch: Record<string, unknown> = {};
    if (full_name !== undefined) profilePatch.full_name = full_name.trim();
    if (role !== undefined) profilePatch.role = role;
    if (is_active !== undefined) profilePatch.is_active = is_active;

    const { data: updated, error: profErr } = await admin
      .from("profiles")
      .update(profilePatch)
      .eq("id", id)
      .select("*")
      .single();

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 500 });
    }

    // Handle doctor profile linking
    if (role && role !== "doctor") {
      await admin.from("doctors").update({ profile_id: null }).eq("profile_id", id);
    } else if (doctor_id !== undefined) {
      await admin.from("doctors").update({ profile_id: null }).eq("profile_id", id);
      if (doctor_id) {
        await admin
          .from("doctors")
          .update({ profile_id: id })
          .eq("id", doctor_id);
      }
    }

    await logAuditEvent(ctx, {
      action: "user_updated",
      entityType: "profile",
      entityId: id,
      metadata: {
        role: updated.role,
        is_active: updated.is_active,
        doctor_id: doctor_id ?? null,
        password_reset: Boolean(new_password),
      },
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update user" },
      { status: 500 }
    );
  }
}
