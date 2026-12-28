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
  type ParsedApeLabRow,
  type ParsedMerRow,
  type ParsedXrayRow,
} from "@/lib/parsers";

export const runtime = "nodejs";

type UploadKind = "compliance" | "ape" | "mer_ape" | "mer_peme" | "xray";

async function loadBatchPatients(batchId: string | null) {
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
    return {
      error:
        "No active Compliance batch found. Please upload a Compliance Report first.",
      targetBatchId: null,
      batchPatients: [] as MatchablePatient[],
    };
  }

  // Load all patients in the batch in 1000-row slices to support 1,500+ patients
  const batchPatients: MatchablePatient[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from("patients")
      .select(
        "id, employee_name, normalized_name, hmo_no, employee_no, id_no, row_no"
      )
      .eq("batch_id", targetBatchId)
      .order("row_no", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    batchPatients.push(...(data as MatchablePatient[]));
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return { error: null, targetBatchId, batchPatients };
}

function reconcileRows(
  uploadType: Exclude<UploadKind, "compliance">,
  rows: Array<ParsedApeLabRow | ParsedMerRow | ParsedXrayRow>,
  batchPatients: MatchablePatient[]
) {
  const matcher = buildPatientMatcher(batchPatients);

  return rows.map((row) => {
    if (uploadType === "mer_ape" || uploadType === "mer_peme") {
      const merRow = row as ParsedMerRow;
      return {
        row: merRow,
        match: matcher({
          name: merRow.patientName,
          hmoNo: merRow.hmoAccountNo,
          employeeNo: merRow.employeeNo,
        }),
      };
    }

    const labOrXray = row as ParsedApeLabRow | ParsedXrayRow;
    return {
      row: labOrXray,
      match: matcher({
        name: labOrXray.patientName,
        hmoNo: labOrXray.hmoNo,
        employeeNo: labOrXray.idNo,
      }),
    };
  });
}

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

    // Preferred fast path: browser already parsed the .xls/.xlsx locally and sends lightweight JSON rows
    // (completely avoids Next.js 10MB proxy truncation and Vercel's 4.5MB serverless body limit!)
    if (contentType.includes("application/json")) {
      const body = await request.json();
      const uploadType = String(body.uploadType ?? "") as UploadKind;
      const batchId = body.batchId ? String(body.batchId) : null;
      const filename = String(body.filename ?? "upload.xls");

      if (!["ape", "mer_ape", "mer_peme", "xray"].includes(uploadType)) {
        return NextResponse.json(
          { error: "Unsupported uploadType for JSON reconciliation." },
          { status: 400 }
        );
      }

      const { error, targetBatchId, batchPatients } = await loadBatchPatients(
        batchId
      );
      if (error || !targetBatchId) {
        return NextResponse.json({ error: error ?? "No active batch." }, { status: 400 });
      }

      const rows = Array.isArray(body.rows) ? body.rows : [];
      const reconciled = reconcileRows(
        uploadType as Exclude<UploadKind, "compliance">,
        rows,
        batchPatients
      );

      return NextResponse.json({
        uploadType,
        detectedType: body.detectedType ?? undefined,
        batchId: targetBatchId,
        filename,
        metadata: body.metadata ?? {},
        skippedBlankSlots: Number(body.skippedBlankSlots ?? 0),
        warnings: Array.isArray(body.warnings) ? body.warnings : [],
        reconciled,
        patientOptions: batchPatients.map((p) => ({
          id: p.id,
          label: `${p.employee_name}${p.hmo_no ? ` (HMO: ${p.hmo_no})` : ""}`,
        })),
      });
    }

    // Backwards-compatible fallback: multipart/form-data upload
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        {
          error:
            "Failed to read uploaded file body (file may exceed server FormData size limits). Please refresh the page so the app parses large .xls files locally in your browser.",
        },
        { status: 413 }
      );
    }

    const file = formData.get("file");
    const uploadType = String(formData.get("uploadType") ?? "") as UploadKind;
    const batchId = formData.get("batchId") ? String(formData.get("batchId")) : null;

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Excel file (.xlsx or .xls) is required." },
        { status: 400 }
      );
    }

    if (!["compliance", "ape", "mer_ape", "mer_peme", "xray"].includes(uploadType)) {
      return NextResponse.json({ error: "Unsupported uploadType." }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    if (uploadType === "compliance") {
      const parsed = parseComplianceWorkbook(
        bytes,
        file.name.replace(/\.(xlsx|xls)$/i, "")
      );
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

    const { error, targetBatchId, batchPatients } = await loadBatchPatients(batchId);
    if (error || !targetBatchId) {
      return NextResponse.json({ error: error ?? "No active batch." }, { status: 400 });
    }

    if (uploadType === "ape") {
      const parsed = parseApeLabWorkbook(bytes);
      return NextResponse.json({
        uploadType,
        batchId: targetBatchId,
        filename: file.name,
        metadata: parsed.metadata,
        skippedBlankSlots: parsed.skippedBlankSlots,
        warnings: parsed.warnings,
        reconciled: reconcileRows("ape", parsed.rows, batchPatients),
        patientOptions: batchPatients.map((p) => ({
          id: p.id,
          label: `${p.employee_name}${p.hmo_no ? ` (HMO: ${p.hmo_no})` : ""}`,
        })),
      });
    }

    if (uploadType === "xray") {
      const parsed = parseXrayWorkbook(bytes);
      return NextResponse.json({
        uploadType,
        batchId: targetBatchId,
        filename: file.name,
        metadata: parsed.metadata,
        skippedBlankSlots: parsed.skippedBlankSlots,
        warnings: parsed.warnings,
        reconciled: reconcileRows("xray", parsed.rows, batchPatients),
        patientOptions: batchPatients.map((p) => ({
          id: p.id,
          label: `${p.employee_name}${p.hmo_no ? ` (HMO: ${p.hmo_no})` : ""}`,
        })),
      });
    }

    const forcedType = uploadType === "mer_peme" ? "PEME" : "APE";
    const parsed = parseMerWorkbook(bytes, forcedType);
    return NextResponse.json({
      uploadType,
      detectedType: parsed.detectedType,
      batchId: targetBatchId,
      filename: file.name,
      metadata: parsed.metadata,
      skippedBlankSlots: parsed.skippedBlankSlots,
      warnings: parsed.warnings,
      reconciled: reconcileRows(uploadType, parsed.rows, batchPatients),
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
