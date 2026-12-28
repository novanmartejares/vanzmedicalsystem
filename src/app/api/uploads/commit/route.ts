import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  chunkArray,
  normalizeName,
  type ParsedApeLabRow,
  type ParsedComplianceMetadata,
  type ParsedCompliancePatient,
  type ParsedMerRow,
  type ParsedXrayRow,
} from "@/lib/parsers";
import type { Doctor } from "@/types/database";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const uploadType = String(body.uploadType ?? "");
    const supabase = await createClient();

    // 1. COMPLIANCE BATCH COMMIT (Chunked upserts of 150 rows)
    if (uploadType === "compliance") {
      const metadata = body.metadata as ParsedComplianceMetadata;
      const patients = (body.patients ?? []) as ParsedCompliancePatient[];
      const filename = String(body.filename ?? "compliance.xlsx");
      const existingBatchId = body.batchId ? String(body.batchId) : null;

      if (!patients.length) {
        return NextResponse.json(
          { error: "No valid patient rows provided to import." },
          { status: 400 }
        );
      }

      let batchId = existingBatchId;
      if (!batchId) {
        // Deactivate older active batches so new batch becomes primary active batch
        await supabase
          .from("compliance_batches")
          .update({ is_active: false })
          .eq("is_active", true);

        const { data: batch, error: bErr } = await supabase
          .from("compliance_batches")
          .insert({
            company_name: metadata?.companyName || "Imported Compliance Batch",
            company_email: metadata?.companyEmail || null,
            exam_period: metadata?.examPeriod || null,
            source_filename: filename,
            total_patients: patients.length,
            is_active: true,
            uploaded_by: ctx.userId,
          })
          .select("id")
          .single();

        if (bErr || !batch) {
          return NextResponse.json(
            { error: bErr?.message ?? "Failed to create compliance batch" },
            { status: 500 }
          );
        }
        batchId = batch.id;
      }

      const chunks = chunkArray(patients, 150);
      let importedCount = 0;

      for (const chunk of chunks) {
        const records = chunk.map((p) => ({
          batch_id: batchId,
          row_no: p.rowNo,
          employee_name: p.employeeName,
          normalized_name: p.normalizedName || normalizeName(p.employeeName),
          company: p.company,
          age: p.age,
          gender: p.gender,
          hmo_no: p.hmoNo,
          exam_date: p.examDate,
          package_tests: p.packageTests,
          additional_tests: p.additionalTests,
          compliance_status: p.complianceStatus || "PENDING",
          remarks: p.remarks,
          created_by: ctx.userId,
          updated_by: ctx.userId,
        }));

        const { error: upErr } = await supabase
          .from("patients")
          .upsert(records, {
            onConflict: "batch_id,normalized_name,COALESCE(hmo_no, '')",
            ignoreDuplicates: false,
          });

        // Fallback if Postgres expression unique index isn't directly targetable by PostgREST onConflict
        if (upErr) {
          const { error: insErr } = await supabase.from("patients").insert(records);
          if (insErr) {
            return NextResponse.json(
              {
                error: `Chunk import failed after ${importedCount} rows: ${insErr.message}`,
              },
              { status: 500 }
            );
          }
        }
        importedCount += chunk.length;
      }

      // Sync exact count on batch
      const { count } = await supabase
        .from("patients")
        .select("*", { count: "exact", head: true })
        .eq("batch_id", batchId);

      await supabase
        .from("compliance_batches")
        .update({ total_patients: count ?? importedCount })
        .eq("id", batchId);

      await logAuditEvent(ctx, {
        action: "compliance_upload",
        entityType: "compliance_batch",
        entityId: batchId,
        metadata: {
          filename,
          company_name: metadata?.companyName,
          imported_count: importedCount,
          chunks: chunks.length,
        },
      });

      return NextResponse.json({
        ok: true,
        batchId,
        importedCount,
        chunksProcessed: chunks.length,
      });
    }

    // Fetch default signatories for exam types
    const { data: doctors } = await supabase
      .from("doctors")
      .select("*")
      .eq("is_active", true);

    const findDefaultDoctor = (roleType: Doctor["role_type"]) =>
      (doctors as Doctor[] | null)?.find(
        (d) => d.role_type === roleType && d.is_default_signatory
      )?.id ??
      (doctors as Doctor[] | null)?.find((d) => d.role_type === roleType)?.id ??
      null;

    // Helper: block encoders from overwriting qc_approved rows
    async function filterLockedForEncoder(
      table: "ape_results" | "mer_results" | "xray_results",
      patientIds: string[]
    ): Promise<Set<string>> {
      if (ctx?.profile.role === "admin" || patientIds.length === 0) {
        return new Set();
      }
      const locked = new Set<string>();
      for (const idsChunk of chunkArray(patientIds, 150)) {
        const { data } = await supabase
          .from(table)
          .select("patient_id, qc_status")
          .in("patient_id", idsChunk)
          .eq("qc_status", "qc_approved");
        for (const r of data ?? []) {
          locked.add(r.patient_id as string);
        }
      }
      return locked;
    }

    // Helper: deduplicate by patientId (latest row wins) so Postgres ON CONFLICT never hits a row twice in one batch
    function dedupeByPatientId<T extends { patientId: string }>(list: T[]): T[] {
      const map = new Map<string, T>();
      for (const item of list) {
        if (item.patientId) map.set(item.patientId, item);
      }
      return [...map.values()];
    }

    // 2. APE LAB COMMIT
    if (uploadType === "ape") {
      const items = (body.items ?? []) as Array<{
        patientId: string;
        row: ParsedApeLabRow;
      }>;
      const validItems = dedupeByPatientId(items);
      const lockedSet = await filterLockedForEncoder(
        "ape_results",
        validItems.map((i) => i.patientId)
      );
      const writable = validItems.filter((i) => !lockedSet.has(i.patientId));

      const defaultMedtech = findDefaultDoctor("medtech");
      const defaultPathologist = findDefaultDoctor("pathologist");

      let importedCount = 0;
      for (const chunk of chunkArray(writable, 150)) {
        const records = chunk.map(({ patientId, row }) => ({
          patient_id: patientId,
          patient_no: row.patientNo,
          exam_date: row.examDate,
          requested_by: row.requestedBy,
          hemoglobin: row.hemoglobin,
          hematocrit: row.hematocrit,
          wbc: row.wbc,
          rbc: row.rbc,
          neutrophils: row.neutrophils,
          lymphocytes: row.lymphocytes,
          eosinophils: row.eosinophils,
          monocytes: row.monocytes,
          stabs: row.stabs,
          basophils: row.basophils,
          platelet_count: row.platelet_count,
          blood_type: row.blood_type,
          rh_type: row.rh_type,
          esr: row.esr,
          urine_color: row.urine_color,
          urine_turbidity: row.urine_turbidity,
          urine_specific_gravity: row.urine_specific_gravity,
          urine_reaction: row.urine_reaction,
          urine_protein: row.urine_protein,
          urine_sugar: row.urine_sugar,
          urine_rbc: row.urine_rbc,
          urine_wbc: row.urine_wbc,
          urine_amorphous: row.urine_amorphous,
          urine_epithelial_cells: row.urine_epithelial_cells,
          urine_bacteria: row.urine_bacteria,
          urine_uric_acid: row.urine_uric_acid,
          urine_mucus_thread: row.urine_mucus_thread,
          urine_calcium_oxalate: row.urine_calcium_oxalate,
          urine_yeast_cells: row.urine_yeast_cells,
          fecal_color: row.fecal_color,
          fecal_consistency: row.fecal_consistency,
          fecal_rbc: row.fecal_rbc,
          fecal_pus_cells: row.fecal_pus_cells,
          fecal_ova_parasites: row.fecal_ova_parasites,
          chemistry_results: row.chemistry_results ?? [],
          medtech_id: defaultMedtech,
          pathologist_id: defaultPathologist,
          qc_status: "pending_qc" as const,
          qc_notes: null,
          qc_approved_by: null,
          qc_approved_at: null,
          encoded_by: ctx.userId,
        }));

        const { error } = await supabase
          .from("ape_results")
          .upsert(records, { onConflict: "patient_id" });
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        importedCount += chunk.length;
      }

      await logAuditEvent(ctx, {
        action: "exam_upload",
        entityType: "ape_result",
        metadata: {
          imported_count: importedCount,
          skipped_locked_count: lockedSet.size,
        },
      });

      return NextResponse.json({
        ok: true,
        importedCount,
        skippedLockedCount: lockedSet.size,
      });
    }

    // 3. X-RAY COMMIT
    if (uploadType === "xray") {
      const items = (body.items ?? []) as Array<{
        patientId: string;
        row: ParsedXrayRow;
      }>;
      const validItems = dedupeByPatientId(items);
      const lockedSet = await filterLockedForEncoder(
        "xray_results",
        validItems.map((i) => i.patientId)
      );
      const writable = validItems.filter((i) => !lockedSet.has(i.patientId));
      const defaultRadiologist = findDefaultDoctor("radiologist");

      let importedCount = 0;
      for (const chunk of chunkArray(writable, 150)) {
        const records = chunk.map(({ patientId, row }) => ({
          patient_id: patientId,
          xray_no: row.xrayNo,
          exam_date: row.examDate,
          company: row.company,
          examination_type: row.examinationType || "CHEST PA",
          finding_code: row.findingCode,
          site_code: row.siteCode,
          site_label: row.siteLabel,
          findings: row.findings,
          impression: row.impression,
          radiologist_id: defaultRadiologist,
          qc_status: "pending_qc" as const,
          qc_notes: null,
          qc_approved_by: null,
          qc_approved_at: null,
          encoded_by: ctx.userId,
        }));

        const { error } = await supabase
          .from("xray_results")
          .upsert(records, { onConflict: "patient_id" });
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        importedCount += chunk.length;
      }

      await logAuditEvent(ctx, {
        action: "exam_upload",
        entityType: "xray_result",
        metadata: {
          imported_count: importedCount,
          skipped_locked_count: lockedSet.size,
        },
      });

      return NextResponse.json({
        ok: true,
        importedCount,
        skippedLockedCount: lockedSet.size,
      });
    }

    // 4. MER (APE / PEME) COMMIT
    if (uploadType === "mer_ape" || uploadType === "mer_peme") {
      const items = (body.items ?? []) as Array<{
        patientId: string;
        row: ParsedMerRow;
      }>;
      const validItems = dedupeByPatientId(items);
      const lockedSet = await filterLockedForEncoder(
        "mer_results",
        validItems.map((i) => i.patientId)
      );
      const writable = validItems.filter((i) => !lockedSet.has(i.patientId));
      const defaultExaminer = findDefaultDoctor("medical_examiner");

      let importedCount = 0;
      for (const chunk of chunkArray(writable, 150)) {
        const records = chunk.map(({ patientId, row }) => ({
          patient_id: patientId,
          mer_type: row.merType,
          exam_no: row.examNo,
          exam_date: row.examDate,
          company: row.company,
          address: row.address,
          civil_status: row.civilStatus,
          birth_date: row.birthDate,
          employee_no: row.employeeNo,
          hmo_account_no: row.hmoAccountNo,
          past_medical_history: row.pastMedicalHistory,
          present_illness: row.presentIllness,
          family_history: row.familyHistory,
          personal_social_history: row.personalSocialHistory,
          lmp: row.lmp,
          height_cm: row.heightCm,
          weight_kg: row.weightKg,
          bmi: row.bmi,
          pulse_rate: row.pulseRate,
          blood_pressure: row.bloodPressure,
          visual_acuity_right: row.visualAcuityRight,
          visual_acuity_left: row.visualAcuityLeft,
          physical_findings: row.physicalFindings,
          chest_xray_no: row.chestXrayNo,
          chest_xray_impression: row.chestXrayImpression,
          lab_cbc: row.labCbc,
          lab_urinalysis: row.labUrinalysis,
          lab_fecalysis: row.labFecalysis,
          lab_ecg: row.labEcg,
          lab_pap_smear: row.labPapSmear,
          lab_pregnancy_test: row.labPregnancyTest,
          lab_hbsag: row.labHbsag,
          lab_drug_test: row.labDrugTest,
          lab_additional_1_label: row.labAdditional1Label,
          lab_additional_1_result: row.labAdditional1Result,
          lab_additional_2_label: row.labAdditional2Label,
          lab_additional_2_result: row.labAdditional2Result,
          diagnoses: row.diagnoses,
          recommendations: row.recommendations,
          fitness_class: row.fitnessClass,
          include_covid_disclaimer: row.includeCovidDisclaimer,
          examiner_id: defaultExaminer,
          qc_status: "pending_qc" as const,
          qc_notes: null,
          qc_approved_by: null,
          qc_approved_at: null,
          encoded_by: ctx.userId,
        }));

        const { error } = await supabase
          .from("mer_results")
          .upsert(records, { onConflict: "patient_id" });
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        importedCount += chunk.length;
      }

      await logAuditEvent(ctx, {
        action: "exam_upload",
        entityType: "mer_result",
        metadata: {
          mer_type: uploadType === "mer_peme" ? "PEME" : "APE",
          imported_count: importedCount,
          skipped_locked_count: lockedSet.size,
        },
      });

      return NextResponse.json({
        ok: true,
        importedCount,
        skippedLockedCount: lockedSet.size,
      });
    }

    return NextResponse.json({ error: "Invalid uploadType" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Import commit failed" },
      { status: 500 }
    );
  }
}
