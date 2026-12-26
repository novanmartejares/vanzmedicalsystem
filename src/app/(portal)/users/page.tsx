import { requireRole } from "@/lib/auth/guards";
import { UsersManagerClient } from "@/components/users/UsersManagerClient";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const ctx = await requireRole(["admin"]);
  return <UsersManagerClient currentUserId={ctx.userId} />;
}
