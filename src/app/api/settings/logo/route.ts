import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Logo image file is required" }, { status: 400 });
    }

    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      return NextResponse.json(
        { error: "Only PNG, JPEG, or WebP logos are supported." },
        { status: 400 }
      );
    }

    const ext = file.type === "image/jpeg" ? "jpg" : "png";
    const storagePath = `logos/clinic_logo_${Date.now()}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const admin = createAdminClient();
    const { error: upErr } = await admin.storage
      .from("clinic-assets")
      .upload(storagePath, bytes, { contentType: file.type, upsert: true });

    if (upErr) {
      return NextResponse.json({ error: upErr.message }, { status: 500 });
    }

    const { data: settings, error: updErr } = await admin
      .from("clinic_settings")
      .update({ logo_storage_path: storagePath, updated_by: ctx.userId })
      .eq("id", 1)
      .select("*")
      .single();

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    await logAuditEvent(ctx, {
      action: "clinic_logo_updated",
      entityType: "clinic_settings",
      entityId: "1",
      metadata: { logo_storage_path: storagePath },
    });

    return NextResponse.json({ settings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to upload logo" },
      { status: 500 }
    );
  }
}
