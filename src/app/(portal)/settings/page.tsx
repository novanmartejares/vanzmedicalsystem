import { Suspense } from "react";
import { requireRole } from "@/lib/auth/guards";
import { SettingsManagerClient } from "@/components/settings/SettingsManagerClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireRole(["admin"]);
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-slate-100" />}>
      <SettingsManagerClient />
    </Suspense>
  );
}
