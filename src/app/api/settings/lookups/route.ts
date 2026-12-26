import { NextResponse } from "next/server";
import { z } from "zod";
import { logAuditEvent, requireApiRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

const lookupSchema = z.object({
  category: z.string().min(2),
  code: z.string().nullable().optional(),
  label: z.string().min(1),
  value: z.string().nullable().optional(),
  secondary_value: z.string().nullable().optional(),
  sort_order: z.number().int().default(0),
});

export async function GET(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin", "encoder", "doctor"]);
  if (errorResponse || !ctx) return errorResponse;

  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category");

  const supabase = await createClient();
  let query = supabase
    .from("reference_lookups")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("label", { ascending: true });

  if (category) {
    query = query.eq("category", category);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ lookups: data ?? [] });
}

export async function POST(request: Request) {
  const { ctx, errorResponse } = await requireApiRole(["admin"]);
  if (errorResponse || !ctx) return errorResponse;

  try {
    const body = await request.json();
    const parsed = lookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid lookup entry" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("reference_lookups")
      .insert({
        category: parsed.data.category.trim(),
        code: parsed.data.code?.trim() || null,
        label: parsed.data.label.trim(),
        value: parsed.data.value ?? null,
        secondary_value: parsed.data.secondary_value ?? null,
        sort_order: parsed.data.sort_order,
        is_active: true,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await logAuditEvent(ctx, {
      action: "lookup_created",
      entityType: "reference_lookups",
      entityId: data.id,
      metadata: { category: data.category, label: data.label },
    });

    return NextResponse.json({ lookup: data }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create lookup" },
      { status: 500 }
    );
  }
}
