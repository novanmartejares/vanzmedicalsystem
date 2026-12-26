"use client";

import { CheckCircle2, Clock, Flag, MinusCircle } from "lucide-react";
import type { QcStatus } from "@/types/database";
import { cn } from "@/lib/utils";

export function ExamStatusBadge({
  status,
  compact = false,
}: {
  status: QcStatus | "missing" | null | undefined;
  compact?: boolean;
}) {
  if (!status || status === "missing") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 font-medium text-slate-600",
          compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
        )}
      >
        <MinusCircle className="h-3 w-3 text-slate-400" />
        Missing
      </span>
    );
  }

  if (status === "qc_approved") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 font-medium text-emerald-700",
          compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
        )}
      >
        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
        QC Approved
      </span>
    );
  }

  if (status === "flagged") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 font-medium text-rose-700",
          compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
        )}
      >
        <Flag className="h-3 w-3 text-rose-600" />
        Flagged
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 font-medium text-amber-800",
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
      )}
    >
      <Clock className="h-3 w-3 text-amber-600" />
      Pending QC
    </span>
  );
}

export function ComplianceStatusBadge({ status }: { status: string | null | undefined }) {
  const upper = (status ?? "PENDING").toUpperCase();
  if (upper === "COMPLETE") {
    return (
      <span className="inline-flex items-center rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-inset ring-teal-200">
        COMPLETE
      </span>
    );
  }
  if (upper === "INCOMPLETE") {
    return (
      <span className="inline-flex items-center rounded-md bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700 ring-1 ring-inset ring-orange-200">
        INCOMPLETE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200">
      {upper}
    </span>
  );
}
