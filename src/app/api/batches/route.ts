import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("compliance_batches")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ batches: data ?? [] });
}
