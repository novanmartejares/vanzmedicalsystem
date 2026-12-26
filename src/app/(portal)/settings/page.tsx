import { requireRole } from "@/lib/auth/guards";
import { SettingsManagerClient } from "@/components/settings/SettingsManagerClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireRole(["admin"]);
  return <SettingsManagerClient />;
}
