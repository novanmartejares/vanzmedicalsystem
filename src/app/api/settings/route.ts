import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const updateSettingsSchema = z.object({
  clinic_name: z.string().min(2),
  clinic_address: z.string().min(2),
  clinic_contact: z.string().min(2),
  clinic_email: z.string().email(),
  default_peme_disclaimer: z.string().nullable().optional(),
});

export async function GET() {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const supabase = await createClient();
  const [{ data: settings }, { data: lookups }] = await Promise.all([
    supabase.from("clinic_settings").select("*").eq("id", 1).maybeSingle(),
    supabase
      .from("reference_lookups")
      .select("*")
      .order("category", { ascending: true })
      .order("sort_order", { ascending: true }),
  ]);

  let auditLogs = null;
  if (ctx.profile.role === "admin") {
    const { data: logs } = await supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    auditLogs = logs ?? [];
  }

  return NextResponse.json({
    settings,
    lookups: lookups ?? [],
    auditLogs,
  });
}

export async function PATCH(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid settings payload" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("clinic_settings")
      .upsert(
        {
          id: 1,
          clinic_name: parsed.data.clinic_name.trim(),
          clinic_address: parsed.data.clinic_address.trim(),
          clinic_contact: parsed.data.clinic_contact.trim(),
          clinic_email: parsed.data.clinic_email.trim(),
          default_peme_disclaimer: parsed.data.default_peme_disclaimer ?? null,
          updated_by: ctx.userId,
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: "settings_updated",
      entityType: "clinic_settings",
      entityId: "1",
      metadata: { clinic_name: data.clinic_name },
    });

    return NextResponse.json({ settings: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save settings" },
      { status: 500 }
    );
  }
}
