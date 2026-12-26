"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Edit3,
  Plus,
  Stethoscope,
  Trash2,
  Upload,
} from "lucide-react";
import type { Doctor, DoctorRoleType, Profile } from "@/types/database";
import { formatSpecialtyLabel } from "@/lib/utils";

interface UserWithDoctor extends Profile {
  linked_doctor?: Doctor | null;
}

export function DoctorsManagerClient() {
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [doctorUsers, setDoctorUsers] = useState<UserWithDoctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sigVersion, setSigVersion] = useState<number>(1);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    full_name: "",
    credentials: "",
    role_type: "medical_examiner" as DoctorRoleType,
    prc_license_no: "",
    ptr_no: "",
    is_default_signatory: false,
    profile_id: "",
    is_active: true,
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [dRes, uRes] = await Promise.all([
        fetch("/api/doctors"),
        fetch("/api/users"),
      ]);
      if (dRes.ok) {
        const dj = await dRes.json();
        setDoctors(dj.doctors ?? []);
      }
      if (uRes.ok) {
        const uj = await uRes.json();
        setDoctorUsers(
          ((uj.users ?? []) as UserWithDoctor[]).filter((u) => u.role === "doctor")
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function resetForm() {
    setEditingId(null);
    setForm({
      full_name: "",
      credentials: "",
      role_type: "medical_examiner",
      prc_license_no: "",
      ptr_no: "",
      is_default_signatory: false,
      profile_id: "",
      is_active: true,
    });
  }

  function startEdit(d: Doctor) {
    setEditingId(d.id);
    setForm({
      full_name: d.full_name,
      credentials: d.credentials,
      role_type: d.role_type,
      prc_license_no: d.prc_license_no,
      ptr_no: d.ptr_no ?? "",
      is_default_signatory: d.is_default_signatory,
      profile_id: d.profile_id ?? "",
      is_active: d.is_active,
    });
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const url = editingId ? `/api/doctors/${editingId}` : "/api/doctors";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          profile_id: form.profile_id || null,
          ptr_no: form.ptr_no || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save doctor");

      setNotice(editingId ? "Doctor profile updated." : "Doctor added successfully.");
      resetForm();
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    }
  }

  async function handleSignatureUpload(doctorId: string, file: File) {
    setError(null);
    setNotice(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/doctors/${doctorId}/signature`, {
      method: "POST",
      body: fd,
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Signature upload failed");
      return;
    }
    setNotice("Digital signature PNG uploaded securely to private storage.");
    setSigVersion((v) => v + 1);
    await loadAll();
  }

  async function handleDelete(d: Doctor) {
    if (!confirm(`Delete signatory "${d.full_name}"?`)) return;
    const res = await fetch(`/api/doctors/${d.id}`, { method: "DELETE" });
    if (res.ok) {
      await loadAll();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F2942]">
          Doctors & Signatories Management
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage Pathologists, Medical Technologists, Radiologists, and Medical
          Examiners, assign default signatories, link auth users, and upload private
          digital signature PNGs for certified PDF reports.
        </p>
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

      {/* Add / Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0F2942]">
            {editingId ? "Edit Doctor / Signatory" : "Add New Doctor / Signatory"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-slate-500 underline"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Full Name *</span>
            <input
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              placeholder="e.g., John Paul E. Carolino"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Credentials</span>
            <input
              value={form.credentials}
              onChange={(e) => setForm({ ...form, credentials: e.target.value })}
              placeholder="e.g., MD, FPCR, FCTMRISP"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Specialty / Role *</span>
            <select
              value={form.role_type}
              onChange={(e) =>
                setForm({ ...form, role_type: e.target.value as DoctorRoleType })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="pathologist">Pathologist (APE Lab)</option>
              <option value="medtech">Medical Technologist (APE Lab)</option>
              <option value="radiologist">Radiologist (Chest X-Ray)</option>
              <option value="medical_examiner">Medical Examiner (MER)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">PRC License No.</span>
            <input
              value={form.prc_license_no}
              onChange={(e) => setForm({ ...form, prc_license_no: e.target.value })}
              placeholder="e.g., 0093774"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm"
            />
          </label>

          <label className="block sm:col-span-2">
            <span className="text-xs font-semibold text-slate-600">
              Linked Doctor Auth User (for Doctor QC Workspace)
            </span>
            <select
              value={form.profile_id}
              onChange={(e) => setForm({ ...form, profile_id: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="">— Not linked to a login account —</option>
              {doctorUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({u.email})
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-5 pt-4 sm:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.is_default_signatory}
                onChange={(e) =>
                  setForm({ ...form, is_default_signatory: e.target.checked })
                }
                className="rounded border-slate-300"
              />
              <span>Default Signatory for Specialty</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="rounded border-slate-300"
              />
              <span>Active</span>
            </label>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" />
            {editingId ? "Update Signatory" : "Add Signatory"}
          </button>
        </div>
      </form>

      {/* Signatories Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {!loading && doctors.length === 0 ? (
          <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">
            <Stethoscope className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            No doctors configured yet.
          </div>
        ) : (
          doctors.map((d) => {
            const linkedUser = doctorUsers.find((u) => u.id === d.profile_id);
            return (
              <div
                key={d.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[#0F2942]">
                        {d.full_name}
                        {d.credentials ? `, ${d.credentials}` : ""}
                      </h3>
                      {d.is_default_signatory && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-teal-200">
                          <CheckCircle2 className="h-3 w-3" /> Default
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-medium text-slate-600">
                      {formatSpecialtyLabel(d.role_type)}
                    </div>
                    <div className="mt-1 font-mono text-xs text-slate-500">
                      PRC Lic. No.: {d.prc_license_no || "—"}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Login Account:{" "}
                      {linkedUser ? (
                        <strong className="text-slate-700">{linkedUser.email}</strong>
                      ) : (
                        <span className="text-slate-400">Unlinked</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => startEdit(d)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      title="Edit doctor"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(d)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete doctor"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Signature Preview & Upload */}
                <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex h-12 w-36 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-2">
                    {d.signature_storage_path ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`/api/doctors/${d.id}/signature?v=${sigVersion}`}
                        alt={`${d.full_name} signature`}
                        className="max-h-10 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400">No signature PNG</span>
                    )}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{d.signature_storage_path ? "Replace PNG" : "Upload PNG"}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSignatureUpload(d.id, f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
