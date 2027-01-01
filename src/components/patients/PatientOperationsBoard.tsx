"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Flag,
  FolderArchive,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import type {
  ComplianceBatch,
  Doctor,
  ExamKind,
  NormalizedPatientRow,
  QcStatus,
  ReferenceLookup,
  UserRole,
} from "@/types/database";
import {
  ComplianceStatusBadge,
  ExamStatusBadge,
} from "@/components/ui/StatusBadge";
import { ExamEditorModal } from "@/components/exams/ExamEditorModal";
import { triggerBrowserDownload } from "@/lib/utils";

interface Kpis {
  totalPatients: number;
  apeUploaded: number;
  apeApproved: number;
  merUploaded: number;
  merApproved: number;
  xrayUploaded: number;
  xrayApproved: number;
  flaggedCount: number;
  readyForRelease: number;
}

interface PatientSummaryItem {
  id: string;
  batch_id: string;
  row_no: number | null;
  employee_name: string;
  company: string | null;
  age: number | null;
  gender: string | null;
  hmo_no: string | null;
  package_tests: string | null;
  additional_tests: string | null;
  compliance_status: string;
  remarks: string | null;
  ape: { id: string; qc_status: QcStatus; qc_notes: string | null } | null;
  mer: { id: string; qc_status: QcStatus; qc_notes: string | null } | null;
  xray: { id: string; qc_status: QcStatus; qc_notes: string | null } | null;
  isReadyForRelease: boolean;
  hasFlaggedExam: boolean;
}

// Module-level cache for doctors & lookups so opening the modal multiple times needs 0 extra requests
let cachedModalMeta: {
  version: string;
  doctors: Doctor[];
  lookups: ReferenceLookup[];
} | null = null;

function getClinicMetaVersion(): string {
  try {
    return sessionStorage.getItem("clinic_meta_version") ?? "0";
  } catch {
    return "0";
  }
}

