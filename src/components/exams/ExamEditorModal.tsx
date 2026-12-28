"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import {
  PHYSICAL_EXAM_LABELS,
  type ChemistryItem,
  type Doctor,
  type ExamKind,
  type FitnessClass,
  type MerExamType,
  type NormalizedPatientRow,
  type PhysicalFindingKey,
  type PhysicalFindingsMap,
  type ReferenceLookup,
  type UserRole,
} from "@/types/database";
import { ExamStatusBadge } from "@/components/ui/StatusBadge";

const FINDING_KEYS: PhysicalFindingKey[] = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
];

function defaultPhysicalFindings(): PhysicalFindingsMap {
  const map = {} as PhysicalFindingsMap;
  for (const k of FINDING_KEYS) {
    map[k] = { status: k === "M" ? null : 1, remarks: null };
  }
  return map;
}

export function ExamEditorModal({
  patient,
  initialTab = "ape",
  userRole,
  doctors,
  lookups,
  onClose,
  onSaved,
}: {
  patient: NormalizedPatientRow;
  initialTab?: "demographics" | ExamKind;
  userRole: UserRole;
  doctors: Doctor[];
  lookups: ReferenceLookup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"demographics" | ExamKind>(initialTab);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Demographics state
  const [demo, setDemo] = useState({
    employee_name: patient.employee_name ?? "",
    company: patient.company ?? "",
    age: patient.age?.toString() ?? "",
    gender: patient.gender ?? "",
    hmo_no: patient.hmo_no ?? "",
    employee_no: patient.employee_no ?? "",
    address: patient.address ?? "",
    civil_status: patient.civil_status ?? "",
    birth_date: patient.birth_date ?? "",
    exam_date: patient.exam_date ?? "",
    package_tests: patient.package_tests ?? "",
    additional_tests: patient.additional_tests ?? "",
    compliance_status: patient.compliance_status ?? "PENDING",
    remarks: patient.remarks ?? "",
  });

  // APE Lab state
  const [ape, setApe] = useState({
    patient_no: patient.ape?.patient_no ?? "",
    exam_date: patient.ape?.exam_date ?? patient.exam_date ?? "",
    requested_by: patient.ape?.requested_by ?? patient.company ?? "",
    hemoglobin: patient.ape?.hemoglobin ?? "",
    hematocrit: patient.ape?.hematocrit ?? "",
    wbc: patient.ape?.wbc ?? "",
    rbc: patient.ape?.rbc ?? "",
    neutrophils: patient.ape?.neutrophils ?? "",
    lymphocytes: patient.ape?.lymphocytes ?? "",
    eosinophils: patient.ape?.eosinophils ?? "",
    monocytes: patient.ape?.monocytes ?? "",
    stabs: patient.ape?.stabs ?? "",
    basophils: patient.ape?.basophils ?? "",
    platelet_count: patient.ape?.platelet_count ?? "",
    blood_type: patient.ape?.blood_type ?? "",
    rh_type: patient.ape?.rh_type ?? "",
    esr: patient.ape?.esr ?? "",
    urine_color: patient.ape?.urine_color ?? "YELLOW",
    urine_turbidity: patient.ape?.urine_turbidity ?? "CLEAR",
    urine_specific_gravity: patient.ape?.urine_specific_gravity ?? "1.020",
    urine_reaction: patient.ape?.urine_reaction ?? "ACIDIC",
    urine_protein: patient.ape?.urine_protein ?? "NEGATIVE",
    urine_sugar: patient.ape?.urine_sugar ?? "NEGATIVE",
    urine_rbc: patient.ape?.urine_rbc ?? "0-1",
    urine_wbc: patient.ape?.urine_wbc ?? "0-2",
    urine_amorphous: patient.ape?.urine_amorphous ?? "",
    urine_epithelial_cells: patient.ape?.urine_epithelial_cells ?? "FEW",
    urine_bacteria: patient.ape?.urine_bacteria ?? "RARE",
    urine_uric_acid: patient.ape?.urine_uric_acid ?? "",
    urine_mucus_thread: patient.ape?.urine_mucus_thread ?? "",
    urine_calcium_oxalate: patient.ape?.urine_calcium_oxalate ?? "",
    urine_yeast_cells: patient.ape?.urine_yeast_cells ?? "",
    fecal_color: patient.ape?.fecal_color ?? "BROWN",
    fecal_consistency: patient.ape?.fecal_consistency ?? "FORMED",
    fecal_rbc: patient.ape?.fecal_rbc ?? "",
    fecal_pus_cells: patient.ape?.fecal_pus_cells ?? "",
    fecal_ova_parasites:
      patient.ape?.fecal_ova_parasites ?? "NO INTESTINAL PARASITE SEEN",
    chemistry_results: (patient.ape?.chemistry_results ?? []) as ChemistryItem[],
    lab_remarks: patient.ape?.lab_remarks ?? "",
    medtech_id: patient.ape?.medtech_id ?? "",
    pathologist_id: patient.ape?.pathologist_id ?? "",
  });

  // MER state
  const [mer, setMer] = useState({
    mer_type: (patient.mer?.mer_type ?? "APE") as MerExamType,
    exam_no: patient.mer?.exam_no ?? "",
    exam_date: patient.mer?.exam_date ?? patient.exam_date ?? "",
    company: patient.mer?.company ?? patient.company ?? "",
    past_medical_history: patient.mer?.past_medical_history ?? "Unremarkable",
    present_illness: patient.mer?.present_illness ?? "Unremarkable",
    family_history: patient.mer?.family_history ?? "Unremarkable",
    personal_social_history:
      patient.mer?.personal_social_history ?? "Unremarkable",
    lmp: patient.mer?.lmp ?? "",
    height_cm: patient.mer?.height_cm?.toString() ?? "",
    weight_kg: patient.mer?.weight_kg?.toString() ?? "",
    pulse_rate: patient.mer?.pulse_rate?.toString() ?? "80",
    blood_pressure: patient.mer?.blood_pressure ?? "120/80",
    visual_acuity_right: patient.mer?.visual_acuity_right ?? "20/20",
    visual_acuity_left: patient.mer?.visual_acuity_left ?? "20/20",
    physical_findings:
      patient.mer?.physical_findings && Object.keys(patient.mer.physical_findings).length > 0
        ? patient.mer.physical_findings
        : defaultPhysicalFindings(),
    chest_xray_no: patient.mer?.chest_xray_no ?? patient.xray?.xray_no ?? "",
    chest_xray_impression:
      patient.mer?.chest_xray_impression ?? patient.xray?.impression ?? "Normal",
    lab_cbc: patient.mer?.lab_cbc ?? "Normal",
    lab_urinalysis: patient.mer?.lab_urinalysis ?? "Normal",
    lab_fecalysis: patient.mer?.lab_fecalysis ?? "",
    lab_ecg: patient.mer?.lab_ecg ?? "",
    lab_pap_smear: patient.mer?.lab_pap_smear ?? "",
    lab_pregnancy_test: patient.mer?.lab_pregnancy_test ?? "",
    lab_hbsag: patient.mer?.lab_hbsag ?? "",
    lab_drug_test: patient.mer?.lab_drug_test ?? "",
    diagnoses: (patient.mer?.diagnoses?.length
      ? patient.mer.diagnoses
      : ["Essentially Normal"]) as string[],
    recommendations: (patient.mer?.recommendations?.length
      ? patient.mer.recommendations
      : ["Physically Fit."]) as string[],
    fitness_class: (patient.mer?.fitness_class ?? "") as FitnessClass | "",
    include_covid_disclaimer: patient.mer?.include_covid_disclaimer ?? false,
    examiner_id: patient.mer?.examiner_id ?? "",
  });

  // X-Ray state
  const [xray, setXray] = useState({
    xray_no: patient.xray?.xray_no ?? "",
    exam_date: patient.xray?.exam_date ?? patient.exam_date ?? "",
    company: patient.xray?.company ?? patient.company ?? "",
    examination_type: patient.xray?.examination_type ?? "CHEST PA",
    finding_code: patient.xray?.finding_code?.toString() ?? "1",
    site_code: patient.xray?.site_code?.toString() ?? "1",
    site_label: patient.xray?.site_label ?? "",
    findings:
      patient.xray?.findings ??
      "No abnormal opacity seen in the visualized lung fields.\nHeart is not enlarged.\nPulmonary vascularity is within normal limits.\nVisualized sulci and hemidiaphragm are unremarkable.\nThe visualized osseous structures appear intact.",
    impression:
      patient.xray?.impression ?? "Unremarkable radiographic chest findings",
    radiologist_id: patient.xray?.radiologist_id ?? "",
  });

  const chestPresets = lookups.filter((l) => l.category === "chest_pa_finding");
  const chestSites = lookups.filter((l) => l.category === "chest_pa_site");
  const diagRecos = lookups.filter((l) => l.category === "diag_reco");
  const chemNormalValues = lookups.filter(
    (l) => l.category === "normal_value" && l.secondary_value === "Chemistry"
  );

  // Determine lock state for current exam tab
  const currentExamRecord =
    tab === "ape" ? patient.ape : tab === "mer" ? patient.mer : tab === "xray" ? patient.xray : null;
  const isLockedForEncoder =
    userRole === "encoder" && currentExamRecord?.qc_status === "qc_approved";

  // Live BMI calculation for MER
  const computedBmi = (() => {
    const h = Number(mer.height_cm);
    const w = Number(mer.weight_kg);
    if (h > 0 && w > 0) {
      return (w / ((h / 100) * (h / 100))).toFixed(1);
    }
    return "-";
  })();

  useEffect(() => {
    setError(null);
    setNotice(null);
  }, [tab]);

  async function handleSave(unlock = false) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (tab === "demographics") {
        const res = await fetch(`/api/patients/${patient.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(demo),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to update patient");
        setNotice("Patient demographics saved.");
        onSaved();
        return;
      }

      let payload: Record<string, unknown> = {};
      if (tab === "ape") {
        payload = {
          ...ape,
          medtech_id: ape.medtech_id || null,
          pathologist_id: ape.pathologist_id || null,
          unlock,
        };
      } else if (tab === "mer") {
        payload = {
          ...mer,
          height_cm: mer.height_cm ? Number(mer.height_cm) : null,
          weight_kg: mer.weight_kg ? Number(mer.weight_kg) : null,
          pulse_rate: mer.pulse_rate ? Number(mer.pulse_rate) : null,
          fitness_class: mer.fitness_class || null,
          examiner_id: mer.examiner_id || null,
          diagnoses: mer.diagnoses.filter((s) => s.trim() !== ""),
          recommendations: mer.recommendations.filter((s) => s.trim() !== ""),
          unlock,
        };
      } else if (tab === "xray") {
        payload = {
          ...xray,
          finding_code: xray.finding_code ? Number(xray.finding_code) : null,
          site_code: xray.site_code ? Number(xray.site_code) : null,
          radiologist_id: xray.radiologist_id || null,
          unlock,
        };
      }

      const res = await fetch(`/api/patients/${patient.id}/exams/${tab}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save exam");

      setNotice(
        unlock
          ? "Exam unlocked and returned to Pending QC."
          : currentExamRecord?.qc_status === "flagged"
          ? "Revision saved and resubmitted for Doctor QC!"
          : "Exam saved and queued for Doctor QC."
      );
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-[#0F2942]">
              {patient.employee_name}
            </h2>
            <p className="text-xs text-slate-500">
              {patient.company || "No Company"} • HMO: {patient.hmo_no || "—"} •{" "}
              {patient.age ?? "?"} / {patient.gender || "—"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-white px-6 pt-3">
          {(
            [
              { id: "demographics", label: "Demographics", status: null },
              { id: "ape", label: "APE Lab", status: patient.ape?.qc_status ?? "missing" },
              { id: "mer", label: "MER (APE/PEME)", status: patient.mer?.qc_status ?? "missing" },
              { id: "xray", label: "Chest X-Ray", status: patient.xray?.qc_status ?? "missing" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                tab === t.id
                  ? "border-teal-600 text-teal-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <span>{t.label}</span>
              {t.status && <ExamStatusBadge status={t.status} compact />}
            </button>
          ))}
        </div>

        {/* Flagged Alert / Locked Banner */}
        <div className="space-y-2 px-6 pt-3">
          {currentExamRecord?.qc_status === "flagged" && currentExamRecord.qc_notes && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <div className="font-semibold">Flagged by Doctor for Revision:</div>
                <div className="mt-0.5">{currentExamRecord.qc_notes}</div>
              </div>
            </div>
          )}

          {isLockedForEncoder && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <Lock className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                This exam has been <strong>QC-approved and locked</strong> by a
                doctor. Encoders have read-only access.
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-800">
              {notice}
            </div>
          )}
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {tab === "demographics" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ["employee_name", "Employee Name"],
                  ["company", "Company"],
                  ["age", "Age"],
                  ["gender", "Gender"],
                  ["hmo_no", "HMO No."],
                  ["employee_no", "Employee No."],
                  ["civil_status", "Civil Status"],
                  ["birth_date", "Birth Date"],
                  ["exam_date", "Exam Date"],
                  ["package_tests", "Package Tests"],
                  ["additional_tests", "Additional Tests"],
                  ["compliance_status", "Compliance Status"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="block">
                  <span className="text-xs font-semibold text-slate-600">{label}</span>
                  <input
                    value={demo[key]}
                    onChange={(e) => setDemo({ ...demo, [key]: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="text-xs font-semibold text-slate-600">Address</span>
                <input
                  value={demo.address}
                  onChange={(e) => setDemo({ ...demo, address: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none"
                />
              </label>
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="text-xs font-semibold text-slate-600">Remarks</span>
                <textarea
                  rows={2}
                  value={demo.remarks}
                  onChange={(e) => setDemo({ ...demo, remarks: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-500 focus:outline-none"
                />
              </label>
            </div>
          )}

          {tab === "ape" && (
            <fieldset disabled={isLockedForEncoder} className="space-y-6 disabled:opacity-75">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Patient No.</span>
                  <input
                    value={ape.patient_no}
                    onChange={(e) => setApe({ ...ape, patient_no: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Exam Date</span>
                  <input
                    value={ape.exam_date}
                    onChange={(e) => setApe({ ...ape, exam_date: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Requested By</span>
                  <input
                    value={ape.requested_by}
                    onChange={(e) => setApe({ ...ape, requested_by: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
              </div>

              {/* Hematology */}
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-teal-700">
                  Hematology (CBC)
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                  {(
                    [
                      ["hemoglobin", "Hemoglobin"],
                      ["hematocrit", "Hematocrit"],
                      ["wbc", "WBC"],
                      ["rbc", "RBC"],
                      ["neutrophils", "Neutrophils"],
                      ["lymphocytes", "Lymphocytes"],
                      ["eosinophils", "Eosinophils"],
                      ["monocytes", "Monocytes"],
                      ["stabs", "Stabs"],
                      ["basophils", "Basophils"],
                      ["platelet_count", "Platelet Count"],
                      ["blood_type", "Blood Type"],
                      ["rh_type", "Rh Type"],
                      ["esr", "ESR"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block">
                      <span className="text-[11px] font-medium text-slate-600">{label}</span>
                      <input
                        value={ape[key]}
                        onChange={(e) => setApe({ ...ape, [key]: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Urinalysis */}
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-teal-700">
                  Urinalysis
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                  {(
                    [
                      ["urine_color", "Color"],
                      ["urine_turbidity", "Turbidity"],
                      ["urine_specific_gravity", "Specific Gravity"],
                      ["urine_reaction", "Reaction"],
                      ["urine_protein", "Protein"],
                      ["urine_sugar", "Sugar"],
                      ["urine_rbc", "RBC"],
                      ["urine_wbc", "WBC"],
                      ["urine_bacteria", "Bacteria"],
                      ["urine_epithelial_cells", "Epithelial Cells"],
                      ["urine_amorphous", "Amorphous Urates/Phos."],
                      ["urine_mucus_thread", "Mucus Thread"],
                      ["urine_uric_acid", "Uric Acid"],
                      ["urine_calcium_oxalate", "Calcium Oxalate"],
                      ["urine_yeast_cells", "Yeast Cells"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block">
                      <span className="text-[11px] font-medium text-slate-600">{label}</span>
                      <input
                        value={ape[key]}
                        onChange={(e) => setApe({ ...ape, [key]: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Fecalysis */}
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-teal-700">
                  Fecalysis
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {(
                    [
                      ["fecal_color", "Color"],
                      ["fecal_consistency", "Consistency"],
                      ["fecal_rbc", "RBC"],
                      ["fecal_pus_cells", "Pus Cells"],
                      ["fecal_ova_parasites", "Ova / Parasites"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block">
                      <span className="text-[11px] font-medium text-slate-600">{label}</span>
                      <input
                        value={ape[key]}
                        onChange={(e) => setApe({ ...ape, [key]: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Chemistry / Additional */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    Clinical Chemistry / Additional Tests
                  </h3>
                  <div className="flex items-center gap-2">
                    <select
                      onChange={(e) => {
                        const hit = chemNormalValues.find((c) => c.id === e.target.value);
                        if (!hit) return;
                        setApe({
                          ...ape,
                          chemistry_results: [
                            ...ape.chemistry_results,
                            {
                              test_name: hit.label,
                              normal_value: hit.value ?? "",
                              result: "",
                            },
                          ],
                        });
                        e.target.value = "";
                      }}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                      defaultValue=""
                    >
                      <option value="">+ Add from Normal Values...</option>
                      {chemNormalValues.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label} ({c.value})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setApe({
                          ...ape,
                          chemistry_results: [
                            ...ape.chemistry_results,
                            { test_name: "", normal_value: "", result: "" },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" /> Custom Row
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  {ape.chemistry_results.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input
                        placeholder="Test name"
                        value={item.test_name}
                        onChange={(e) => {
                          const next = [...ape.chemistry_results];
                          next[idx] = { ...next[idx], test_name: e.target.value };
                          setApe({ ...ape, chemistry_results: next });
                        }}
                        className="col-span-4 rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                      <input
                        placeholder="Normal value"
                        value={item.normal_value}
                        onChange={(e) => {
                          const next = [...ape.chemistry_results];
                          next[idx] = { ...next[idx], normal_value: e.target.value };
                          setApe({ ...ape, chemistry_results: next });
                        }}
                        className="col-span-4 rounded-md border border-slate-300 px-2.5 py-1 text-sm"
                      />
                      <input
                        placeholder="Result"
                        value={item.result}
                        onChange={(e) => {
                          const next = [...ape.chemistry_results];
                          next[idx] = { ...next[idx], result: e.target.value };
                          setApe({ ...ape, chemistry_results: next });
                        }}
                        className="col-span-3 rounded-md border border-slate-300 px-2.5 py-1 text-sm font-medium"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setApe({
                            ...ape,
                            chemistry_results: ape.chemistry_results.filter((_, i) => i !== idx),
                          })
                        }
                        className="col-span-1 flex items-center justify-center rounded-md text-rose-500 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Signatories */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">
                    Assigned Medical Technologist
                  </span>
                  <select
                    value={ape.medtech_id}
                    onChange={(e) => setApe({ ...ape, medtech_id: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    <option value="">Default MedTech</option>
                    {doctors
                      .filter((d) => d.role_type === "medtech")
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name}, {d.credentials} (Lic: {d.prc_license_no})
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">
                    Assigned Pathologist
                  </span>
                  <select
                    value={ape.pathologist_id}
                    onChange={(e) => setApe({ ...ape, pathologist_id: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    <option value="">Default Pathologist</option>
                    {doctors
                      .filter((d) => d.role_type === "pathologist")
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name}, {d.credentials} (Lic: {d.prc_license_no})
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </fieldset>
          )}

          {tab === "mer" && (
            <fieldset disabled={isLockedForEncoder} className="space-y-5 disabled:opacity-75">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">MER Type</span>
                  <select
                    value={mer.mer_type}
                    onChange={(e) =>
                      setMer({
                        ...mer,
                        mer_type: e.target.value as MerExamType,
                        include_covid_disclaimer: e.target.value === "PEME",
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-medium"
                  >
                    <option value="APE">APE MER</option>
                    <option value="PEME">PEME MER</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Exam No.</span>
                  <input
                    value={mer.exam_no}
                    onChange={(e) => setMer({ ...mer, exam_no: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Exam Date</span>
                  <input
                    value={mer.exam_date}
                    onChange={(e) => setMer({ ...mer, exam_date: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Medical Examiner</span>
                  <select
                    value={mer.examiner_id}
                    onChange={(e) => setMer({ ...mer, examiner_id: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  >
                    <option value="">Default Examiner</option>
                    {doctors
                      .filter((d) => d.role_type === "medical_examiner")
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name}, {d.credentials}
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              {/* Vitals */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-6">
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Height (cm)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={mer.height_cm}
                    onChange={(e) => setMer({ ...mer, height_cm: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Weight (kg)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={mer.weight_kg}
                    onChange={(e) => setMer({ ...mer, weight_kg: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                  />
                </label>
                <div className="flex flex-col justify-center">
                  <span className="text-[11px] font-semibold text-slate-600">BMI (Auto)</span>
                  <span className="mt-1 font-mono text-sm font-bold text-[#0F2942]">
                    {computedBmi}
                  </span>
                </div>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Pulse (bpm)</span>
                  <input
                    type="number"
                    value={mer.pulse_rate}
                    onChange={(e) => setMer({ ...mer, pulse_rate: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">BP</span>
                  <input
                    value={mer.blood_pressure}
                    onChange={(e) => setMer({ ...mer, blood_pressure: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                  />
                </label>
                <div className="grid grid-cols-2 gap-1">
                  <label className="block">
                    <span className="text-[10px] font-semibold text-slate-600">VA [R]</span>
                    <input
                      value={mer.visual_acuity_right}
                      onChange={(e) => setMer({ ...mer, visual_acuity_right: e.target.value })}
                      className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-semibold text-slate-600">VA [L]</span>
                    <input
                      value={mer.visual_acuity_left}
                      onChange={(e) => setMer({ ...mer, visual_acuity_left: e.target.value })}
                      className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
                    />
                  </label>
                </div>
              </div>

              {/* History */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(
                  [
                    ["past_medical_history", "Past Medical History"],
                    ["present_illness", "Present Illness"],
                    ["family_history", "Family History"],
                    ["personal_social_history", "Personal & Social History"],
                  ] as const
                ).map(([k, lbl]) => (
                  <label key={k} className="block">
                    <span className="text-xs font-semibold text-slate-600">{lbl}</span>
                    <input
                      value={mer[k]}
                      onChange={(e) => setMer({ ...mer, [k]: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </label>
                ))}
              </div>

              {/* Physical Findings A-M */}
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-teal-700">
                  Physical Examination Findings (1 = Normal, 2 = Positive, 3 = Refused)
                </h3>
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">System</th>
                        <th className="px-3 py-2">Finding</th>
                        <th className="px-3 py-2">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {FINDING_KEYS.map((k) => {
                        const entry = mer.physical_findings[k] ?? { status: null, remarks: null };
                        return (
                          <tr key={k}>
                            <td className="px-3 py-1.5 font-medium text-slate-800">
                              {k}. {PHYSICAL_EXAM_LABELS[k]}
                            </td>
                            <td className="px-3 py-1.5">
                              <select
                                value={entry.status ?? ""}
                                onChange={(e) => {
                                  const val = e.target.value
                                    ? (Number(e.target.value) as 1 | 2 | 3)
                                    : null;
                                  setMer({
                                    ...mer,
                                    physical_findings: {
                                      ...mer.physical_findings,
                                      [k]: { ...entry, status: val },
                                    },
                                  });
                                }}
                                className="rounded border border-slate-300 px-2 py-0.5 text-xs"
                              >
                                <option value="">Not Examined</option>
                                <option value="1">1 - Normal (N)</option>
                                <option value="2">2 - Positive (P)</option>
                                <option value="3">3 - Refused</option>
                              </select>
                            </td>
                            <td className="px-3 py-1.5">
                              <input
                                value={entry.remarks ?? ""}
                                onChange={(e) =>
                                  setMer({
                                    ...mer,
                                    physical_findings: {
                                      ...mer.physical_findings,
                                      [k]: { ...entry, remarks: e.target.value || null },
                                    },
                                  })
                                }
                                placeholder="Optional remarks"
                                className="w-full rounded border border-slate-200 px-2 py-0.5 text-xs"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Lab & Diagnostic Summary */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    Diagnostic & Laboratory Summary
                  </h3>
                  {(patient.xray || patient.ape) && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextMer = { ...mer };
                        if (patient.xray) {
                          if (patient.xray.xray_no) {
                            nextMer.chest_xray_no = patient.xray.xray_no;
                          }
                          if (patient.xray.impression) {
                            nextMer.chest_xray_impression = patient.xray.impression;
                          }
                        }
                        if (patient.ape) {
                          if (
                            patient.ape.hemoglobin ||
                            patient.ape.hematocrit ||
                            patient.ape.wbc
                          ) {
                            nextMer.lab_cbc =
                              patient.ape.lab_remarks &&
                              /anemia|leuko|thrombo|elevated|low|high/i.test(
                                patient.ape.lab_remarks
                              )
                                ? patient.ape.lab_remarks
                                : "Normal";
                          }
                          if (
                            patient.ape.urine_color ||
                            patient.ape.urine_protein ||
                            patient.ape.urine_sugar
                          ) {
                            const flags: string[] = [];
                            if (
                              patient.ape.urine_sugar &&
                              !/^neg/i.test(patient.ape.urine_sugar)
                            ) {
                              flags.push(`Sugar: ${patient.ape.urine_sugar}`);
                            }
                            if (
                              patient.ape.urine_protein &&
                              !/^neg/i.test(patient.ape.urine_protein)
                            ) {
                              flags.push(`Protein: ${patient.ape.urine_protein}`);
                            }
                            nextMer.lab_urinalysis =
                              flags.length > 0 ? flags.join(", ") : "Normal";
                          }
                          if (patient.ape.fecal_ova_parasites) {
                            nextMer.lab_fecalysis = patient.ape.fecal_ova_parasites;
                          }
                        }
                        setMer(nextMer);
                        setNotice(
                          "Auto-filled X-Ray & Lab summary fields from uploaded records. Click Save Changes to persist."
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Auto-Fill from X-Ray & APE
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Chest X-Ray No.</span>
                  <input
                    value={mer.chest_xray_no}
                    onChange={(e) => setMer({ ...mer, chest_xray_no: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="text-[11px] font-semibold text-slate-600">X-Ray Impression</span>
                  <input
                    value={mer.chest_xray_impression}
                    onChange={(e) => setMer({ ...mer, chest_xray_impression: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">CBC</span>
                  <input
                    value={mer.lab_cbc}
                    onChange={(e) => setMer({ ...mer, lab_cbc: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Urinalysis</span>
                  <input
                    value={mer.lab_urinalysis}
                    onChange={(e) => setMer({ ...mer, lab_urinalysis: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Fecalysis</span>
                  <input
                    value={mer.lab_fecalysis}
                    onChange={(e) => setMer({ ...mer, lab_fecalysis: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">ECG</span>
                  <input
                    value={mer.lab_ecg}
                    onChange={(e) => setMer({ ...mer, lab_ecg: e.target.value })}
                    className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
                {mer.mer_type === "PEME" ? (
                  <>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Pregnancy Test</span>
                      <input
                        value={mer.lab_pregnancy_test}
                        onChange={(e) => setMer({ ...mer, lab_pregnancy_test: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">HBsAg Screening</span>
                      <input
                        value={mer.lab_hbsag}
                        onChange={(e) => setMer({ ...mer, lab_hbsag: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Drug Test</span>
                      <input
                        value={mer.lab_drug_test}
                        onChange={(e) => setMer({ ...mer, lab_drug_test: e.target.value })}
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Fitness Class</span>
                      <select
                        value={mer.fitness_class}
                        onChange={(e) =>
                          setMer({ ...mer, fitness_class: e.target.value as FitnessClass | "" })
                        }
                        className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm font-semibold"
                      >
                        <option value="">None</option>
                        <option value="CLASS_A">Class A — Physically Fit</option>
                        <option value="CLASS_B">Class B — Minor Ailments</option>
                        <option value="CLASS_C">Class C — Unfit / Upgradable</option>
                        <option value="PENDING">Pending</option>
                      </select>
                    </label>
                  </>
                ) : (
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Pap Smear</span>
                    <input
                      value={mer.lab_pap_smear}
                      onChange={(e) => setMer({ ...mer, lab_pap_smear: e.target.value })}
                      className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                    />
                  </label>
                )}
              </div>
              </div>

              {/* Diagnoses & Recommendations with Preset Picker */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    Diagnoses & Recommendations
                  </h3>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const hit = diagRecos.find((d) => d.id === e.target.value);
                      if (!hit) return;
                      const nextD = mer.diagnoses.filter((d) => d !== "Essentially Normal");
                      const nextR = mer.recommendations.filter((r) => r !== "Physically Fit.");
                      setMer({
                        ...mer,
                        diagnoses: [...nextD, hit.label].slice(0, 7),
                        recommendations: hit.value ? [...nextR, hit.value].slice(0, 7) : nextR,
                      });
                      e.target.value = "";
                    }}
                    className="max-w-xs rounded-md border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="">+ Quick Add Diagnosis & Reco Preset...</option>
                    {diagRecos.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code ? `${d.code}. ` : ""}
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <span className="text-xs font-semibold text-slate-600">
                      Diagnoses (one per line, max 7)
                    </span>
                    <textarea
                      rows={4}
                      value={mer.diagnoses.join("\n")}
                      onChange={(e) =>
                        setMer({ ...mer, diagnoses: e.target.value.split("\n").slice(0, 7) })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"
                    />
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-slate-600">
                      Recommendations (one per line, max 7)
                    </span>
                    <textarea
                      rows={4}
                      value={mer.recommendations.join("\n")}
                      onChange={(e) =>
                        setMer({
                          ...mer,
                          recommendations: e.target.value.split("\n").slice(0, 7),
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm"
                    />
                  </div>
                </div>
              </div>
            </fieldset>
          )}

          {tab === "xray" && (
            <fieldset disabled={isLockedForEncoder} className="space-y-4 disabled:opacity-75">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">X-Ray No.</span>
                  <input
                    value={xray.xray_no}
                    onChange={(e) => setXray({ ...xray, xray_no: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Exam Date</span>
                  <input
                    value={xray.exam_date}
                    onChange={(e) => setXray({ ...xray, exam_date: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Examination</span>
                  <input
                    value={xray.examination_type}
                    onChange={(e) => setXray({ ...xray, examination_type: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">Radiologist</span>
                  <select
                    value={xray.radiologist_id}
                    onChange={(e) => setXray({ ...xray, radiologist_id: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    <option value="">Default Radiologist</option>
                    {doctors
                      .filter((d) => d.role_type === "radiologist")
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name}, {d.credentials}
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">
                    CHEST PA Preset Code
                  </span>
                  <select
                    value={xray.finding_code}
                    onChange={(e) => {
                      const code = e.target.value;
                      const hit = chestPresets.find((p) => p.code === code);
                      setXray({
                        ...xray,
                        finding_code: code,
                        findings: hit?.value || xray.findings,
                        impression: hit?.secondary_value || xray.impression,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    {chestPresets.map((p) => (
                      <option key={p.id} value={p.code ?? ""}>
                        {p.code} — {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">
                    Anatomical Site Code
                  </span>
                  <select
                    value={xray.site_code}
                    onChange={(e) => {
                      const code = e.target.value;
                      const hit = chestSites.find((s) => s.code === code);
                      setXray({
                        ...xray,
                        site_code: code,
                        site_label: hit?.value ?? "",
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    {chestSites.map((s) => (
                      <option key={s.id} value={s.code ?? ""}>
                        {s.code} — {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Radiographic Findings</span>
                <textarea
                  rows={5}
                  value={xray.findings}
                  onChange={(e) => setXray({ ...xray, findings: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Impression</span>
                <textarea
                  rows={2}
                  value={xray.impression}
                  onChange={(e) => setXray({ ...xray, impression: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm font-medium"
                />
              </label>
            </fieldset>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <div className="text-xs text-slate-500">
            {tab === "demographics"
              ? "Changes update patient compliance metadata."
              : isLockedForEncoder
              ? "Locked by Doctor QC."
              : "Saving submits exam into Pending QC for Doctor review."}
          </div>
          <div className="flex items-center gap-2">
            {tab !== "demographics" && currentExamRecord && (
              <a
                href={`/api/preview/pdf/${patient.id}/${tab}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                <ExternalLink className="h-4 w-4" />
                Preview PDF
              </a>
            )}
            {userRole === "admin" &&
              tab !== "demographics" &&
              currentExamRecord?.qc_status === "qc_approved" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                >
                  <Unlock className="h-4 w-4" />
                  Unlock & Re-queue QC
                </button>
              )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Close
            </button>
            {!isLockedForEncoder && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving
                  ? "Saving..."
                  : currentExamRecord?.qc_status === "flagged"
                  ? "Save & Resubmit for QC"
                  : "Save Changes"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
