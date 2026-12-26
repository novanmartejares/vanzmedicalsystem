import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * GET /api/doctors/[id]/signature
 * Streams the doctor's signature PNG ONLY to Admins or the doctor viewing their own profile.
 * Encoders and other doctors are strictly denied (403).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;

  if (ctx.profile.role === "doctor" && ctx.doctor?.id !== id) {
    return NextResponse.json(
      { error: "Doctors may only preview their own digital signature." },
      { status: 403 }
    );
  }

  try {
    const admin = createAdminClient();
    const { data: doctor, error: dErr } = await admin
      .from("doctors")
      .select("signature_storage_path")
      .eq("id", id)
      .single();

    if (dErr || !doctor?.signature_storage_path) {
      return NextResponse.json({ error: "No signature uploaded" }, { status: 404 });
    }

    const { data: blob, error: dlErr } = await admin.storage
      .from("doctor-signatures")
      .download(doctor.signature_storage_path);

    if (dlErr || !blob) {
      return NextResponse.json({ error: "Signature asset not found" }, { status: 404 });
    }

    const arrayBuf = await blob.arrayBuffer();
    const contentType = doctor.signature_storage_path.endsWith(".jpg") ||
      doctor.signature_storage_path.endsWith(".jpeg")
      ? "image/jpeg"
      : "image/png";

    return new NextResponse(Buffer.from(arrayBuf), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load signature" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/doctors/[id]/signature
 * Admin-only upload/replacement of doctor digital signature PNG/JPG into private storage.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const { id } = await context.params;
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Signature PNG/JPG file is required" }, { status: 400 });
    }

    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        { error: "Only PNG, JPEG, or WebP signature images are supported." },
        { status: 400 }
      );
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Signature image must be under 5 MB." },
        { status: 400 }
      );
    }

    const ext = file.type === "image/jpeg" ? "jpg" : "png";
    const storagePath = `signatures/${id}_${Date.now()}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const admin = createAdminClient();
    const { error: upErr } = await admin.storage
      .from("doctor-signatures")
      .upload(storagePath, bytes, {
        contentType: file.type,
        upsert: true,
      });

    if (upErr) {
      return NextResponse.json({ error: upErr.message }, { status: 500 });
    }

    const { data: doctor, error: updErr } = await admin
      .from("doctors")
      .update({ signature_storage_path: storagePath })
      .eq("id", id)
      .select("*")
      .single();

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    await logAuditEvent(ctx, {
      action: "doctor_signature_uploaded",
      entityType: "doctor",
      entityId: id,
      metadata: { storage_path: storagePath },
    });

    return NextResponse.json({ doctor });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to upload signature" },
      { status: 500 }
    );
  }
}
