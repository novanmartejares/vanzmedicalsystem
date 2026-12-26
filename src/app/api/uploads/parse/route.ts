import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  buildPatientMatcher,
  parseApeLabWorkbook,
  parseComplianceWorkbook,
  parseMerWorkbook,
  parseXrayWorkbook,
  type MatchablePatient,
} from "@/lib/parsers";

export const runtime = "nodejs";

type UploadKind = "compliance" | "ape" | "mer_ape" | "mer_peme" | "xray";

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const uploadType = String(formData.get("uploadType") ?? "") as UploadKind;
    const batchId = formData.get("batchId") ? String(formData.get("batchId")) : null;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Excel file (.xlsx or .xls) is required." }, { status: 400 });
    }

    if (!["compliance", "ape", "mer_ape", "mer_peme", "xray"].includes(uploadType)) {
      return NextResponse.json({ error: "Unsupported uploadType." }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    if (uploadType === "compliance") {
      const parsed = parseComplianceWorkbook(bytes, file.name.replace(/\.(xlsx|xls)$/i, ""));
      return NextResponse.json({
        uploadType,
        filename: file.name,
        metadata: parsed.metadata,
        totalValid: parsed.patients.length,
        skippedRows: parsed.skippedRows,
        warnings: parsed.warnings,
        patients: parsed.patients,
      });
    }

    // For exam uploads (APE, MER, X-Ray), load patients from the active/selected batch for match reconciliation
    const supabase = await createClient();
    let targetBatchId = batchId;
    if (!targetBatchId) {
      const { data: activeBatch } = await supabase
        .from("compliance_batches")
        .select("id")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      targetBatchId = activeBatch?.id ?? null;
    }

    if (!targetBatchId) {
      return NextResponse.json(
        { error: "No active Compliance batch found. Please upload a Compliance Report first." },
        { status: 400 }
      );
    }

    // Load all patients in the batch (paginated in 1000-row slices to cover 1,500+ patients!)
    const batchPatients: MatchablePatient[] = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data, error } = await supabase
        .from("patients")
        .select("id, employee_name, normalized_name, hmo_no, employee_no, id_no, row_no")
        .eq("batch_id", targetBatchId)
        .order("row_no", { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw error;
      if (!data || data.length === 0) break;
      batchPatients.push(...(data as MatchablePatient[]));
      if (data.length < pageSize) break;
      from += pageSize;
    }

    const matcher = buildPatientMatcher(batchPatients);

    if (uploadType === "ape") {
      const parsed = parseApeLabWorkbook(bytes);
      const reconciled = parsed.rows.map((row) => ({
        row,
        match: matcher({
          name: row.patientName,
          hmoNo: row.hmoNo,
          employeeNo: row.idNo,
        }),
      }));
      return NextResponse.json({
        uploadType,
        batchId: targetBatchId,
        filename: file.name,
        metadata: parsed.metadata,
        skippedBlankSlots: parsed.skippedBlankSlots,
        warnings: parsed.warnings,
        reconciled,
        patientOptions: batchPatients.map((p) => ({
          id: p.id,
          label: `${p.employee_name}${p.hmo_no ? ` (HMO: ${p.hmo_no})` : ""}`,
        })),
      });
    }

    if (uploadType === "xray") {
      const parsed = parseXrayWorkbook(bytes);
      const reconciled = parsed.rows.map((row) => ({
        row,
        match: matcher({
          name: row.patientName,
          hmoNo: row.hmoNo,
          employeeNo: row.idNo,
        }),
      }));
      return NextResponse.json({
        uploadType,
        batchId: targetBatchId,
        filename: file.name,
        metadata: parsed.metadata,
        skippedBlankSlots: parsed.skippedBlankSlots,
        warnings: parsed.warnings,
        reconciled,
        patientOptions: batchPatients.map((p) => ({
          id: p.id,
          label: `${p.employee_name}${p.hmo_no ? ` (HMO: ${p.hmo_no})` : ""}`,
        })),
      });
    }

    // MER (APE or PEME)
    const forcedType = uploadType === "mer_peme" ? "PEME" : "APE";
    const parsed = parseMerWorkbook(bytes, forcedType);
    const reconciled = parsed.rows.map((row) => ({
      row,
      match: matcher({
        name: row.patientName,
        hmoNo: row.hmoAccountNo,
        employeeNo: row.employeeNo,
      }),
    }));

    return NextResponse.json({
      uploadType,
      detectedType: parsed.detectedType,
      batchId: targetBatchId,
      filename: file.name,
      metadata: parsed.metadata,
      skippedBlankSlots: parsed.skippedBlankSlots,
      warnings: parsed.warnings,
      reconciled,
      patientOptions: batchPatients.map((p) => ({
        id: p.id,
        label: `${p.employee_name}${p.hmo_no ? ` (HMO: ${p.hmo_no})` : ""}`,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to parse Excel workbook" },
      { status: 400 }
    );
  }
}