export function PatientOperationsBoard({
  mode,
  userRole,
}: {
  mode: "admin" | "encoder";
  userRole: UserRole;
}) {
  const [batches, setBatches] = useState<ComplianceBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [patients, setPatients] = useState<PatientSummaryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [companies, setCompanies] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [kpis, setKpis] = useState<Kpis>({
    totalPatients: 0,
    apeUploaded: 0,
    apeApproved: 0,
    merUploaded: 0,
    merApproved: 0,
    xrayUploaded: 0,
    xrayApproved: 0,
    flaggedCount: 0,
    readyForRelease: 0,
  });

  const [doctors, setDoctors] = useState<Doctor[]>(cachedModalMeta?.doctors ?? []);
  const [lookups, setLookups] = useState<ReferenceLookup[]>(
    cachedModalMeta?.lookups ?? []
  );
  const [loading, setLoading] = useState(true);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [adminIncludePending, setAdminIncludePending] = useState(false);
  const [zipPasswordMode, setZipPasswordMode] = useState<
    "none" | "hmo" | "birthdate" | "custom"
  >("none");
  const [zipCustomPassword, setZipCustomPassword] = useState("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [exportingSummary, setExportingSummary] = useState(false);
  const [syncingMers, setSyncingMers] = useState(false);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  const [editing, setEditing] = useState<{
    patient: NormalizedPatientRow;
    tab: "demographics" | ExamKind;
  } | null>(null);

  const batchesLoadedRef = useRef(false);

  // Debounce search input by 250ms to avoid firing a query on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        filter: statusFilter,
      });
      if (selectedBatchId) params.set("batchId", selectedBatchId);
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (companyFilter) params.set("company", companyFilter);
      if (!batchesLoadedRef.current) params.set("includeBatches", "true");

      const res = await fetch(`/api/patients?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load patients");

      if (Array.isArray(json.batches)) {
        setBatches(json.batches);
        batchesLoadedRef.current = true;
      }
      setPatients(json.patients ?? []);
      setTotal(json.total ?? 0);
      setCompanies(json.companies ?? []);
      if (json.kpis) setKpis(json.kpis);
      if (json.batchId && !selectedBatchId) setSelectedBatchId(json.batchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load patient records");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, statusFilter, selectedBatchId, debouncedSearch, companyFilter]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  /**
   * Lazily fetches the full patient record + cached doctors/lookups ONLY when opening the editor modal.
   */
  async function handleOpenEditor(
    patientSummary: PatientSummaryItem,
    tab: "demographics" | ExamKind
  ) {
    setOpeningId(patientSummary.id);
    setError(null);
    try {
      const patientPromise = fetch(`/api/patients/${patientSummary.id}`).then((r) =>
        r.json()
      );

      const currentMetaVersion = getClinicMetaVersion();
      let metaPromise: Promise<{ doctors: Doctor[]; lookups: ReferenceLookup[] }>;
      if (cachedModalMeta && cachedModalMeta.version === currentMetaVersion) {
        metaPromise = Promise.resolve(cachedModalMeta);
      } else {
        metaPromise = Promise.all([
          fetch("/api/doctors").then((r) => (r.ok ? r.json() : { doctors: [] })),
          fetch("/api/settings/lookups").then((r) =>
            r.ok ? r.json() : { lookups: [] }
          ),
        ]).then(([dJson, lJson]) => {
          const meta = {
            version: currentMetaVersion,
            doctors: (dJson.doctors ?? []) as Doctor[],
            lookups: (lJson.lookups ?? []) as ReferenceLookup[],
          };
          cachedModalMeta = meta;
          setDoctors(meta.doctors);
          setLookups(meta.lookups);
          return meta;
        });
      }

      const [patJson] = await Promise.all([patientPromise, metaPromise]);
      if (!patJson?.patient) {
        throw new Error(patJson?.error || "Failed to load full patient record");
      }

      setEditing({ patient: patJson.patient as NormalizedPatientRow, tab });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open patient editor");
    } finally {
      setOpeningId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const activeBatch = batches.find((b) => b.id === selectedBatchId) ?? null;

  async function handleDownloadSingle(patient: PatientSummaryItem) {
    setDownloadingId(patient.id);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (userRole === "admin" && adminIncludePending) qs.set("includePending", "true");
      if (zipPasswordMode !== "none") {
        qs.set("passwordMode", zipPasswordMode);
        if (zipPasswordMode === "custom" && zipCustomPassword.trim()) {
          qs.set("customPassword", zipCustomPassword.trim());
        }
      }
      const query = qs.toString() ? `?${qs.toString()}` : "";
      const res = await fetch(`/api/exports/patient/${patient.id}${query}`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "ZIP export failed");
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") ?? "";
      const match = disp.match(/filename="([^"]+)"/);
      triggerBrowserDownload(blob, match?.[1] ?? `${patient.employee_name}.zip`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ZIP export failed");
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleBulkDownload() {
    if (selectedIds.size === 0) return;
    setBulkDownloading(true);
    setError(null);
    try {
      const res = await fetch("/api/exports/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientIds: [...selectedIds],
          includePending: userRole === "admin" && adminIncludePending,
          archiveName: activeBatch?.company_name ?? "MEDICAL_RESULTS",
          passwordMode: zipPasswordMode,
          customPassword:
            zipPasswordMode === "custom" ? zipCustomPassword.trim() : null,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Bulk ZIP export failed");
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") ?? "";
      const match = disp.match(/filename="([^"]+)"/);
      triggerBrowserDownload(blob, match?.[1] ?? "MEDICAL_RESULTS_BULK.zip");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk ZIP export failed");
    } finally {
      setBulkDownloading(false);
    }
  }

  async function handleExportSummaryXlsx() {
    if (!selectedBatchId) return;
    setExportingSummary(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/exports/summary?batchId=${encodeURIComponent(selectedBatchId)}`
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Summary Excel export failed");
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") ?? "";
      const match = disp.match(/filename="([^"]+)"/);
      triggerBrowserDownload(blob, match?.[1] ?? "CORPORATE_SUMMARY.xlsx");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Summary export failed");
    } finally {
      setExportingSummary(false);
    }
  }

  async function handleSyncBatchMers() {
    if (!selectedBatchId) return;
    if (
      !confirm(
        "Auto-fill Chest X-Ray & APE Lab summary fields into all unapproved MER records in this batch? (QC-approved MERs are never overwritten.)"
      )
    ) {
      return;
    }
    setSyncingMers(true);
    setError(null);
    setInfoBanner(null);
    try {
      const res = await fetch("/api/patients/sync-mer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: selectedBatchId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "MER sync failed");
      setInfoBanner(
        `Synced ${json.syncedCount} MER record(s) from uploaded X-Ray & APE results (${json.skippedLockedCount} QC-approved record(s) untouched).`
      );
      loadPatients();
    } catch (err) {
      setError(err instanceof Error ? err.message : "MER sync failed");
    } finally {
      setSyncingMers(false);
    }
  }

  async function handleDeletePatient(patient: PatientSummaryItem) {
    if (userRole !== "admin") return;
    if (
      !confirm(
        `Permanently delete ${patient.employee_name} and all their exam records?`
      )
    ) {
      return;
    }
    const res = await fetch(`/api/patients/${patient.id}`, { method: "DELETE" });
    if (res.ok) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(patient.id);
        return next;
      });
      loadPatients();
    }
  }

  function toggleSelect(patient: PatientSummaryItem) {
    const canSelect =
      userRole === "admin"
        ? patient.isReadyForRelease || adminIncludePending
        : patient.isReadyForRelease;
    if (!canSelect) return;

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(patient.id)) next.delete(patient.id);
      else next.add(patient.id);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    const selectable = patients.filter((p) =>
      userRole === "admin"
        ? p.isReadyForRelease || adminIncludePending
        : p.isReadyForRelease
    );
    const allSelected =
      selectable.length > 0 && selectable.every((p) => selectedIds.has(p.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of selectable) {
        if (allSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });
  }

  const flaggedPatientsOnPage = patients.filter((p) => p.hasFlaggedExam);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
            {mode === "admin" ? "Admin Operations Overview" : "Encoder Workspace"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {activeBatch
              ? `${activeBatch.company_name}${activeBatch.exam_period ? ` • ${activeBatch.exam_period}` : ""}`
              : "Upload a Compliance Report to initialize your patient roster."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {batches.length > 0 && (
            <select
              value={selectedBatchId}
              onChange={(e) => {
                setSelectedBatchId(e.target.value);
                setPage(1);
                setSelectedIds(new Set());
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.company_name} ({b.total_patients})
                </option>
              ))}
            </select>
          )}
          {selectedBatchId && (
            <>
              <button
                type="button"
                disabled={exportingSummary}
                onClick={handleExportSummaryXlsx}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                title="Download Corporate Summary & Updated Compliance Excel (.xlsx)"
              >
                <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                {exportingSummary ? "Exporting..." : "Summary (.xlsx)"}
              </button>
              <button
                type="button"
                disabled={syncingMers}
                onClick={handleSyncBatchMers}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                title="Auto-fill MER X-Ray & Lab summaries from uploaded X-Ray/APE results"
              >
                <Sparkles className="h-4 w-4 text-amber-500" />
                {syncingMers ? "Syncing..." : "Sync MERs"}
              </button>
            </>
          )}
          {userRole === "admin" && (
            <Link
              href="/settings?tab=batches"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Layers className="h-4 w-4 text-slate-500" />
              Batches
            </Link>
          )}
          <Link
            href="/uploads"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-teal-700"
          >
            <Upload className="h-4 w-4" />
            Upload Excel
          </Link>
          <button
            onClick={loadPatients}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Patients</span>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0F2942]">
            {kpis.totalPatients.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">APE Lab (QC / Enc)</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {kpis.apeApproved}
            <span className="text-sm font-normal text-slate-400">
              {" "}
              / {kpis.apeUploaded}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">MER (QC / Enc)</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {kpis.merApproved}
            <span className="text-sm font-normal text-slate-400">
              {" "}
              / {kpis.merUploaded}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">X-Ray (QC / Enc)</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {kpis.xrayApproved}
            <span className="text-sm font-normal text-slate-400">
              {" "}
              / {kpis.xrayUploaded}
            </span>
          </div>
        </div>

        <button
          onClick={() => {
            setStatusFilter("flagged");
            setPage(1);
          }}
          className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-left shadow-2xs transition hover:bg-rose-50"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-rose-700">
            <span>Flagged Revisions</span>
            <Flag className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-rose-700">
            {kpis.flaggedCount}
          </div>
        </button>

        <button
          onClick={() => {
            setStatusFilter("ready");
            setPage(1);
          }}
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-left shadow-2xs transition hover:bg-emerald-50"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
            <span>Ready for Release</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-700">
            {kpis.readyForRelease}
          </div>
        </button>
      </div>

      {/* Encoder Highlight: Flagged by Doctors Queue */}
      {kpis.flaggedCount > 0 && statusFilter !== "ready" && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <span>
                Flagged by Doctors — Needs Revision ({kpis.flaggedCount} patient
                {kpis.flaggedCount === 1 ? "" : "s"})
              </span>
            </div>
            {statusFilter !== "flagged" && (
              <button
                onClick={() => {
                  setStatusFilter("flagged");
                  setPage(1);
                }}
                className="text-xs font-semibold text-rose-700 underline hover:text-rose-900"
              >
                Show Flagged Queue Only
              </button>
            )}
          </div>

          {flaggedPatientsOnPage.length > 0 && (
            <div className="mt-3 space-y-2">
              {flaggedPatientsOnPage.slice(0, 5).map((p) => {
                const flaggedExams: Array<{ kind: ExamKind; label: string; note: string }> =
                  [];
                if (p.ape?.qc_status === "flagged") {
                  flaggedExams.push({
                    kind: "ape",
                    label: "APE Lab",
                    note: p.ape.qc_notes || "Needs revision",
                  });
                }
                if (p.mer?.qc_status === "flagged") {
                  flaggedExams.push({
                    kind: "mer",
                    label: "MER",
                    note: p.mer.qc_notes || "Needs revision",
                  });
                }
                if (p.xray?.qc_status === "flagged") {
                  flaggedExams.push({
                    kind: "xray",
                    label: "Chest X-Ray",
                    note: p.xray.qc_notes || "Needs revision",
                  });
                }
                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-white px-3.5 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {p.employee_name}
                      </div>
                      <div className="mt-0.5 space-y-0.5 text-xs text-rose-700">
                        {flaggedExams.map((fe) => (
                          <div key={fe.kind}>
                            <strong>{fe.label}:</strong> {fe.note}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {flaggedExams.map((fe) => (
                        <button
                          key={fe.kind}
                          disabled={openingId === p.id}
                          onClick={() => handleOpenEditor(p, fe.kind)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit & Resubmit {fe.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {infoBanner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {infoBanner}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Quick Filter Tabs + Search + Bulk Export Bar */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          {/* Quick Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All Patients"],
                ["ready", `Ready for Release (${kpis.readyForRelease})`],
                ["flagged", `Flagged (${kpis.flaggedCount})`],
                ["missing_any", "Missing Exams"],
                ["missing_ape", "Missing APE"],
                ["missing_mer", "Missing MER"],
                ["missing_xray", "Missing X-Ray"],
                ["pending_qc", "Pending QC"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                onClick={() => {
                  setStatusFilter(val);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === val
                    ? "bg-[#0F2942] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search & Company Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, HMO, company..."
                className="w-60 rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>
            {companies.length > 1 && (
              <select
                value={companyFilter}
                onChange={(e) => {
                  setCompanyFilter(e.target.value);
                  setPage(1);
                }}
                className="max-w-[200px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-700"
              >
                <option value="">All Companies</option>
                {companies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Bulk Export Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3 text-slate-600">
            <span>
              Showing <strong>{patients.length}</strong> of{" "}
              <strong>{total.toLocaleString()}</strong> patients
            </span>
            {selectedIds.size > 0 && (
              <span className="rounded-full bg-teal-100 px-2.5 py-0.5 font-semibold text-teal-800">
                {selectedIds.size} selected
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* RA 10173 Optional ZIP Password Protection */}
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1">
              <Lock className="h-3.5 w-3.5 text-teal-600" />
              <span className="font-medium text-slate-600">ZIP Privacy:</span>
              <select
                value={zipPasswordMode}
                onChange={(e) =>
                  setZipPasswordMode(
                    e.target.value as "none" | "hmo" | "birthdate" | "custom"
                  )
                }
                className="bg-transparent font-semibold text-slate-800 focus:outline-none"
                title="Optional password protection for downloaded ZIP files (RA 10173)"
              >
                <option value="none">No Password</option>
                <option value="hmo">Lock w/ HMO No.</option>
                <option value="birthdate">Lock w/ Birth Date</option>
                <option value="custom">Custom Password</option>
              </select>
              {zipPasswordMode === "custom" && (
                <input
                  type="text"
                  value={zipCustomPassword}
                  onChange={(e) => setZipCustomPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-28 rounded border border-slate-300 px-1.5 py-0.5 text-xs"
                />
              )}
            </div>

            {userRole === "admin" && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={adminIncludePending}
                  onChange={(e) => setAdminIncludePending(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600"
                />
                <span>Admin Override: Allow Exporting Pending/Incomplete</span>
              </label>
            )}

            <button
              onClick={handleBulkDownload}
              disabled={selectedIds.size === 0 || bulkDownloading}
              title={
                selectedIds.size === 0
                  ? "Select fully QC-approved patients to bulk export"
                  : "Download Bulk ZIP Archive"
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#193d5e] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FolderArchive className="h-3.5 w-3.5" />
              {bulkDownloading
                ? "Building Bulk ZIP..."
                : `Bulk Download ZIP (${selectedIds.size})`}
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    onChange={toggleSelectAllVisible}
                    checked={
                      patients.some((p) =>
                        userRole === "admin"
                          ? p.isReadyForRelease || adminIncludePending
                          : p.isReadyForRelease
                      ) &&
                      patients
                        .filter((p) =>
                          userRole === "admin"
                            ? p.isReadyForRelease || adminIncludePending
                            : p.isReadyForRelease
                        )
                        .every((p) => selectedIds.has(p.id))
                    }
                    className="rounded border-slate-300"
                  />
                </th>
                <th className="px-3 py-3">Patient / Company</th>
                <th className="px-3 py-3">HMO / Package</th>
                <th className="px-3 py-3">APE Lab</th>
                <th className="px-3 py-3">MER</th>
                <th className="px-3 py-3">Chest X-Ray</th>
                <th className="px-3 py-3 text-right">Actions & ZIP Release</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && patients.length === 0 ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-4 py-3.5">
                      <div className="h-4 w-4 rounded bg-slate-200" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-4 w-44 rounded bg-slate-200" />
                      <div className="mt-1.5 h-3 w-32 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-3.5 w-24 rounded bg-slate-200" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-5 w-20 rounded-full bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-5 w-20 rounded-full bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-5 w-20 rounded-full bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <div className="ml-auto h-7 w-28 rounded-lg bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : !loading && patients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                    <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    <div className="font-medium text-slate-700">
                      No matching patients found
                    </div>
                    <p className="mt-1 text-xs">
                      Try clearing your filter or upload a Compliance Report in the Upload
                      Center.
                    </p>
                  </td>
                </tr>
              ) : (
                patients.map((p) => {
                  const canDownloadZip =
                    userRole === "admin"
                      ? p.isReadyForRelease ||
                        (adminIncludePending && Boolean(p.ape || p.mer || p.xray))
                      : p.isReadyForRelease;

                  const zipTooltip = p.isReadyForRelease
                    ? "Download certified Patient ZIP (APE, MER, X-Ray PDFs)"
                    : userRole === "admin" && adminIncludePending
                    ? "Admin Override: Export available preliminary PDFs"
                    : "Disabled until APE Lab, MER, and Chest X-Ray are all QC-approved by Doctors";

                  const isOpening = openingId === p.id;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          disabled={!canDownloadZip}
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p)}
                          title={zipTooltip}
                          className="rounded border-slate-300 disabled:opacity-35"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-slate-900">
                          {p.row_no ? (
                            <span className="mr-1.5 font-mono text-xs text-slate-400">
                              #{p.row_no}
                            </span>
                          ) : null}
                          {p.employee_name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span>{p.company || "—"}</span>
                          <span>•</span>
                          <span>
                            {p.age ?? "?"} / {p.gender || "—"}
                          </span>
                          <ComplianceStatusBadge status={p.compliance_status} />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        <div className="font-mono text-slate-800">
                          {p.hmo_no || "No HMO"}
                        </div>
                        <div className="mt-0.5 max-w-[180px] truncate text-slate-500">
                          {p.package_tests || "BASIC 5"}
                          {p.additional_tests ? ` + ${p.additional_tests}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <button
                          disabled={isOpening}
                          onClick={() => handleOpenEditor(p, "ape")}
                          className="transition hover:opacity-80 disabled:opacity-50"
                          title="Open APE Lab record"
                        >
                          <ExamStatusBadge status={p.ape?.qc_status ?? "missing"} />
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <button
                          disabled={isOpening}
                          onClick={() => handleOpenEditor(p, "mer")}
                          className="transition hover:opacity-80 disabled:opacity-50"
                          title="Open MER record"
                        >
                          <ExamStatusBadge status={p.mer?.qc_status ?? "missing"} />
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <button
                          disabled={isOpening}
                          onClick={() => handleOpenEditor(p, "xray")}
                          className="transition hover:opacity-80 disabled:opacity-50"
                          title="Open Chest X-Ray record"
                        >
                          <ExamStatusBadge status={p.xray?.qc_status ?? "missing"} />
                        </button>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            disabled={isOpening}
                            onClick={() => handleOpenEditor(p, "ape")}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          >
                            {isOpening ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Edit3 className="h-3.5 w-3.5" />
                            )}
                            Encode
                          </button>

                          <button
                            disabled={!canDownloadZip || downloadingId === p.id}
                            onClick={() => handleDownloadSingle(p)}
                            title={zipTooltip}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                          >
                            {downloadingId === p.id ? (
                              <Archive className="h-3.5 w-3.5 animate-pulse" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            ZIP
                          </button>

                          {userRole === "admin" && (
                            <button
                              onClick={() => handleDeletePatient(p)}
                              title="Delete patient (Admin only)"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span>
              Page <strong>{page}</strong> of <strong>{totalPages}</strong>
            </span>
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 p-1 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-300 p-1 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {editing && (
        <ExamEditorModal
          patient={editing.patient}
          initialTab={editing.tab}
          userRole={userRole}
          doctors={doctors}
          lookups={lookups}
          onClose={() => setEditing(null)}
          onSaved={() => {
            loadPatients();
          }}
        />
      )}
    </div>
  );
}
