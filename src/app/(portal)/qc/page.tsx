import { requireRole } from "@/lib/auth/guards";
import { DoctorQcClient } from "@/components/qc/DoctorQcClient";

export const dynamic = "force-dynamic";

export default async function DoctorQcPage() {
  const ctx = await requireRole(["admin", "doctor"]);
  return <DoctorQcClient userRole={ctx.profile.role} doctor={ctx.doctor} />;
}
