import { requireRole } from "@/lib/auth/guards";
import { PatientOperationsBoard } from "@/components/patients/PatientOperationsBoard";

export const dynamic = "force-dynamic";

export default async function EncoderWorkspacePage() {
  const ctx = await requireRole(["admin", "encoder"]);
  return <PatientOperationsBoard mode="encoder" userRole={ctx.profile.role} />;
}
