import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { buildBulkPatientsZip, type ZipPasswordMode } from "@/lib/pdf";
import { loadExportContext } from "@/lib/pdf/export-loader";
import {
  normalizePatientWithExams,
  type PatientWithExams,
} from "@/types/database";

export const runtime = "nodejs";

export async function POST(request: Request) {
  // Strictly Admin or Encoder only (Doctors are blocked with 403)
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const patientIds = Array.isArray(body.patientIds)
      ? body.patientIds.map(String).filter(Boolean)
      : [];

    if (patientIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one patient to export." },
        { status: 400 }
      );
    }

    if (patientIds.length > 200) {
      return NextResponse.json(
        { error: "Bulk export is limited to 200 patients per ZIP archive." },
        { status: 400 }
      );
    }

    // Admin-only override; strictly ignored for encoders
    const includePending =
      ctx.profile.role === "admin" && body.includePending === true;

    const rawMode = String(body.passwordMode ?? "none") as ZipPasswordMode;
    const passwordMode: ZipPasswordMode = ["none", "hmo", "birthdate", "custom"].includes(
      rawMode
    )
      ? rawMode
      : "none";
    const customPassword =
      typeof body.customPassword === "string" ? body.customPassword : null;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("patients")
      .select("*, ape_results(*), mer_results(*), xray_results(*)")
      .in("id", patientIds)
      .order("employee_name", { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const patients =
      (data as PatientWithExams[] | null)?.map(normalizePatientWithExams) ?? [];

    if (patients.length === 0) {
      return NextResponse.json(
        { error: "No matching patients found." },
        { status: 404 }
      );
    }

    // Enforce strict QC approval check for encoders (and default for admins)
    if (!includePending) {
      const unapproved = patients.filter((p) => !p.isReadyForRelease);
      if (unapproved.length > 0) {
        const sampleNames = unapproved
          .slice(0, 5)
          .map((p) => p.employee_name)
          .join(", ");
        return NextResponse.json(
          {
            error: `Bulk export blocked: ${unapproved.length} selected patient(s) are missing QC approval across APE, MER, and X-Ray (${sampleNames}${unapproved.length > 5 ? "..." : ""}).`,
          },
          { status: 403 }
        );
      }
    }

    const exportable = patients.filter((p) => p.ape || p.mer || p.xray);
    if (exportable.length === 0) {
      return NextResponse.json(
        { error: "Selected patients have no encoded exam results." },
        { status: 400 }
      );
    }

    const loader = await loadExportContext();
    const bundles = await Promise.all(
      exportable.map((p) => loader.buildBundleInput(p))
    );
    const { filename, buffer, patientCount, isEncrypted } =
      await buildBulkPatientsZip(
        bundles,
        String(body.archiveName ?? "MEDICAL_RESULTS_BULK_EXPORT"),
        { mode: passwordMode, customPassword }
      );

    await logAuditEvent(ctx, {
      action: "zip_download_bulk",
      entityType: "patient_bulk_export",
      entityId: null,
      metadata: {
        filename,
        patient_count: patientCount,
        patient_ids: exportable.map((p) => p.id),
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
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate bulk ZIP" },
      { status: 500 }
    );
  }
}
