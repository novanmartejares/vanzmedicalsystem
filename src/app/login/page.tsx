import { redirect } from "next/navigation";
import { getAuthContext, getRoleHomePath } from "@/lib/auth/guards";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { LoginForm } from "@/components/auth/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const configured = isSupabaseConfigured();
  if (configured) {
    const ctx = await getAuthContext();
    if (ctx) {
      redirect(getRoleHomePath(ctx.profile.role));
    }
  }

  return <LoginForm isConfigured={configured} />;
}
