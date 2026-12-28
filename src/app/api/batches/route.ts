import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { searchParams } = new URL(request.url);
  const withProgress = searchParams.get("withProgress") === "true";

  const supabase = await createClient();

  if (withProgress) {
    const { data, error } = await supabase.rpc("get_batches_with_progress");
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ batches: data ?? [] });
  }

  const { data, error } = await supabase
    .from("compliance_batches")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ batches: data ?? [] });
}
