"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Link2,
  Loader2,
  Upload,
} from "lucide-react";
import type { ComplianceBatch } from "@/types/database";
import type {
  ParsedApeLabRow,
  ParsedComplianceMetadata,
  ParsedCompliancePatient,
  ParsedMerRow,
  ParsedXrayRow,
} from "@/lib/parsers";

type UploadTab = "compliance" | "ape" | "mer_ape" | "mer_peme" | "xray";

interface MatchInfo {
  patientId: string | null;
  matchedName: string | null;
  confidence: "exact_hmo" | "exact_id" | "exact_name" | "fuzzy_name" | "unmatched";
}

interface ReconciledEntry {
  row: ParsedApeLabRow | ParsedMerRow | ParsedXrayRow;
  match: MatchInfo;
}

interface PatientOption {
  id: string;
  label: string;
}

export function UploadCenterClient() {
  const [tab, setTab] = useState<UploadTab>("compliance");
  const [batches, setBatches] = useState<ComplianceBatch[]>([]);
  const [targetBatchId, setTargetBatchId] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Parsed compliance preview
  const [compliancePreview, setCompliancePreview] = useState<{
    filename: string;
    metadata: ParsedComplianceMetadata;
    patients: ParsedCompliancePatient[];
    skippedRows: number;
    warnings: string[];
  } | null>(null);

  // Parsed exam reconciliation preview
  const [examPreview, setExamPreview] = useState<{
    uploadType: UploadTab;
    batchId: string;
    filename: string;
    skippedBlankSlots: number;
    warnings: string[];
    reconciled: ReconciledEntry[];
    patientOptions: PatientOption[];
  } | null>(null);

  // Manual match overrides: index -> patientId
  const [manualMatches, setManualMatches] = useState<Record<number, string>>({});

  async function loadBatches() {
    const res = await fetch("/api/batches");
    if (res.ok) {
      const json = await res.json();
      const list = (json.batches ?? []) as ComplianceBatch[];
      setBatches(list);
      const active = list.find((b) => b.is_active) ?? list[0];
      if (active && !targetBatchId) setTargetBatchId(active.id);
    }
  }

  useEffect(() => {
    loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetPreview() {
    setCompliancePreview(null);
    setExamPreview(null);
    setManualMatches({});
    setError(null);
    setSuccessMsg(null);
  }

  async function handleParse() {
    if (!file) return;
    setParsing(true);
    setError(null);
    setSuccessMsg(null);
    setCompliancePreview(null);
    setExamPreview(null);
    setManualMatches({});

    try {
      const form = new FormData();
      form.append("file", file);
      form.append("uploadType", tab);
      if (tab !== "compliance" && targetBatchId) {
        form.append("batchId", targetBatchId);
      }

      const res = await fetch("/api/uploads/parse", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to parse Excel file");

      if (tab === "compliance") {
        setCompliancePreview({
          filename: json.filename,
          metadata: json.metadata,
          patients: json.patients ?? [],
          skippedRows: json.skippedRows ?? 0,
          warnings: json.warnings ?? [],
        });
      } else {
        setExamPreview({
          uploadType: tab,
          batchId: json.batchId,
          filename: json.filename,
          skippedBlankSlots: json.skippedBlankSlots ?? 0,
          warnings: json.warnings ?? [],
          reconciled: json.reconciled ?? [],
          patientOptions: json.patientOptions ?? [],
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse workbook");
    } finally {
      setParsing(false);
    }
  }

  async function handleCommitCompliance() {
    if (!compliancePreview) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await fetch("/api/uploads/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uploadType: "compliance",
          filename: compliancePreview.filename,
          metadata: compliancePreview.metadata,
          patients: compliancePreview.patients,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to import compliance batch");

      setSuccessMsg(
        `Successfully imported ${json.importedCount.toLocaleString()} patients in ${json.chunksProcessed} chunk(s) into a new active Compliance batch!`
      );
      setCompliancePreview(null);
      setFile(null);
      await loadBatches();
      if (json.batchId) setTargetBatchId(json.batchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Commit failed");
    } finally {
      setCommitting(false);
    }
  }

  async function handleCommitExams() {
    if (!examPreview) return;
    const readyItems = examPreview.reconciled
      .map((entry, idx) => ({
        patientId: manualMatches[idx] || entry.match.patientId,
        row: entry.row,
      }))
      .filter((x): x is { patientId: string; row: ReconciledEntry["row"] } => Boolean(x.patientId));

    if (readyItems.length === 0) {
      setError("No matched rows ready to import. Match at least one row to a patient.");
      return;
    }

    setCommitting(true);
    setError(null);
    try {
      const res = await fetch("/api/uploads/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uploadType: examPreview.uploadType,
          batchId: examPreview.batchId,
          items: readyItems,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to commit exam results");

      const lockedNote =
        json.skippedLockedCount > 0
          ? ` (${json.skippedLockedCount} QC-approved record(s) were protected from overwrite.)`
          : "";

      setSuccessMsg(
        `Imported ${json.importedCount} exam result(s) into Pending QC for Doctor review.${lockedNote}`
      );
      setExamPreview(null);
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Commit failed");
    } finally {
      setCommitting(false);
    }
  }

  const matchedCount = examPreview
    ? examPreview.reconciled.filter(
        (e, i) => Boolean(manualMatches[i] || e.match.patientId)
      ).length
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
          Upload & Import Center
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Parse legacy <code className="font-mono">.xls</code> (BIFF8) and{" "}
          <code className="font-mono">.xlsx</code> clinical templates safely — blank
          template slots and Excel <code className="font-mono">#VALUE!</code> formulas
          are automatically sanitized.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "compliance", label: "1. Compliance Report (.xlsx)" },
            { id: "ape", label: "2. APE Lab Results (.xls)" },
            { id: "mer_ape", label: "3a. APE MER (.xls)" },
            { id: "mer_peme", label: "3b. PEME MER (.xls)" },
            { id: "xray", label: "4. Chest X-Ray (.xls)" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              setFile(null);
              resetPreview();
            }}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              tab === t.id
                ? "bg-[#0F2942] text-white shadow-xs"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Upload Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {tab !== "compliance" && (
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Target Compliance Batch
              </span>
              <select
                value={targetBatchId}
                onChange={(e) => setTargetBatchId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {batches.length === 0 ? (
                  <option value="">No batches uploaded yet</option>
                ) : (
                  batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.company_name} ({b.total_patients} patients)
                    </option>
                  ))
                )}
              </select>
            </label>
          )}

          <label className={`block ${tab === "compliance" ? "md:col-span-2" : ""}`}>
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Select Excel Workbook (.xlsx / .xls)
            </span>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                resetPreview();
              }}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-teal-600 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-teal-700"
            />
          </label>

          <div className="flex items-end">
            <button
              type="button"
              disabled={!file || parsing}
              onClick={handleParse}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {parsing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Parsing Workbook...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Validate & Preview
                </>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}
      </div>

      {/* Compliance Preview */}
      {compliancePreview && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">
                Compliance Report Preview — {compliancePreview.metadata.companyName}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                <strong>{compliancePreview.patients.length.toLocaleString()}</strong> valid
                patients ready • {compliancePreview.skippedRows} stray row(s) skipped •{" "}
                {compliancePreview.metadata.examPeriod || "No date range"}
              </p>
            </div>
            <button
              disabled={committing}
              onClick={handleCommitCompliance}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {committing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Importing in 150-row Chunks...
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-4 w-4" />
                  Commit {compliancePreview.patients.length.toLocaleString()} Patients
                </>
              )}
            </button>
          </div>

          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2">No.</th>
                  <th className="px-3 py-2">Employee Name</th>
                  <th className="px-3 py-2">Company</th>
                  <th className="px-3 py-2">Age/Sex</th>
                  <th className="px-3 py-2">HMO</th>
                  <th className="px-3 py-2">Package / Add-On</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {compliancePreview.patients.slice(0, 60).map((p, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 font-mono text-slate-400">{p.rowNo ?? idx + 1}</td>
                    <td className="px-3 py-2 font-semibold text-slate-800">{p.employeeName}</td>
                    <td className="px-3 py-2 text-slate-600">{p.company}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {p.age ?? "-"} / {p.gender ?? "-"}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700">{p.hmoNo ?? "—"}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {p.packageTests}
                      {p.additionalTests ? ` + ${p.additionalTests}` : ""}
                    </td>
                    <td className="px-3 py-2 font-semibold text-teal-700">
                      {p.complianceStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {compliancePreview.patients.length > 60 && (
            <div className="border-t border-slate-100 bg-slate-50 px-6 py-2 text-xs text-slate-500">
              Showing first 60 rows of {compliancePreview.patients.length.toLocaleString()} parsed patients.
            </div>
          )}
        </div>
      )}

      {/* Exam Match Reconciliation Preview */}
      {examPreview && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">
                Match Reconciliation Preview ({examPreview.reconciled.length} populated rows)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                <strong>{matchedCount}</strong> matched to Compliance patients •{" "}
                <strong>{examPreview.reconciled.length - matchedCount}</strong> unmatched •{" "}
                {examPreview.skippedBlankSlots} blank template slot(s) ignored.
              </p>
            </div>
            <button
              disabled={committing || matchedCount === 0}
              onClick={handleCommitExams}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {committing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving to Pending QC...
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" />
                  Commit {matchedCount} Matched Record(s)
                </>
              )}
            </button>
          </div>

          {examPreview.warnings.length > 0 && (
            <div className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-800">
              {examPreview.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {examPreview.reconciled.length > 0 && (
            <div className="max-h-[460px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Slot</th>
                    <th className="px-3 py-2">Uploaded Patient Name</th>
                    <th className="px-3 py-2">Match Confidence</th>
                    <th className="px-3 py-2">Matched Compliance Patient (Editable)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {examPreview.reconciled.map((entry, idx) => {
                    const chosenId = manualMatches[idx] ?? entry.match.patientId ?? "";
                    return (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-mono text-slate-400">
                          #{entry.row.slotIndex}
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900">
                          {entry.row.patientName}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              chosenId
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {manualMatches[idx]
                              ? "manual_match"
                              : entry.match.confidence}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={chosenId}
                            onChange={(e) =>
                              setManualMatches({
                                ...manualMatches,
                                [idx]: e.target.value,
                              })
                            }
                            className="w-full max-w-md rounded-md border border-slate-300 px-2 py-1 text-xs"
                          >
                            <option value="">— Skip / Unmatched —</option>
                            {examPreview.patientOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
