import { redirect } from "next/navigation";
import { getAuthContext, getRoleHomePath } from "@/lib/auth/guards";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    redirect("/login");
  }

  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login");
  }

  redirect(getRoleHomePath(ctx.profile.role));
}
