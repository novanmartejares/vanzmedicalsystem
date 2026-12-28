"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  ExternalLink,
  Flag,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Unlock,
} from "lucide-react";
import type {
  Doctor,
  ExamKind,
  FitnessClass,
  Patient,
  ReferenceLookup,
  UserRole,
} from "@/types/database";
import { ExamStatusBadge } from "@/components/ui/StatusBadge";
import { formatSpecialtyLabel } from "@/lib/utils";

interface QcQueueItem {
  examKind: ExamKind;
  record: Record<string, unknown>;
  patient: Patient;
}

function isNormalExam(item: QcQueueItem): boolean {
  const r = item.record;
  if (item.examKind === "xray") {
    const imp = String(r.impression ?? "").toLowerCase();
    return Number(r.finding_code) === 1 || /unremarkable|normal chest|essentially normal/.test(imp);
  }
  if (item.examKind === "mer") {
    const diags = Array.isArray(r.diagnoses) ? (r.diagnoses as string[]) : [];
    const recos = Array.isArray(r.recommendations) ? (r.recommendations as string[]) : [];
    const hasNormalDiag =
      diags.length === 1 && /essentially normal/i.test(diags[0] ?? "");
    const hasFitReco =
      recos.length === 0 || recos.every((x) => /physically fit/i.test(x ?? ""));
    return hasNormalDiag && hasFitReco;
  }
  // APE Lab: normal if no remarks flagging abnormality
  const remarks = String(r.lab_remarks ?? "").trim().toLowerCase();
  return !remarks || /normal|within reference|unremarkable/.test(remarks);
}

