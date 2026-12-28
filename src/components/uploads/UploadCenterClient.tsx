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
import { PatientMatchPicker, type PatientOption } from "./PatientMatchPicker";

function chunkItems<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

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

export function UploadCenterClient() {
  const [tab, setTab] = useState<UploadTab>("compliance");
  const [batches, setBatches] = useState<ComplianceBatch[]>([]);
  const [targetBatchId, setTargetBatchId] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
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
  const [unmatchedOnly, setUnmatchedOnly] = useState(false);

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
    setUnmatchedOnly(false);
    setProgressText(null);
    setError(null);
    setSuccessMsg(null);
  }

  /**
   * Parses .xls/.xlsx files directly in the browser so 10MB-50MB legacy Excel workbooks
   * with 500 printable sheets never hit Next.js proxy limits or Vercel's 4.5MB body cap.
   * Only lightweight cleaned JSON rows (~50-200 KB) are sent to the server.
   */
  async function handleParse() {
    if (!file) return;
    setParsing(true);
    setError(null);
    setSuccessMsg(null);
    setCompliancePreview(null);
    setExamPreview(null);
    setManualMatches({});
    setProgressText("Reading workbook locally in browser...");

    try {
      // Dynamically load SheetJS parsers only when a file is actually being validated (~500KB saved on initial render)
      const [buffer, parsers] = await Promise.all([
        file.arrayBuffer(),
        import("@/lib/parsers"),
      ]);
      const bytes = new Uint8Array(buffer);

      if (tab === "compliance") {
        const parsed = parsers.parseComplianceWorkbook(
          bytes,
          file.name.replace(/\.(xlsx|xls)$/i, "")
        );
        setCompliancePreview({
          filename: file.name,
          metadata: parsed.metadata,
          patients: parsed.patients,
          skippedRows: parsed.skippedRows,
          warnings: parsed.warnings,
        });
        return;
      }

      // Parse the specific database sheet(s) locally in browser
      let payload: Record<string, unknown>;
      if (tab === "ape") {
        const parsed = parsers.parseApeLabWorkbook(bytes);
        payload = {
          uploadType: "ape",
          batchId: targetBatchId || null,
          filename: file.name,
          metadata: parsed.metadata,
          rows: parsed.rows,
          skippedBlankSlots: parsed.skippedBlankSlots,
          warnings: parsed.warnings,
        };
      } else if (tab === "xray") {
        const parsed = parsers.parseXrayWorkbook(bytes);
        payload = {
          uploadType: "xray",
          batchId: targetBatchId || null,
          filename: file.name,
          metadata: parsed.metadata,
          rows: parsed.rows,
          skippedBlankSlots: parsed.skippedBlankSlots,
          warnings: parsed.warnings,
        };
      } else {
        const forcedType = tab === "mer_peme" ? "PEME" : "APE";
        const parsed = parsers.parseMerWorkbook(bytes, forcedType);
        payload = {
          uploadType: tab,
          detectedType: parsed.detectedType,
          batchId: targetBatchId || null,
          filename: file.name,
          metadata: parsed.metadata,
          rows: parsed.rows,
          skippedBlankSlots: parsed.skippedBlankSlots,
          warnings: parsed.warnings,
        };
      }

      setProgressText("Matching parsed rows against Compliance batch...");
      const res = await fetch("/api/uploads/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to reconcile workbook");

      setExamPreview({
        uploadType: tab,
        batchId: json.batchId,
        filename: json.filename,
        skippedBlankSlots: json.skippedBlankSlots ?? 0,
        warnings: json.warnings ?? [],
        reconciled: json.reconciled ?? [],
        patientOptions: json.patientOptions ?? [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse workbook");
    } finally {
      setParsing(false);
      setProgressText(null);
    }
  }

  async function handleCommitCompliance() {
    if (!compliancePreview) return;
    setCommitting(true);
    setError(null);
    try {
      // Send in client-side chunks of 150 patients so huge 1,500+ rosters stay well below payload limits
      const chunks = chunkItems(compliancePreview.patients, 150);
      let batchId: string | null = null;
      let totalImported = 0;

      for (let i = 0; i < chunks.length; i++) {
        setProgressText(
          `Importing chunk ${i + 1} of ${chunks.length} (${totalImported.toLocaleString()} / ${compliancePreview.patients.length.toLocaleString()} patients)...`
        );
        const res: Response = await fetch("/api/uploads/commit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uploadType: "compliance",
            batchId,
            filename: compliancePreview.filename,
            metadata: compliancePreview.metadata,
            patients: chunks[i],
          }),
        });
        const json: {
          batchId?: string;
          importedCount?: number;
          error?: string;
        } = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to import compliance chunk");
        if (!batchId && json.batchId) batchId = json.batchId;
        totalImported += json.importedCount ?? chunks[i].length;
      }

      setSuccessMsg(
        `Successfully imported ${totalImported.toLocaleString()} patients in ${chunks.length} chunk(s) into a new active Compliance batch!`
      );
      setCompliancePreview(null);
      setFile(null);
      await loadBatches();
      if (batchId) setTargetBatchId(batchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Commit failed");
    } finally {
      setCommitting(false);
      setProgressText(null);
    }
  }

  async function handleCommitExams() {
    if (!examPreview) return;
    const readyItems = examPreview.reconciled
      .map((entry, idx) => ({
        patientId:
          manualMatches[idx] !== undefined
            ? manualMatches[idx]
            : entry.match.patientId,
        row: entry.row,
      }))
      .filter(
        (x): x is { patientId: string; row: ReconciledEntry["row"] } =>
          Boolean(x.patientId)
      );

    if (readyItems.length === 0) {
      setError(
        "No matched rows ready to import. Match at least one row to a patient."
      );
      return;
    }

    setCommitting(true);
    setError(null);
    try {
      // Commit in clean client-side chunks of 100 exam records (safe for continuation files & Vercel limits)
      const chunks = chunkItems(readyItems, 100);
      let totalImported = 0;
      let totalLocked = 0;

      for (let i = 0; i < chunks.length; i++) {
        setProgressText(
          `Saving batch ${i + 1} of ${chunks.length} (${totalImported} / ${readyItems.length} records)...`
        );
        const res = await fetch("/api/uploads/commit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uploadType: examPreview.uploadType,
            batchId: examPreview.batchId,
            items: chunks[i],
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to commit exam results");
        totalImported += json.importedCount ?? 0;
        totalLocked += json.skippedLockedCount ?? 0;
      }

      const lockedNote =
        totalLocked > 0
          ? ` (${totalLocked} QC-approved record(s) were protected from overwrite.)`
          : "";

      setSuccessMsg(
        `Imported ${totalImported} exam result(s) into Pending QC for Doctor review. Previously uploaded records for other patients in this batch remain untouched.${lockedNote}`
      );
      setExamPreview(null);
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Commit failed");
    } finally {
      setCommitting(false);
      setProgressText(null);
    }
  }

  const matchedCount = examPreview
    ? examPreview.reconciled.filter((e, i) =>
        Boolean(manualMatches[i] !== undefined ? manualMatches[i] : e.match.patientId)
      ).length
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
          Upload & Import Center
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Parses legacy <code className="font-mono">.xls</code> (BIFF8) and{" "}
          <code className="font-mono">.xlsx</code> clinical workbooks locally in your
          browser — supporting continuation files (e.g., 1–150, 151–271+) and large
          10+ MB templates without upload size errors.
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
                  {progressText ? "Processing..." : "Parsing Workbook..."}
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

        {progressText && (
          <div className="mt-3 flex items-center gap-2 text-xs font-medium text-teal-700">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{progressText}</span>
          </div>
        )}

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
                  Importing in Chunks...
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
                    <td className="px-3 py-2 font-mono text-slate-400">
                      {p.rowNo ?? idx + 1}
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-800">
                      {p.employeeName}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{p.company}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {p.age ?? "-"} / {p.gender ?? "-"}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {p.hmoNo ?? "—"}
                    </td>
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
              Showing first 60 rows of{" "}
              {compliancePreview.patients.length.toLocaleString()} parsed patients.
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
                Match Reconciliation Preview ({examPreview.reconciled.length} populated
                rows)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                <strong>{matchedCount}</strong> matched to Compliance patients •{" "}
                <strong>{examPreview.reconciled.length - matchedCount}</strong> unmatched •{" "}
                {examPreview.skippedBlankSlots} blank template slot(s) ignored.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setUnmatchedOnly((v) => !v)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  unmatchedOnly
                    ? "bg-rose-600 text-white"
                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                {unmatchedOnly
                  ? `Showing Unmatched Only (${examPreview.reconciled.length - matchedCount})`
                  : `Filter Unmatched Only (${examPreview.reconciled.length - matchedCount})`}
              </button>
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
                  {examPreview.reconciled
                    .map((entry, idx) => ({ entry, idx }))
                    .filter(({ entry, idx }) => {
                      if (!unmatchedOnly) return true;
                      const resolved =
                        manualMatches[idx] !== undefined
                          ? manualMatches[idx]
                          : entry.match.patientId ?? "";
                      return !resolved;
                    })
                    .map(({ entry, idx }) => {
                      const chosenId =
                        manualMatches[idx] !== undefined
                          ? manualMatches[idx]
                          : entry.match.patientId ?? "";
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
                              {manualMatches[idx] !== undefined
                                ? chosenId
                                  ? "manual_match"
                                  : "skipped"
                                : entry.match.confidence}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <PatientMatchPicker
                              options={examPreview.patientOptions}
                              value={chosenId}
                              onChange={(nextId) =>
                                setManualMatches({
                                  ...manualMatches,
                                  [idx]: nextId,
                                })
                              }
                            />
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
