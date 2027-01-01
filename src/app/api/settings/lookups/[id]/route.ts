import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

const updateSchema = z.object({
  code: z.string().nullable().optional(),
  label: z.string().min(1).optional(),
  value: z.string().nullable().optional(),
  secondary_value: z.string().nullable().optional(),
  sort_order: z.number().int().optional(),
  is_active: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid lookup update" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const patch: Record<string, unknown> = {};
    if (parsed.data.code !== undefined) {
      patch.code = parsed.data.code?.trim() || null;
    }
    if (parsed.data.label !== undefined) {
      patch.label = parsed.data.label.trim();
    }
    if (parsed.data.value !== undefined) {
      patch.value = parsed.data.value === "" ? null : parsed.data.value;
    }
    if (parsed.data.secondary_value !== undefined) {
      patch.secondary_value = parsed.data.secondary_value?.trim() || null;
    }
    if (parsed.data.sort_order !== undefined) {
      patch.sort_order = parsed.data.sort_order;
    }
    if (parsed.data.is_active !== undefined) {
      patch.is_active = parsed.data.is_active;
    }

    const { data, error } = await supabase
      .from("reference_lookups")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: "lookup_updated",
      entityType: "reference_lookups",
      entityId: id,
    });

    return NextResponse.json({ lookup: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update lookup" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  const { id } = await context.params;
  const supabase = await createClient();
  const { error } = await supabase.from("reference_lookups").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAuditEvent(ctx, {
    action: "lookup_deleted",
    entityType: "reference_lookups",
    entityId: id,
  });

  return NextResponse.json({ ok: true });
}
