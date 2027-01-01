"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { AuditLog, ClinicSettings, ReferenceLookup } from "@/types/database";
import { triggerBrowserDownload } from "@/lib/utils";

interface BatchWithProgress {
  id: string;
  company_name: string;
  company_email: string | null;
  exam_period: string | null;
  source_filename: string | null;
  total_patients: number;
  is_active: boolean;
  created_at: string;
  actual_patients: number;
  ape_uploaded: number;
  ape_approved: number;
  mer_uploaded: number;
  mer_approved: number;
  xray_uploaded: number;
  xray_approved: number;
  ready_for_release: number;
  flagged_count: number;
}

function pct(part: number, whole: number): number {
  if (!whole || whole <= 0) return 0;
  return Math.min(100, Math.round((part / whole) * 100));
}

export function SettingsManagerClient() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "batches" ? "batches" : "clinic";

  const [tab, setTab] = useState<"clinic" | "batches" | "lookups" | "audit">(
    initialTab
  );
  const [settings, setSettings] = useState<Partial<ClinicSettings>>({
    clinic_name: "",
    clinic_address: "",
    clinic_contact: "",
    clinic_email: "",
    default_peme_disclaimer: "",
  });
  const [batches, setBatches] = useState<BatchWithProgress[]>([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [lookups, setLookups] = useState<ReferenceLookup[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [lookupCat, setLookupCat] = useState<string>("normal_value");
  const [lookupSearch, setLookupSearch] = useState("");
  const [newLookup, setNewLookup] = useState({
    code: "",
    label: "",
    value: "",
    secondary_value: "",
  });
  const [editingLookupId, setEditingLookupId] = useState<string | null>(null);
  const [editLookupForm, setEditLookupForm] = useState({
    code: "",
    label: "",
    value: "",
    secondary_value: "",
  });
  const [savingLookup, setSavingLookup] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    const [sRes, bRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/batches?withProgress=true"),
    ]);
    if (sRes.ok) {
      const json = await sRes.json();
      if (json.settings) setSettings(json.settings);
      setLookups(json.lookups ?? []);
      setAuditLogs(json.auditLogs ?? []);
    }
    if (bRes.ok) {
      const bj = await bRes.json();
      setBatches(bj.batches ?? []);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSaveClinic(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save clinic settings");
      setSettings(json.settings);
      setNotice("Clinic letterhead and PDF settings updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(file: File) {
    setError(null);
    setNotice(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/settings/logo", { method: "POST", body: fd });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Logo upload failed");
      return;
    }
    setSettings(json.settings);
    setNotice("Clinic logo uploaded.");
  }

  async function handleSetActiveBatch(id: string) {
    setError(null);
    const res = await fetch(`/api/batches/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: true }),
    });
    if (res.ok) {
      setNotice("Active batch updated.");
      await loadAll();
    }
  }

  async function handleRenameBatch(id: string) {
    if (!renameText.trim()) return;
    setError(null);
    const res = await fetch(`/api/batches/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_name: renameText.trim() }),
    });
    if (res.ok) {
      setRenamingId(null);
      setNotice("Batch renamed.");
      await loadAll();
    }
  }

  async function handleDeleteBatch(b: BatchWithProgress) {
    if (
      !confirm(
        `PERMANENTLY delete batch "${b.company_name}" and ALL ${b.actual_patients} patients and exam records inside it? This cannot be undone.`
      )
    ) {
      return;
    }
    setError(null);
    const res = await fetch(`/api/batches/${b.id}`, { method: "DELETE" });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error || "Failed to delete batch");
      return;
    }
    setNotice(`Deleted batch "${b.company_name}".`);
    await loadAll();
  }

  async function handleExportBatchSummary(b: BatchWithProgress) {
    const res = await fetch(`/api/exports/summary?batchId=${encodeURIComponent(b.id)}`);
    if (!res.ok) {
      setError("Failed to export batch summary.");
      return;
    }
    const blob = await res.blob();
    const disp = res.headers.get("Content-Disposition") ?? "";
    const match = disp.match(/filename="([^"]+)"/);
    triggerBrowserDownload(blob, match?.[1] ?? `${b.company_name}_SUMMARY.xlsx`);
  }

  async function handleAddLookup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/settings/lookups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: lookupCat,
        code: newLookup.code || null,
        label: newLookup.label,
        value: newLookup.value || null,
        secondary_value: newLookup.secondary_value || null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Failed to add preset");
      return;
    }
    setNewLookup({ code: "", label: "", value: "", secondary_value: "" });
    try {
      sessionStorage.setItem("clinic_meta_version", String(Date.now()));
    } catch {
      // ignore storage errors
    }
    setNotice("Reference lookup added.");
    await loadAll();
  }

  function startEditLookup(item: ReferenceLookup) {
    setEditingLookupId(item.id);
    setEditLookupForm({
      code: item.code ?? "",
      label: item.label ?? "",
      value: item.value ?? "",
      secondary_value: item.secondary_value ?? "",
    });
    setError(null);
    setNotice(null);
  }

  async function handleSaveLookup(id: string) {
    if (!editLookupForm.label.trim()) {
      setError("Preset label cannot be empty.");
      return;
    }
    setSavingLookup(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/settings/lookups/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: editLookupForm.code.trim() || null,
          label: editLookupForm.label.trim(),
          value: editLookupForm.value,
          secondary_value: editLookupForm.secondary_value.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update preset");
      setEditingLookupId(null);
      try {
        sessionStorage.setItem("clinic_meta_version", String(Date.now()));
      } catch {
        // ignore storage errors
      }
      setNotice("Reference preset updated.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update preset");
    } finally {
      setSavingLookup(false);
    }
  }

  async function handleDeleteLookup(id: string) {
    if (!confirm("Delete this reference preset?")) return;
    const res = await fetch(`/api/settings/lookups/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (editingLookupId === id) setEditingLookupId(null);
      try {
        sessionStorage.setItem("clinic_meta_version", String(Date.now()));
      } catch {
        // ignore storage errors
      }
      setNotice("Reference preset deleted.");
      await loadAll();
    }
  }

  const visibleLookups = lookups.filter(
    (l) =>
      l.category === lookupCat &&
      (!lookupSearch.trim() ||
        `${l.code ?? ""} ${l.label} ${l.value ?? ""} ${l.secondary_value ?? ""}`
          .toLowerCase()
          .includes(lookupSearch.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
          Clinic Settings, Batches, Reference Lookups & Audit Logs
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage corporate compliance batches, PDF clinic letterhead details, clinical
          presets (<code className="font-mono">NORMAL VALUE</code>,{" "}
          <code className="font-mono">CHEST PA</code>,{" "}
          <code className="font-mono">Diags and Recos</code>), and audit & ZIP release
          logs.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setTab("clinic")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === "clinic"
              ? "bg-[#0F2942] text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Building2 className="h-4 w-4" />
          Clinic Profile & Logo
        </button>
        <button
          onClick={() => setTab("batches")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === "batches"
              ? "bg-[#0F2942] text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Layers className="h-4 w-4" />
          Batches & Progress ({batches.length})
        </button>
        <button
          onClick={() => setTab("lookups")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === "lookups"
              ? "bg-[#0F2942] text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          <ListChecks className="h-4 w-4" />
          Reference Presets ({lookups.length})
        </button>
        <button
          onClick={() => setTab("audit")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === "audit"
              ? "bg-[#0F2942] text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          <History className="h-4 w-4" />
          Audit & ZIP Release Log ({auditLogs.length})
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {tab === "clinic" && (
        <form
          onSubmit={handleSaveClinic}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600">Clinic Name *</span>
              <input
                required
                value={settings.clinic_name ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, clinic_name: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600">Clinic Address *</span>
              <input
                required
                value={settings.clinic_address ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, clinic_address: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">Contact Numbers *</span>
              <input
                required
                value={settings.clinic_contact ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, clinic_contact: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">Clinic Email *</span>
              <input
                required
                type="email"
                value={settings.clinic_email ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, clinic_email: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600">
                PEME Disclaimer Text (Printed on PEME MER Reports)
              </span>
              <textarea
                rows={3}
                value={settings.default_peme_disclaimer ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, default_peme_disclaimer: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <Upload className="h-4 w-4" />
              <span>
                {settings.logo_storage_path
                  ? "Replace Clinic Logo PNG"
                  : "Upload Clinic Logo PNG"}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleLogoUpload(f);
                  e.target.value = "";
                }}
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Clinic Settings"}
            </button>
          </div>
        </form>
      )}

      {tab === "batches" && (
        <div className="space-y-4">
          {batches.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No compliance batches uploaded yet.
            </div>
          ) : (
            batches.map((b) => {
              const total = Number(b.actual_patients || b.total_patients || 0);
              const bars = [
                {
                  label: "APE Lab",
                  done: Number(b.ape_uploaded),
                  approved: Number(b.ape_approved),
                  color: "bg-sky-500",
                },
                {
                  label: "MER",
                  done: Number(b.mer_uploaded),
                  approved: Number(b.mer_approved),
                  color: "bg-indigo-500",
                },
                {
                  label: "Chest X-Ray",
                  done: Number(b.xray_uploaded),
                  approved: Number(b.xray_approved),
                  color: "bg-teal-500",
                },
                {
                  label: "Ready for ZIP",
                  done: Number(b.ready_for_release),
                  approved: Number(b.ready_for_release),
                  color: "bg-emerald-500",
                },
              ];

              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {renamingId === b.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            className="w-80 rounded-lg border border-teal-500 px-3 py-1 text-sm font-semibold"
                          />
                          <button
                            onClick={() => handleRenameBatch(b.id)}
                            className="rounded-lg bg-teal-600 px-3 py-1 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setRenamingId(null)}
                            className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-600"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[#0F2942]">
                            {b.company_name}
                          </h3>
                          {b.is_active && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-teal-200">
                              <CheckCircle2 className="h-3 w-3" /> Active Batch
                            </span>
                          )}
                        </div>
                      )}
                      <div className="mt-1 text-xs text-slate-500">
                        <strong>{total.toLocaleString()}</strong> patients •{" "}
                        {b.exam_period || "No period"} • Source:{" "}
                        <span className="font-mono">{b.source_filename || "—"}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!b.is_active && (
                        <button
                          onClick={() => handleSetActiveBatch(b.id)}
                          className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          Set Active
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setRenamingId(b.id);
                          setRenameText(b.company_name);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Rename
                      </button>
                      <button
                        onClick={() => handleExportBatchSummary(b)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-teal-600" />
                        Summary .xlsx
                      </button>
                      <button
                        onClick={() => handleDeleteBatch(b)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>

                  {/* Per-exam progress bars */}
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {bars.map((bar) => {
                      const percent = pct(bar.done, total);
                      return (
                        <div
                          key={bar.label}
                          className="rounded-xl border border-slate-100 bg-slate-50 p-3"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-700">
                              {bar.label}
                            </span>
                            <span className="font-mono font-bold text-[#0F2942]">
                              {percent}%
                            </span>
                          </div>
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${bar.color}`}
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <div className="mt-1.5 text-[11px] text-slate-500">
                            {bar.done.toLocaleString()} / {total.toLocaleString()}
                            {bar.label !== "Ready for ZIP"
                              ? ` (${bar.approved} QC approved)`
                              : " fully approved"}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === "lookups" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["normal_value", "Lab Normal Values"],
                  ["chest_pa_finding", "Chest PA Findings"],
                  ["chest_pa_site", "Chest PA Sites"],
                  ["diag_reco", "MER Diags & Recos"],
                ] as const
              ).map(([cat, lbl]) => (
                <button
                  key={cat}
                  onClick={() => {
                    setLookupCat(cat);
                    setEditingLookupId(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    lookupCat === cat
                      ? "bg-teal-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <input
              value={lookupSearch}
              onChange={(e) => setLookupSearch(e.target.value)}
              placeholder="Filter presets..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <form
            onSubmit={handleAddLookup}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-12"
          >
            <input
              placeholder="Code"
              value={newLookup.code}
              onChange={(e) => setNewLookup({ ...newLookup, code: e.target.value })}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
            />
            <input
              required
              placeholder="Label / Diagnosis / Test Name *"
              value={newLookup.label}
              onChange={(e) => setNewLookup({ ...newLookup, label: e.target.value })}
              className={`rounded-md border border-slate-300 px-2.5 py-1.5 text-xs ${
                lookupCat === "normal_value" || lookupCat === "chest_pa_finding"
                  ? "sm:col-span-3"
                  : "sm:col-span-4"
              }`}
            />
            <input
              placeholder={
                lookupCat === "chest_pa_finding"
                  ? "Findings Text"
                  : lookupCat === "normal_value"
                  ? "Normal Range"
                  : "Value / Recommendation"
              }
              value={newLookup.value}
              onChange={(e) => setNewLookup({ ...newLookup, value: e.target.value })}
              className={`rounded-md border border-slate-300 px-2.5 py-1.5 text-xs ${
                lookupCat === "normal_value" || lookupCat === "chest_pa_finding"
                  ? "sm:col-span-3"
                  : "sm:col-span-4"
              }`}
            />
            {(lookupCat === "normal_value" || lookupCat === "chest_pa_finding") && (
              <input
                placeholder={
                  lookupCat === "normal_value"
                    ? "Group (e.g. Chemistry)"
                    : "Default Impression"
                }
                value={newLookup.secondary_value}
                onChange={(e) =>
                  setNewLookup({ ...newLookup, secondary_value: e.target.value })
                }
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
              />
            )}
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#193d5e] sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" /> Add Preset
            </button>
          </form>

          <div className="max-h-[480px] overflow-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="w-24 px-3 py-2.5">Code</th>
                  <th className="px-3 py-2.5">Label</th>
                  <th className="px-3 py-2.5">
                    {lookupCat === "chest_pa_finding"
                      ? "Findings Text"
                      : lookupCat === "normal_value"
                      ? "Normal Range"
                      : "Value / Recommendation"}
                  </th>
                  {(lookupCat === "normal_value" ||
                    lookupCat === "chest_pa_finding") && (
                    <th className="px-3 py-2.5">
                      {lookupCat === "normal_value"
                        ? "Group"
                        : "Default Impression"}
                    </th>
                  )}
                  <th className="w-36 px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLookups.map((item) => {
                  const isEditing = editingLookupId === item.id;
                  const showSecondary =
                    lookupCat === "normal_value" ||
                    lookupCat === "chest_pa_finding";

                  if (isEditing) {
                    return (
                      <tr key={item.id} className="bg-teal-50/40">
                        <td className="px-2 py-2 align-top">
                          <input
                            value={editLookupForm.code}
                            onChange={(e) =>
                              setEditLookupForm({
                                ...editLookupForm,
                                code: e.target.value,
                              })
                            }
                            placeholder="Code"
                            className="w-full rounded border border-teal-400 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            value={editLookupForm.label}
                            onChange={(e) =>
                              setEditLookupForm({
                                ...editLookupForm,
                                label: e.target.value,
                              })
                            }
                            placeholder="Label *"
                            className="w-full rounded border border-teal-400 bg-white px-2 py-1 text-xs font-semibold"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          {lookupCat === "chest_pa_finding" ||
                          lookupCat === "diag_reco" ? (
                            <textarea
                              rows={3}
                              value={editLookupForm.value}
                              onChange={(e) =>
                                setEditLookupForm({
                                  ...editLookupForm,
                                  value: e.target.value,
                                })
                              }
                              className="w-full rounded border border-teal-400 bg-white px-2 py-1 text-xs"
                            />
                          ) : (
                            <input
                              value={editLookupForm.value}
                              onChange={(e) =>
                                setEditLookupForm({
                                  ...editLookupForm,
                                  value: e.target.value,
                                })
                              }
                              className="w-full rounded border border-teal-400 bg-white px-2 py-1 text-xs"
                            />
                          )}
                        </td>
                        {showSecondary && (
                          <td className="px-2 py-2 align-top">
                            <input
                              value={editLookupForm.secondary_value}
                              onChange={(e) =>
                                setEditLookupForm({
                                  ...editLookupForm,
                                  secondary_value: e.target.value,
                                })
                              }
                              placeholder={
                                lookupCat === "normal_value"
                                  ? "Group"
                                  : "Default Impression"
                              }
                              className="w-full rounded border border-teal-400 bg-white px-2 py-1 text-xs"
                            />
                          </td>
                        )}
                        <td className="px-3 py-2 text-right align-top">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={savingLookup}
                              onClick={() => handleSaveLookup(item.id)}
                              title="Save changes"
                              className="inline-flex items-center gap-1 rounded bg-teal-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingLookupId(null)}
                              title="Cancel editing"
                              className="rounded border border-slate-300 bg-white p-1 text-slate-500 hover:bg-slate-100"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-mono text-slate-500">
                        {item.code || "—"}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {item.label}
                      </td>
                      <td className="whitespace-pre-line px-3 py-2 text-slate-600">
                        {item.value || "—"}
                      </td>
                      {showSecondary && (
                        <td className="px-3 py-2 text-slate-500">
                          {item.secondary_value || "—"}
                        </td>
                      )}
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditLookup(item)}
                            title="Edit preset"
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteLookup(item.id)}
                            title="Delete preset"
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No audit events logged yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-800">
                          {log.actor_email || "System"}
                        </div>
                        <div className="text-[10px] uppercase text-slate-500">
                          {log.actor_role || "—"}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            log.action.startsWith("zip_download")
                              ? "bg-teal-50 text-teal-700"
                              : log.action.includes("qc_approved") ||
                                log.action === "qc_bulk_approved"
                              ? "bg-emerald-50 text-emerald-700"
                              : log.action === "qc_flagged"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{log.entity_type}</td>
                      <td className="max-w-md truncate px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {JSON.stringify(log.metadata)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
