import { requireRole } from "@/lib/auth/guards";
import { UploadCenterClient } from "@/components/uploads/UploadCenterClient";

export const dynamic = "force-dynamic";

export default async function UploadsPage() {
  await requireRole(["admin", "encoder"]);
  return <UploadCenterClient />;
}