export function DoctorQcClient({
  userRole,
  doctor,
}: {
  userRole: UserRole;
  doctor: Doctor | null;
}) {
  const [statusTab, setStatusTab] = useState<string>("pending_qc");
  const [examFilter, setExamFilter] = useState<string>("");
  const [normalOnly, setNormalOnly] = useState(false);
  const [selectedBulkKeys, setSelectedBulkKeys] = useState<Set<string>>(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<QcQueueItem[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [lookups, setLookups] = useState<ReferenceLookup[]>([]);

  // Active editable draft for the selected exam
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [flagNotes, setFlagNotes] = useState("");
  const [showFlagBox, setShowFlagBox] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status: statusTab });
      if (examFilter) params.set("examType", examFilter);
      if (debouncedSearch) params.set("search", debouncedSearch);

      const res = await fetch(`/api/qc?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load QC queue");

      const list = (json.items ?? []) as QcQueueItem[];
      setItems(list);
      setWarning(json.warning ?? null);

      if (list.length > 0) {
        const currentExists = list.some(
          (i) => `${i.examKind}:${String(i.record.id)}` === selectedKey
        );
        if (!currentExists) {
          const first = list[0];
          setSelectedKey(`${first.examKind}:${String(first.record.id)}`);
          setDraft({ ...first.record });
        }
      } else {
        setSelectedKey(null);
        setDraft({});
      }
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load queue",
      });
    } finally {
      setLoading(false);
    }
  }, [statusTab, examFilter, debouncedSearch, selectedKey]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    fetch("/api/settings/lookups")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.lookups) setLookups(j.lookups);
      });
  }, []);

  const visibleItems = normalOnly ? items.filter(isNormalExam) : items;

  const selectedItem =
    visibleItems.find((i) => `${i.examKind}:${String(i.record.id)}` === selectedKey) ??
    items.find((i) => `${i.examKind}:${String(i.record.id)}` === selectedKey) ??
    null;

  function toggleBulkKey(key: string) {
    setSelectedBulkKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelectAllVisiblePending() {
    const pendingVisible = visibleItems.filter(
      (i) => i.record.qc_status === "pending_qc"
    );
    const keys = pendingVisible.map((i) => `${i.examKind}:${String(i.record.id)}`);
    const allSelected = keys.length > 0 && keys.every((k) => selectedBulkKeys.has(k));
    setSelectedBulkKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  }

  async function handleBulkApprove() {
    const chosenItems = visibleItems.filter(
      (i) =>
        i.record.qc_status === "pending_qc" &&
        selectedBulkKeys.has(`${i.examKind}:${String(i.record.id)}`)
    );
    if (chosenItems.length === 0) return;

    if (
      !confirm(
        `Approve QC and attach your signature to ${chosenItems.length} selected pending exam record(s)?`
      )
    ) {
      return;
    }

    setBulkApproving(true);
    setFeedback(null);
    try {
      // Group by examKind (usually 1 specialty for Doctors; may span multiple for Admin)
      const byKind = new Map<ExamKind, string[]>();
      for (const item of chosenItems) {
        const list = byKind.get(item.examKind) ?? [];
        list.push(String(item.record.id));
        byKind.set(item.examKind, list);
      }

      let totalApproved = 0;
      for (const [examKind, recordIds] of byKind.entries()) {
        const res = await fetch("/api/qc/bulk-approve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ examKind, recordIds }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Bulk QC approval failed");
        totalApproved += Number(json.approvedCount ?? 0);
      }

      setSelectedBulkKeys(new Set());
      setFeedback({
        type: "ok",
        text: `Bulk QC approved ${totalApproved} exam record(s) and stamped with your signatory profile!`,
      });
      await loadQueue();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Bulk QC approval failed",
      });
    } finally {
      setBulkApproving(false);
    }
  }

  function handleSelect(item: QcQueueItem) {
    setSelectedKey(`${item.examKind}:${String(item.record.id)}`);
    setDraft({ ...item.record });
    setFlagNotes(String(item.record.qc_notes ?? ""));
    setShowFlagBox(false);
    setFeedback(null);
  }

  async function handleQcAction(action: "approve" | "flag" | "unlock") {
    if (!selectedItem) return;
    if (action === "flag" && !flagNotes.trim()) {
      setFeedback({
        type: "err",
        text: "Please enter clear revision instructions for the Encoder before flagging.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/qc/${selectedItem.examKind}/${String(selectedItem.record.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            qc_notes: action === "flag" ? flagNotes.trim() : null,
            updates: draft,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "QC action failed");

      setFeedback({
        type: "ok",
        text:
          action === "approve"
            ? "Exam QC-approved, locked from encoder edits, and stamped with your signature!"
            : action === "flag"
            ? "Exam flagged and routed back to the Encoder revision queue."
            : "Exam unlocked and returned to Pending QC.",
      });
      setShowFlagBox(false);
      setFlagNotes("");
      await loadQueue();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "QC action failed",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const chestPresets = lookups.filter((l) => l.category === "chest_pa_finding");
  const diagRecos = lookups.filter((l) => l.category === "diag_reco");

  return (
    <div className="space-y-6">
      {/* Header + Doctor Signature Preview Card */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
            Doctor Quality Control Workspace
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {userRole === "admin"
              ? "Admin view across all specialties (APE Lab, MER, Chest X-Ray)."
              : `Scoped strictly to your assigned specialty: ${formatSpecialtyLabel(doctor?.role_type)}`}
          </p>
        </div>

        {/* Read-only Doctor Signature Profile Pill */}
        {doctor && (
          <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-2xs">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F2942]">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                {doctor.full_name}, {doctor.credentials}
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                PRC Lic. No.: {doctor.prc_license_no || "Not set"}
              </div>
            </div>
            {doctor.signature_storage_path ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/doctors/${doctor.id}/signature`}
                alt="Doctor signature preview"
                className="h-9 max-w-[110px] rounded border border-slate-100 bg-slate-50 object-contain px-1.5"
              />
            ) : (
              <span className="rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700">
                No signature PNG (Admin-managed)
              </span>
            )}
          </div>
        )}
      </div>

      {warning && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <span>{warning}</span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["pending_qc", "Pending QC"],
              ["approved_by_me", "Approved by Me"],
              ["flagged", "Flagged"],
              ...(userRole === "admin" ? [["qc_approved", "All Approved"]] : []),
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              onClick={() => setStatusTab(val)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                statusTab === val
                  ? "bg-[#0F2942] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {userRole === "admin" && (
            <select
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
            >
              <option value="">All Exam Types</option>
              <option value="ape">APE Lab Only</option>
              <option value="mer">MER Only</option>
              <option value="xray">Chest X-Ray Only</option>
            </select>
          )}
          {statusTab === "pending_qc" && (
            <button
              type="button"
              onClick={() => {
                setNormalOnly((v) => !v);
                setSelectedBulkKeys(new Set());
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                normalOnly
                  ? "bg-teal-600 text-white"
                  : "border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Normal Findings Only
            </button>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient or HMO..."
              className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <button
            onClick={loadQueue}
            className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Queue List */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs lg:col-span-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
              {statusTab === "pending_qc" && visibleItems.length > 0 && (
                <input
                  type="checkbox"
                  onChange={toggleSelectAllVisiblePending}
                  checked={
                    visibleItems.some((i) => i.record.qc_status === "pending_qc") &&
                    visibleItems
                      .filter((i) => i.record.qc_status === "pending_qc")
                      .every((i) =>
                        selectedBulkKeys.has(`${i.examKind}:${String(i.record.id)}`)
                      )
                  }
                  title="Select all visible pending records"
                  className="rounded border-slate-300"
                />
              )}
              <span>Queue ({visibleItems.length})</span>
            </div>
            {statusTab === "pending_qc" && selectedBulkKeys.size > 0 && (
              <button
                type="button"
                disabled={bulkApproving}
                onClick={handleBulkApprove}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckSquare className="h-3 w-3" />
                {bulkApproving
                  ? "Approving..."
                  : `Bulk Approve (${selectedBulkKeys.size})`}
              </button>
            )}
          </div>
          <div className="max-h-[640px] divide-y divide-slate-100 overflow-y-auto">
            {visibleItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                <ClipboardCheck className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                No exam records in this queue.
              </div>
            ) : (
              visibleItems.map((item) => {
                const key = `${item.examKind}:${String(item.record.id)}`;
                const active = key === selectedKey;
                const canBulkSelect = item.record.qc_status === "pending_qc";
                return (
                  <div
                    key={key}
                    className={`flex items-start gap-2.5 px-3 py-3 transition-colors ${
                      active ? "bg-teal-50/90" : "hover:bg-slate-50"
                    }`}
                  >
                    {canBulkSelect && (
                      <input
                        type="checkbox"
                        checked={selectedBulkKeys.has(key)}
                        onChange={() => toggleBulkKey(key)}
                        className="mt-1 rounded border-slate-300"
                      />
                    )}
                    <button
                      onClick={() => handleSelect(item)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {item.patient.employee_name}
                        </span>
                        <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700">
                          {item.examKind}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                        <span className="truncate">{item.patient.company || "—"}</span>
                        <ExamStatusBadge
                          status={
                            item.record.qc_status as
                              | "pending_qc"
                              | "qc_approved"
                              | "flagged"
                          }
                          compact
                        />
                      </div>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Clinical Review Panel */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-8">
          {!selectedItem ? (
            <div className="flex h-80 flex-col items-center justify-center text-slate-400">
              <ClipboardCheck className="mb-2 h-10 w-10" />
              <p className="text-sm font-medium">
                Select a patient record on the left to begin clinical review.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Side-by-side Patient Compliance Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-[#0F2942]">
                      {selectedItem.patient.employee_name}
                    </h2>
                    <div className="mt-0.5 text-xs text-slate-600">
                      {selectedItem.patient.company || "—"} • Age:{" "}
                      <strong>{selectedItem.patient.age ?? "—"}</strong> • Gender:{" "}
                      <strong>{selectedItem.patient.gender || "—"}</strong> • HMO:{" "}
                      <span className="font-mono">
                        {selectedItem.patient.hmo_no || "—"}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Package: {selectedItem.patient.package_tests || "BASIC 5"}
                      {selectedItem.patient.additional_tests
                        ? ` | Add-on: ${selectedItem.patient.additional_tests}`
                        : ""}
                    </div>
                  </div>
                  <ExamStatusBadge
                    status={
                      selectedItem.record.qc_status as
                        | "pending_qc"
                        | "qc_approved"
                        | "flagged"
                    }
                  />
                </div>
              </div>

              {feedback && (
                <div
                  className={`rounded-lg border px-4 py-2.5 text-sm ${
                    feedback.type === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Specialty-specific Editable Clinical Fields */}
              {selectedItem.examKind === "ape" && (
                <div className="space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    APE Laboratory Results Review
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {(
                      [
                        ["hemoglobin", "Hemoglobin"],
                        ["hematocrit", "Hematocrit"],
                        ["wbc", "WBC"],
                        ["rbc", "RBC"],
                        ["neutrophils", "Neutrophils"],
                        ["lymphocytes", "Lymphocytes"],
                        ["platelet_count", "Platelets"],
                        ["urine_color", "Urine Color"],
                        ["urine_protein", "Urine Protein"],
                        ["urine_sugar", "Urine Sugar"],
                        ["urine_rbc", "Urine RBC"],
                        ["urine_wbc", "Urine WBC"],
                        ["fecal_color", "Fecal Color"],
                        ["fecal_consistency", "Fecal Consistency"],
                        ["fecal_ova_parasites", "Ova / Parasites"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="block">
                        <span className="text-[11px] font-semibold text-slate-600">{lbl}</span>
                        <input
                          value={String(draft[k] ?? "")}
                          onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </label>
                    ))}
                  </div>
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-600">
                      Pathologist / Laboratory Remarks
                    </span>
                    <textarea
                      rows={2}
                      value={String(draft.lab_remarks ?? "")}
                      onChange={(e) => setDraft({ ...draft, lab_remarks: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-sm"
                    />
                  </label>
                </div>
              )}

              {selectedItem.examKind === "xray" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
                      Chest X-Ray Radiologist Review
                    </h3>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const hit = chestPresets.find((p) => p.id === e.target.value);
                        if (!hit) return;
                        setDraft({
                          ...draft,
                          finding_code: hit.code ? Number(hit.code) : draft.finding_code,
                          findings: hit.value ?? draft.findings,
                          impression: hit.secondary_value ?? draft.impression,
                        });
                        e.target.value = "";
                      }}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs"
                    >
                      <option value="">Apply CHEST PA Preset...</option>
                      {chestPresets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">X-Ray No.</span>
                      <input
                        value={String(draft.xray_no ?? "")}
                        onChange={(e) => setDraft({ ...draft, xray_no: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">Anatomical Site</span>
                      <input
                        value={String(draft.site_label ?? "")}
                        onChange={(e) => setDraft({ ...draft, site_label: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="text-xs font-semibold text-slate-600">Findings</span>
                    <textarea
                      rows={5}
                      value={String(draft.findings ?? "")}
                      onChange={(e) => setDraft({ ...draft, findings: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-semibold text-slate-600">Impression</span>
                    <textarea
                      rows={2}
                      value={String(draft.impression ?? "")}
                      onChange={(e) => setDraft({ ...draft, impression: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm font-semibold text-[#0F2942]"
                    />
                  </label>
                </div>
              )}

              {selectedItem.examKind === "mer" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
                      Medical Examiner Review ({String(draft.mer_type ?? "APE")} MER)
                    </h3>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const hit = diagRecos.find((d) => d.id === e.target.value);
                        if (!hit) return;
                        const curD = Array.isArray(draft.diagnoses)
                          ? (draft.diagnoses as string[]).filter(
                              (x) => x !== "Essentially Normal"
                            )
                          : [];
                        const curR = Array.isArray(draft.recommendations)
                          ? (draft.recommendations as string[]).filter(
                              (x) => x !== "Physically Fit."
                            )
                          : [];
                        setDraft({
                          ...draft,
                          diagnoses: [...curD, hit.label].slice(0, 7),
                          recommendations: hit.value
                            ? [...curR, hit.value].slice(0, 7)
                            : curR,
                        });
                        e.target.value = "";
                      }}
                      className="max-w-xs rounded-md border border-slate-300 px-2.5 py-1 text-xs"
                    >
                      <option value="">+ Add Diags & Recos Preset...</option>
                      {diagRecos.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code ? `${d.code}. ` : ""}
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">BP</span>
                      <input
                        value={String(draft.blood_pressure ?? "")}
                        onChange={(e) =>
                          setDraft({ ...draft, blood_pressure: e.target.value })
                        }
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">BMI</span>
                      <input
                        value={String(draft.bmi ?? "")}
                        onChange={(e) => setDraft({ ...draft, bmi: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">X-Ray Imp.</span>
                      <input
                        value={String(draft.chest_xray_impression ?? "")}
                        onChange={(e) =>
                          setDraft({ ...draft, chest_xray_impression: e.target.value })
                        }
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Fitness Class (PEME)
                      </span>
                      <select
                        value={String(draft.fitness_class ?? "")}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            fitness_class: (e.target.value || null) as FitnessClass | null,
                          })
                        }
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm font-semibold"
                      >
                        <option value="">None / APE</option>
                        <option value="CLASS_A">Class A — Physically Fit</option>
                        <option value="CLASS_B">Class B — Minor Ailments</option>
                        <option value="CLASS_C">Class C — Unfit / Upgradable</option>
                        <option value="PENDING">Pending</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">
                        Diagnoses (one per line)
                      </span>
                      <textarea
                        rows={4}
                        value={
                          Array.isArray(draft.diagnoses)
                            ? (draft.diagnoses as string[]).join("\n")
                            : ""
                        }
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            diagnoses: e.target.value
                              .split("\n")
                              .filter((s) => s.trim() !== "")
                              .slice(0, 7),
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">
                        Recommendations (one per line)
                      </span>
                      <textarea
                        rows={4}
                        value={
                          Array.isArray(draft.recommendations)
                            ? (draft.recommendations as string[]).join("\n")
                            : ""
                        }
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            recommendations: e.target.value
                              .split("\n")
                              .filter((s) => s.trim() !== "")
                              .slice(0, 7),
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-sm"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Flag for Revision Notes Drawer */}
              {showFlagBox && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <label className="block text-xs font-bold text-rose-800">
                    Mandatory Revision Notes (sent back to Encoder Queue):
                  </label>
                  <textarea
                    rows={3}
                    value={flagNotes}
                    onChange={(e) => setFlagNotes(e.target.value)}
                    placeholder="Specify what needs correction (e.g., verify hemoglobin value or update HMO number)..."
                    className="mt-1.5 w-full rounded-lg border border-rose-300 bg-white p-2.5 text-sm"
                  />
                  <div className="mt-2.5 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowFlagBox(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQcAction("flag")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      Confirm Flag for Revision
                    </button>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setShowFlagBox((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Flag className="h-4 w-4" />
                    Flag for Revision
                  </button>

                  <a
                    href={`/api/preview/pdf/${selectedItem.patient.id}/${selectedItem.examKind}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Preview PDF
                  </a>

                  {userRole === "admin" && selectedItem.record.qc_status === "qc_approved" && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQcAction("unlock")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Unlock className="h-4 w-4" />
                      Unlock (Admin)
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleQcAction("approve")}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? "Processing..." : "Approve QC & Attach Signature"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
