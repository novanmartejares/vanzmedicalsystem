"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  History,
  ListChecks,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import type { AuditLog, ClinicSettings, ReferenceLookup } from "@/types/database";

export function SettingsManagerClient() {
  const [tab, setTab] = useState<"clinic" | "lookups" | "audit">("clinic");
  const [settings, setSettings] = useState<Partial<ClinicSettings>>({
    clinic_name: "",
    clinic_address: "",
    clinic_contact: "",
    clinic_email: "",
    default_peme_disclaimer: "",
  });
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

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    const res = await fetch("/api/settings");
    if (!res.ok) return;
    const json = await res.json();
    if (json.settings) setSettings(json.settings);
    setLookups(json.lookups ?? []);
    setAuditLogs(json.auditLogs ?? []);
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
    setNotice("Reference lookup added.");
    await loadAll();
  }

  async function handleDeleteLookup(id: string) {
    const res = await fetch(`/api/settings/lookups/${id}`, { method: "DELETE" });
    if (res.ok) await loadAll();
  }

  const visibleLookups = lookups.filter(
    (l) =>
      l.category === lookupCat &&
      (!lookupSearch.trim() ||
        `${l.code ?? ""} ${l.label} ${l.value ?? ""}`
          .toLowerCase()
          .includes(lookupSearch.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
          Clinic Settings, Reference Lookups & Audit Logs
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Configure PDF clinic letterhead details, maintain clinical presets (
          <code className="font-mono">NORMAL VALUE</code>,{" "}
          <code className="font-mono">CHEST PA</code>,{" "}
          <code className="font-mono">Diags and Recos</code>), and inspect audit &
          ZIP download logs.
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
                  onClick={() => setLookupCat(cat)}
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

          {/* Add Lookup Inline Form */}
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
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-4"
            />
            <input
              placeholder="Value / Normal Range / Recommendation"
              value={newLookup.value}
              onChange={(e) => setNewLookup({ ...newLookup, value: e.target.value })}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-4"
            />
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
                  <th className="px-3 py-2.5">Code</th>
                  <th className="px-3 py-2.5">Label</th>
                  <th className="px-3 py-2.5">Value / Range / Recommendation</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLookups.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2 font-mono text-slate-500">
                      {item.code || "—"}
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-800">
                      {item.label}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{item.value || "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => handleDeleteLookup(item.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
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
                              : log.action === "qc_approved"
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
