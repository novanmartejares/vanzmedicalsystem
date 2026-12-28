import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  buildSinglePatientZip,
  type ZipPasswordMode,
} from "@/lib/pdf";
import { loadExportContext } from "@/lib/pdf/export-loader";
import {
  normalizePatientWithExams,
  type PatientWithExams,
} from "@/types/database";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  // Strictly Admin or Encoder only (Doctors are blocked with 403)
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    // Admin-only override to include pending exams; NEVER honored for encoders
    const includePending =
      ctx.profile.role === "admin" && searchParams.get("includePending") === "true";

    const rawMode = (searchParams.get("passwordMode") ?? "none") as ZipPasswordMode;
    const passwordMode: ZipPasswordMode = ["none", "hmo", "birthdate", "custom"].includes(
      rawMode
    )
      ? rawMode
      : "none";
    const customPassword = searchParams.get("customPassword") ?? null;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("patients")
      .select("*, ape_results(*), mer_results(*), xray_results(*)")
      .eq("id", id)
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Patient not found." }, { status: 404 });
    }

    const patient = normalizePatientWithExams(data as PatientWithExams);

    if (!includePending && !patient.isReadyForRelease) {
      const missing: string[] = [];
      if (patient.ape?.qc_status !== "qc_approved") {
        missing.push(`APE Lab (${patient.ape?.qc_status ?? "missing"})`);
      }
      if (patient.mer?.qc_status !== "qc_approved") {
        missing.push(`MER (${patient.mer?.qc_status ?? "missing"})`);
      }
      if (patient.xray?.qc_status !== "qc_approved") {
        missing.push(`Chest X-Ray (${patient.xray?.qc_status ?? "missing"})`);
      }

      return NextResponse.json(
        {
          error: `Release blocked: all three exams must be QC-approved before download. Pending/missing: ${missing.join(", ")}.`,
        },
        { status: 403 }
      );
    }

    if (!patient.ape && !patient.mer && !patient.xray) {
      return NextResponse.json(
        { error: "This patient has no encoded exam results to export." },
        { status: 400 }
      );
    }

    const loader = await loadExportContext();
    const bundleInput = await loader.buildBundleInput(patient);
    const { filename, buffer, includedFiles, isEncrypted, passwordHint } =
      await buildSinglePatientZip(bundleInput, {
        mode: passwordMode,
        customPassword,
      });

    await logAuditEvent(ctx, {
      action: "zip_download_single",
      entityType: "patient",
      entityId: patient.id,
      metadata: {
        employee_name: patient.employee_name,
        filename,
        included_files: includedFiles,
        include_pending_override: includePending,
        encrypted: isEncrypted,
        password_mode: passwordMode,
      },
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buffer.length),
        "X-Zip-Protected": isEncrypted ? "true" : "false",
        "X-Zip-Password-Hint": passwordHint,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate patient ZIP" },
      { status: 500 }
    );
  }
}
