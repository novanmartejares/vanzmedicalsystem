import { NextResponse } from "next/server";
import {
  canDoctorReviewExam,
  logAuditEvent,
  requireApiRole,
} from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  normalizePatientWithExams,
  type ApeResult,
  type PatientWithExams,
} from "@/types/database";

function summarizeApeCbc(ape: ApeResult): string | null {
  const hasCbc = Boolean(
    ape.hemoglobin || ape.hematocrit || ape.wbc || ape.rbc || ape.platelet_count
  );
  if (!hasCbc) return null;
  if (ape.lab_remarks && /anemia|leuko|thrombo|elevated|low|high/i.test(ape.lab_remarks)) {
    return ape.lab_remarks;
  }
  return "Normal";
}

function summarizeApeUrinalysis(ape: ApeResult): string | null {
  const hasUrine = Boolean(
    ape.urine_color || ape.urine_protein || ape.urine_sugar || ape.urine_wbc || ape.urine_rbc
  );
  if (!hasUrine) return null;
  const flags: string[] = [];
  if (ape.urine_sugar && !/^neg/i.test(ape.urine_sugar)) flags.push(`Sugar: ${ape.urine_sugar}`);
  if (ape.urine_protein && !/^neg/i.test(ape.urine_protein)) flags.push(`Protein: ${ape.urine_protein}`);
  if (flags.length > 0) return flags.join(", ");
  return "Normal";
}

function summarizeApeFecalysis(ape: ApeResult): string | null {
  if (ape.fecal_ova_parasites) return ape.fecal_ova_parasites;
  if (ape.fecal_color || ape.fecal_consistency) return "Normal";
  return null;
}

/**
 * POST /api/patients/sync-mer
 * Auto-populates MER X-Ray (xray_no, impression) and Lab summaries (CBC, Urinalysis, Fecalysis)
 * from already-uploaded X-Ray & APE Lab records. Strictly respects Encoder QC locks & Doctor specialty.
 */
export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  if (ctx.profile.role === "doctor" && !canDoctorReviewExam(ctx.doctor?.role_type, "mer")) {
    return NextResponse.json(
      { error: "Only Medical Examiners, Encoders, or Admins can sync MER summaries." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const patientId = body.patientId ? String(body.patientId) : null;
    const batchId = body.batchId ? String(body.batchId) : null;

    if (!patientId && !batchId) {
      return NextResponse.json(
        { error: "Provide either patientId or batchId." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const allRows: PatientWithExams[] = [];

    if (patientId) {
      const { data, error } = await supabase
        .from("patients")
        .select("*, ape_results(*), mer_results(*), xray_results(*)")
        .eq("id", patientId)
        .single();
      if (error || !data) {
        return NextResponse.json({ error: "Patient not found." }, { status: 404 });
      }
      allRows.push(data as PatientWithExams);
    } else if (batchId) {
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("patients")
          .select("*, ape_results(*), mer_results(*), xray_results(*)")
          .eq("batch_id", batchId)
          .range(from, from + 999);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allRows.push(...(data as PatientWithExams[]));
        if (data.length < 1000) break;
        from += 1000;
      }
    }

    const patients = allRows.map(normalizePatientWithExams);
    let syncedCount = 0;
    let skippedLockedCount = 0;
    let skippedNoMerCount = 0;

    for (const p of patients) {
      if (!p.mer) {
        skippedNoMerCount++;
        continue;
      }
      // Protect QC-approved MER records from silent overwrite
      if (p.mer.qc_status === "qc_approved") {
        skippedLockedCount++;
        continue;
      }
      if (!p.xray && !p.ape) continue;

      const patch: Record<string, unknown> = {};
      if (p.xray) {
        if (p.xray.xray_no) patch.chest_xray_no = p.xray.xray_no;
        if (p.xray.impression) patch.chest_xray_impression = p.xray.impression;
      }
      if (p.ape) {
        const cbc = summarizeApeCbc(p.ape);
        const uri = summarizeApeUrinalysis(p.ape);
        const fec = summarizeApeFecalysis(p.ape);
        if (cbc) patch.lab_cbc = cbc;
        if (uri) patch.lab_urinalysis = uri;
        if (fec) patch.lab_fecalysis = fec;
      }

      if (Object.keys(patch).length === 0) continue;

      const { error } = await supabase
        .from("mer_results")
        .update(patch)
        .eq("id", p.mer.id);

      if (!error) syncedCount++;
    }

    await logAuditEvent(ctx, {
      action: "mer_auto_synced",
      entityType: patientId ? "patient" : "compliance_batch",
      entityId: patientId ?? batchId,
      metadata: {
        synced_count: syncedCount,
        skipped_locked_count: skippedLockedCount,
        skipped_no_mer_count: skippedNoMerCount,
      },
    });

    return NextResponse.json({
      ok: true,
      syncedCount,
      skippedLockedCount,
      skippedNoMerCount,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to sync MER summaries" },
      { status: 500 }
    );
  }
}
