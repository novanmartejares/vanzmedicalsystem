"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, CheckCircle2 } from "lucide-react";
import type { AuditLog } from "@/types/database";

export function DoctorQcTracker() {
  const [recentQc, setRecentQc] = useState<AuditLog[]>([]);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.auditLogs)) {
          const filtered = (j.auditLogs as AuditLog[])
            .filter((l) =>
              ["qc_approved", "qc_flagged", "zip_download_single", "zip_download_bulk"].includes(
                l.action
              )
            )
            .slice(0, 6);
          setRecentQc(filtered);
        }
      });
  }, []);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-teal-600" />
          <h2 className="text-sm font-bold text-[#0F2942]">
            Doctor QC & Release Activity Tracker
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold">
          <Link href="/qc" className="inline-flex items-center gap-1 text-teal-700 hover:underline">
            Open QC Queue <ArrowRight className="h-3 w-3" />
          </Link>
          <Link href="/settings" className="text-slate-500 hover:underline">
            Full Audit Log
          </Link>
        </div>
      </div>

      {recentQc.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">
          No Doctor QC approvals or ZIP exports recorded yet. Activity appears here in
          real time as doctors verify records and staff release ZIP packages.
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
          {recentQc.map((log) => (
            <div
              key={log.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                  <span className="truncate">{log.action.replace(/_/g, " ")}</span>
                </div>
                <div className="mt-0.5 truncate text-[11px] text-slate-500">
                  {log.actor_email || "Staff"} ({log.actor_role || "staff"})
                </div>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {new Date(log.created_at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
