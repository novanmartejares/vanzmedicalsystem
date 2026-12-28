import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, actor_email, actor_role, action, entity_type, entity_id, created_at")
    .in("action", [
      "qc_approved",
      "qc_flagged",
      "zip_download_single",
      "zip_download_bulk",
    ])
    .order("created_at", { ascending: false })
    .limit(6);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ logs: data ?? [] });
}
