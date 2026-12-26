import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { DoctorRoleType, UserRole } from "@/types/database";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRoleLabel(role: UserRole): string {
  switch (role) {
    case "admin":
      return "Administrator";
    case "doctor":
      return "Doctor / QC";
    case "encoder":
      return "Encoder";
  }
}

export function formatSpecialtyLabel(roleType: DoctorRoleType | null | undefined): string {
  switch (roleType) {
    case "pathologist":
      return "Pathologist (APE Lab)";
    case "medtech":
      return "Medical Technologist (APE Lab)";
    case "radiologist":
      return "Radiologist (Chest X-Ray)";
    case "medical_examiner":
      return "Medical Examiner (APE & PEME MER)";
    default:
      return "Unassigned Specialty";
  }
}

export function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
