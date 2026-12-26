import { NextResponse } from "next/server";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const supabase = await createClient();

  if (body.is_active === true) {
    await supabase
      .from("compliance_batches")
      .update({ is_active: false })
      .neq("id", id);
  }

  const { data, error } = await supabase
    .from("compliance_batches")
    .update({
      ...(body.is_active !== undefined && { is_active: Boolean(body.is_active) }),
      ...(body.company_name && { company_name: String(body.company_name).trim() }),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ batch: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  // Strictly Admin only
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;
  const supabase = await createClient();
  const { error } = await supabase.from("compliance_batches").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAuditEvent(ctx, {
    action: "batch_deleted",
    entityType: "compliance_batch",
    entityId: id,
  });

  return NextResponse.json({ ok: true });
}
