import { requireAuth } from "@/lib/auth/guards";
import { AppShell } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireAuth();

  return (
    <AppShell profile={ctx.profile} doctor={ctx.doctor}>
      {children}
    </AppShell>
  );
}
