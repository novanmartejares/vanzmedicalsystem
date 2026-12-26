import { requireRole } from "@/lib/auth/guards";
import { DoctorsManagerClient } from "@/components/doctors/DoctorsManagerClient";

export const dynamic = "force-dynamic";

export default async function DoctorsPage() {
  await requireRole(["admin"]);
  return <DoctorsManagerClient />;
}
