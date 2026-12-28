import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { sanitizeFilename } from "@/lib/parsers/utils";
import {
  normalizePatientWithExams,
  type ClinicSettings,
  type ComplianceBatch,
  type PatientWithExams,
} from "@/types/database";

export const runtime = "nodejs";

/**
 * GET /api/exports/summary?batchId=...
 * Generates a 2-sheet Corporate Summary Excel (.xlsx) workbook:
 *  - Sheet 1: "Summary For Printing" (clinic header + clinical summary per employee)
 *  - Sheet 2: "COMPLIANCE UPDATED" (master compliance roster with live QC & release statuses)
 */
export async function GET(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    let batchId = searchParams.get("batchId");
    const supabase = await createClient();

    let batch: ComplianceBatch | null = null;
    if (batchId) {
      const { data } = await supabase
        .from("compliance_batches")
        .select("*")
        .eq("id", batchId)
        .maybeSingle<ComplianceBatch>();
      batch = data ?? null;
    } else {
      const { data } = await supabase
        .from("compliance_batches")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<ComplianceBatch>();
      batch = data ?? null;
      batchId = batch?.id ?? null;
    }

    if (!batch || !batchId) {
      return NextResponse.json(
        { error: "No compliance batch found to export." },
        { status: 404 }
      );
    }

    const { data: clinicRow } = await supabase
      .from("clinic_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle<ClinicSettings>();

    // Fetch all patients with exams in 1000-row slices
    const allRows: PatientWithExams[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from("patients")
        .select("*, ape_results(*), mer_results(*), xray_results(*)")
        .eq("batch_id", batchId)
        .order("row_no", { ascending: true, nullsFirst: false })
        .order("employee_name", { ascending: true })
        .range(from, from + 999);

      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...(data as PatientWithExams[]));
      if (data.length < 1000) break;
      from += 1000;
    }

    const patients = allRows.map(normalizePatientWithExams);

    // Sheet 1: Summary For Printing
    const summaryAoa: Array<Array<string | number | null>> = [
      [clinicRow?.clinic_name ?? "STO. DOMINGO DIAGNOSTIC AND MEDICAL CLINIC CORP."],
      [clinicRow?.clinic_address ?? ""],
      [clinicRow?.clinic_contact ?? ""],
      [`Email: ${clinicRow?.clinic_email ?? ""}`],
      [],
      ["COMPANY:", batch.company_name, "", "DATE / PERIOD:", batch.exam_period ?? ""],
      ["ANNUAL / PRE-EMPLOYMENT MEDICAL EXAMINATION SUMMARY"],
      [],
      [
        "NO.",
        "EMPLOYEE NAME",
        "COMPANY",
        "AGE",
        "GENDER",
        "HMO NO.",
        "BP",
        "BMI",
        "CBC",
        "URINALYSIS",
        "FECALYSIS",
        "CHEST X-RAY",
        "ECG",
        "PAP SMEAR / PEME",
        "SIGNIFICANT FINDINGS / DIAGNOSES",
        "RECOMMENDATIONS",
        "FITNESS CLASS",
        "APE QC",
        "MER QC",
        "X-RAY QC",
        "RELEASE READY",
      ],
    ];

    // Sheet 2: Updated Compliance Report
    const complianceAoa: Array<Array<string | number | null>> = [
      ["UPDATED COMPLIANCE REPORT"],
      [
        `COMPANY: ${batch.company_name}`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        `EMAIL: ${batch.company_email ?? ""}`,
        "",
        `DATE: ${batch.exam_period ?? ""}`,
      ],
      [
        "NO.",
        "EMPLOYEE NAME",
        "COMPANY",
        "AGE",
        "GENDER",
        "HMO",
        "DATE",
        "PACKAGES TESTS",
        "ADDITIONAL",
        "STATUS",
        "REMARKS",
        "APE STATUS",
        "MER STATUS",
        "X-RAY STATUS",
        "READY FOR ZIP",
      ],
    ];

    patients.forEach((p, idx) => {
      const pemeSummary =
        p.mer?.mer_type === "PEME"
          ? [
              p.mer.lab_pregnancy_test ? `PT: ${p.mer.lab_pregnancy_test}` : null,
              p.mer.lab_hbsag ? `HBsAg: ${p.mer.lab_hbsag}` : null,
              p.mer.lab_drug_test ? `DT: ${p.mer.lab_drug_test}` : null,
            ]
              .filter(Boolean)
              .join(" | ")
          : p.mer?.lab_pap_smear ?? "";

      const diagnosesStr = Array.isArray(p.mer?.diagnoses)
        ? p.mer.diagnoses.filter(Boolean).join("; ")
        : "";
      const recosStr = Array.isArray(p.mer?.recommendations)
        ? p.mer.recommendations.filter(Boolean).join("; ")
        : "";

      summaryAoa.push([
        p.row_no ?? idx + 1,
        p.employee_name,
        p.company ?? "",
        p.age ?? "",
        p.gender ?? "",
        p.hmo_no ?? "",
        p.mer?.blood_pressure ?? "",
        p.mer?.bmi ?? "",
        p.mer?.lab_cbc ?? (p.ape ? "Encoded" : ""),
        p.mer?.lab_urinalysis ?? (p.ape ? "Encoded" : ""),
        p.mer?.lab_fecalysis ?? p.ape?.fecal_ova_parasites ?? "",
        p.xray?.impression ?? p.mer?.chest_xray_impression ?? "",
        p.mer?.lab_ecg ?? "",
        pemeSummary,
        diagnosesStr,
        recosStr,
        p.mer?.fitness_class ?? "",
        p.ape?.qc_status ?? "missing",
        p.mer?.qc_status ?? "missing",
        p.xray?.qc_status ?? "missing",
        p.isReadyForRelease ? "YES" : "NO",
      ]);

      complianceAoa.push([
        p.row_no ?? idx + 1,
        p.employee_name,
        p.company ?? "",
        p.age ?? "",
        p.gender ?? "",
        p.hmo_no ?? "",
        p.exam_date ?? "",
        p.package_tests ?? "",
        p.additional_tests ?? "",
        p.compliance_status,
        p.remarks ?? "",
        p.ape?.qc_status ?? "missing",
        p.mer?.qc_status ?? "missing",
        p.xray?.qc_status ?? "missing",
        p.isReadyForRelease ? "YES" : "NO",
      ]);
    });

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
    wsSummary["!cols"] = [
      { wch: 6 },
      { wch: 30 },
      { wch: 26 },
      { wch: 6 },
      { wch: 9 },
      { wch: 14 },
      { wch: 10 },
      { wch: 8 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 32 },
      { wch: 14 },
      { wch: 20 },
      { wch: 36 },
      { wch: 36 },
      { wch: 13 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 13 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, "Summary For Printing");

    const wsCompliance = XLSX.utils.aoa_to_sheet(complianceAoa);
    wsCompliance["!cols"] = [
      { wch: 6 },
      { wch: 30 },
      { wch: 28 },
      { wch: 6 },
      { wch: 9 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 24 },
      { wch: 16 },
      { wch: 28 },
      { wch: 13 },
      { wch: 13 },
      { wch: 13 },
      { wch: 13 },
    ];
    XLSX.utils.book_append_sheet(wb, wsCompliance, "COMPLIANCE UPDATED");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const filename = `${sanitizeFilename(batch.company_name)}_SUMMARY_${dateStamp}.xlsx`;

    await logAuditEvent(ctx, {
      action: "summary_xlsx_export",
      entityType: "compliance_batch",
      entityId: batchId,
      metadata: {
        filename,
        patient_count: patients.length,
      },
    });

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to export summary Excel" },
      { status: 500 }
    );
  }
}
