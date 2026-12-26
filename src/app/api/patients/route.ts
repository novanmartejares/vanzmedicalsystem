import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  normalizePatientWithExams,
  type PatientWithExams,
} from "@/types/database";

export async function GET(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { searchParams } = new URL(request.url);
  const batchIdParam = searchParams.get("batchId");
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();
  const company = (searchParams.get("company") ?? "").trim();
  const filter = searchParams.get("filter") ?? "all"; // all | ready | flagged | missing_any | missing_ape | missing_mer | missing_xray | pending_qc
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") ?? 25)));

  const supabase = await createClient();

  let batchId = batchIdParam;
  if (!batchId) {
    const { data: activeBatch } = await supabase
      .from("compliance_batches")
      .select("id")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (activeBatch?.id) {
      batchId = activeBatch.id;
    } else {
      const { data: latestBatch } = await supabase
        .from("compliance_batches")
        .select("id")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      batchId = latestBatch?.id ?? null;
    }
  }

  if (!batchId) {
    return NextResponse.json({
      batchId: null,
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

  // Fetch batch patients with joined exams in 1000-row pages so KPIs & cross-exam filters are exact for 1,500+ patients
  const allRows: PatientWithExams[] = [];
  let from = 0;
  const sliceSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from("patients")
      .select("*, ape_results(*), mer_results(*), xray_results(*)")
      .eq("batch_id", batchId)
      .order("row_no", { ascending: true, nullsFirst: false })
      .order("employee_name", { ascending: true })
      .range(from, from + sliceSize - 1);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data || data.length === 0) break;
    allRows.push(...(data as PatientWithExams[]));
    if (data.length < sliceSize) break;
    from += sliceSize;
  }

  const normalized = allRows.map(normalizePatientWithExams);

  // Compute KPIs across full batch
  const companySet = new Set<string>();
  const kpis = {
    totalPatients: normalized.length,
    apeUploaded: 0,
    apeApproved: 0,
    merUploaded: 0,
    merApproved: 0,
    xrayUploaded: 0,
    xrayApproved: 0,
    flaggedCount: 0,
    readyForRelease: 0,
  };

  for (const p of normalized) {
    if (p.company) companySet.add(p.company);
    if (p.ape) {
      kpis.apeUploaded++;
      if (p.ape.qc_status === "qc_approved") kpis.apeApproved++;
    }
    if (p.mer) {
      kpis.merUploaded++;
      if (p.mer.qc_status === "qc_approved") kpis.merApproved++;
    }
    if (p.xray) {
      kpis.xrayUploaded++;
      if (p.xray.qc_status === "qc_approved") kpis.xrayApproved++;
    }
    if (p.hasFlaggedExam) kpis.flaggedCount++;
    if (p.isReadyForRelease) kpis.readyForRelease++;
  }

  // Apply search, company, and status filters
  const filtered = normalized.filter((p) => {
    if (company && p.company !== company) return false;
    if (search) {
      const hay = [
        p.employee_name,
        p.hmo_no,
        p.company,
        p.employee_no,
        p.compliance_status,
        p.remarks,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }

    switch (filter) {
      case "ready":
        return p.isReadyForRelease;
      case "flagged":
        return p.hasFlaggedExam;
      case "missing_any":
        return !p.ape || !p.mer || !p.xray;
      case "missing_ape":
        return !p.ape;
      case "missing_mer":
        return !p.mer;
      case "missing_xray":
        return !p.xray;
      case "pending_qc":
        return (
          p.ape?.qc_status === "pending_qc" ||
          p.mer?.qc_status === "pending_qc" ||
          p.xray?.qc_status === "pending_qc"
        );
      default:
        return true;
    }
  });

  const startIdx = (page - 1) * pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + pageSize);

  return NextResponse.json({
    batchId,
    patients: pageItems,
    total: filtered.length,
    page,
    pageSize,
    companies: [...companySet].sort(),
    kpis,
  });
}
