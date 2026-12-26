import { requireRole } from "@/lib/auth/guards";
import { PatientOperationsBoard } from "@/components/patients/PatientOperationsBoard";
import { DoctorQcTracker } from "@/components/dashboard/DoctorQcTracker";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const ctx = await requireRole(["admin"]);
  return (
    <div className="space-y-6">
      <PatientOperationsBoard mode="admin" userRole={ctx.profile.role} />
      <DoctorQcTracker />
    </div>
  );
}
