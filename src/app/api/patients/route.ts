import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import type { ComplianceBatch, MerExamType, QcStatus } from "@/types/database";

interface RpcPatientRow {
  id: string;
  batch_id: string;
  row_no: number | null;
  employee_name: string;
  normalized_name: string;
  company: string | null;
  employee_no: string | null;
  age: number | null;
  gender: string | null;
  hmo_no: string | null;
  exam_date: string | null;
  package_tests: string | null;
  additional_tests: string | null;
  compliance_status: string;
  remarks: string | null;
  ape_id: string | null;
  ape_qc_status: QcStatus | null;
  ape_qc_notes: string | null;
  mer_id: string | null;
  mer_type: MerExamType | null;
  mer_qc_status: QcStatus | null;
  mer_qc_notes: string | null;
  xray_id: string | null;
  xray_qc_status: QcStatus | null;
  xray_qc_notes: string | null;
  is_ready_for_release: boolean;
  has_flagged_exam: boolean;
  total_count: number;
}

interface RpcKpisResult {
  totalPatients: number;
  apeUploaded: number;
  apeApproved: number;
  merUploaded: number;
  merApproved: number;
  xrayUploaded: number;
  xrayApproved: number;
  flaggedCount: number;
  readyForRelease: number;
  companies: string[];
}

export async function GET(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { searchParams } = new URL(request.url);
  const batchIdParam = searchParams.get("batchId");
  const search = (searchParams.get("search") ?? "").trim();
  const company = (searchParams.get("company") ?? "").trim();
  const filter = searchParams.get("filter") ?? "all";
  const includeBatches = searchParams.get("includeBatches") === "true";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") ?? 25)));
  const offset = (page - 1) * pageSize;

  const supabase = await createClient();

  let batches: ComplianceBatch[] | undefined;
  let batchId = batchIdParam;

  if (includeBatches || !batchId) {
    const { data: batchRows } = await supabase
      .from("compliance_batches")
      .select("id, company_name, exam_period, total_patients, is_active, created_at")
      .order("created_at", { ascending: false });

    const list = (batchRows ?? []) as ComplianceBatch[];
    if (includeBatches) batches = list;
    if (!batchId) {
      const active = list.find((b) => b.is_active) ?? list[0];
      batchId = active?.id ?? null;
    }
  }

  if (!batchId) {
    return NextResponse.json({
      batchId: null,
      ...(batches ? { batches } : {}),
      patients: [],
      total: 0,
      page,
      pageSize,
      companies: [],
      kpis: {
        totalPatients: 0,
        apeUploaded: 0,
        apeApproved: 0,
        merUploaded: 0,
        merApproved: 0,
        xrayUploaded: 0,
        xrayApproved: 0,
        flaggedCount: 0,
        readyForRelease: 0,
      },
    });
  }

  // Run lightweight Postgres KPI aggregate + SQL-paginated query in parallel (2-5ms total in DB!)
  const [kpiRes, pageRes] = await Promise.all([
    supabase.rpc("get_batch_kpis", { p_batch_id: batchId }),
    supabase.rpc("query_batch_patients", {
      p_batch_id: batchId,
      p_search: search,
      p_company: company,
      p_filter: filter,
      p_limit: pageSize,
      p_offset: offset,
    }),
  ]);

  if (kpiRes.error) {
    return NextResponse.json({ error: kpiRes.error.message }, { status: 500 });
  }
  if (pageRes.error) {
    return NextResponse.json({ error: pageRes.error.message }, { status: 500 });
  }

  const kpiRaw = (kpiRes.data ?? {}) as Partial<RpcKpisResult>;
  const rows = (pageRes.data ?? []) as RpcPatientRow[];
  const total = rows.length > 0 ? Number(rows[0].total_count ?? 0) : 0;

  // Shape into lightweight NormalizedPatientRow-compatible summary objects (~6 KB total per page!)
  const patients = rows.map((r) => ({
    id: r.id,
    batch_id: r.batch_id,
    row_no: r.row_no,
    employee_name: r.employee_name,
    normalized_name: r.normalized_name,
    company: r.company,
    employee_no: r.employee_no,
    age: r.age,
    gender: r.gender,
    hmo_no: r.hmo_no,
    exam_date: r.exam_date,
    package_tests: r.package_tests,
    additional_tests: r.additional_tests,
    compliance_status: r.compliance_status,
    remarks: r.remarks,
    ape: r.ape_id
      ? { id: r.ape_id, qc_status: r.ape_qc_status, qc_notes: r.ape_qc_notes }
      : null,
    mer: r.mer_id
      ? {
          id: r.mer_id,
          mer_type: r.mer_type,
          qc_status: r.mer_qc_status,
          qc_notes: r.mer_qc_notes,
        }
      : null,
    xray: r.xray_id
      ? { id: r.xray_id, qc_status: r.xray_qc_status, qc_notes: r.xray_qc_notes }
      : null,
    isReadyForRelease: Boolean(r.is_ready_for_release),
    hasFlaggedExam: Boolean(r.has_flagged_exam),
  }));

  return NextResponse.json({
    batchId,
    ...(batches ? { batches } : {}),
    patients,
    total,
    page,
    pageSize,
    companies: Array.isArray(kpiRaw.companies) ? kpiRaw.companies : [],
    kpis: {
      totalPatients: Number(kpiRaw.totalPatients ?? 0),
      apeUploaded: Number(kpiRaw.apeUploaded ?? 0),
      apeApproved: Number(kpiRaw.apeApproved ?? 0),
      merUploaded: Number(kpiRaw.merUploaded ?? 0),
      merApproved: Number(kpiRaw.merApproved ?? 0),
      xrayUploaded: Number(kpiRaw.xrayUploaded ?? 0),
      xrayApproved: Number(kpiRaw.xrayApproved ?? 0),
      flaggedCount: Number(kpiRaw.flaggedCount ?? 0),
      readyForRelease: Number(kpiRaw.readyForRelease ?? 0),
    },
  });
}
