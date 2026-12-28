"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";

export interface PatientOption {
  id: string;
  label: string;
}

/**
 * Fast searchable combobox for reconciling Excel rows against 1,500+ Compliance patients
 * without rendering 1,500 <option> DOM nodes per row.
 */
export function PatientMatchPicker({
  options,
  value,
  onChange,
}: {
  options: PatientOption[];
  value: string;
  onChange: (nextId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selectedLabel = useMemo(
    () => options.find((o) => o.id === value)?.label ?? "",
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 30);
    const hits: PatientOption[] = [];
    for (const opt of options) {
      if (opt.label.toLowerCase().includes(q)) {
        hits.push(opt);
        if (hits.length >= 30) break;
      }
    }
    return hits;
  }, [options, query]);

  if (!open) {
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setQuery("");
          }}
          className={`flex w-full max-w-md items-center justify-between rounded-md border px-2.5 py-1 text-left text-xs transition ${
            value
              ? "border-slate-300 bg-white text-slate-800 hover:border-teal-500"
              : "border-rose-300 bg-rose-50/50 text-rose-700 hover:border-rose-400"
          }`}
        >
          <span className="truncate">
            {selectedLabel || "— Unmatched (click to search patient) —"}
          </span>
          <Search className="ml-2 h-3 w-3 shrink-0 text-slate-400" />
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            title="Clear match (skip row)"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full max-w-md">
      <div className="flex items-center gap-1">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type patient name or HMO no..."
          className="w-full rounded-md border border-teal-500 bg-white px-2.5 py-1 text-xs focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
        >
          Done
        </button>
      </div>
      <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <button
          type="button"
          onClick={() => {
            onChange("");
            setOpen(false);
          }}
          className="w-full border-b border-slate-100 px-3 py-1.5 text-left text-xs text-rose-600 hover:bg-rose-50"
        >
          — Skip / Leave Unmatched —
        </button>
        {filtered.length === 0 ? (
          <div className="px-3 py-2 text-xs text-slate-400">
            No matching patients found.
          </div>
        ) : (
          filtered.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                onChange(opt.id);
                setOpen(false);
              }}
              className={`w-full px-3 py-1.5 text-left text-xs hover:bg-teal-50 ${
                opt.id === value
                  ? "bg-teal-50 font-semibold text-teal-800"
                  : "text-slate-700"
              }`}
            >
              {opt.label}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
