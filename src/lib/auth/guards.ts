import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  Doctor,
  DoctorRoleType,
  ExamKind,
  Profile,
  UserRole,
} from "@/types/database";

export interface AuthContext {
  userId: string;
  email: string;
  profile: Profile;
  doctor: Doctor | null;
}

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case "admin":
      return "/dashboard";
    case "encoder":
      return "/encoder";
    case "doctor":
      return "/qc";
    default:
      return "/login";
  }
}

export function getAllowedExamKindsForDoctor(
  roleType: DoctorRoleType | null | undefined
): ExamKind[] {
  if (!roleType) return [];
  switch (roleType) {
    case "pathologist":
    case "medtech":
      return ["ape"];
    case "radiologist":
      return ["xray"];
    case "medical_examiner":
      return ["mer"];
    default:
      return [];
  }
}

export function canDoctorReviewExam(
  roleType: DoctorRoleType | null | undefined,
  examKind: ExamKind
): boolean {
  return getAllowedExamKindsForDoctor(roleType).includes(examKind);
}

/**
 * Loads the authenticated user's profile and (if doctor) linked doctor record.
 * Returns null if not signed in or inactive.
 */
export async function getAuthContext(): Promise<AuthContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single<Profile>();

  if (profileError || !profile || !profile.is_active) {
    return null;
  }

  let doctor: Doctor | null = null;
  if (profile.role === "doctor") {
    const { data: doctorData } = await supabase
      .from("doctors")
      .select("*")
      .eq("profile_id", user.id)
      .eq("is_active", true)
      .maybeSingle<Doctor>();
    doctor = doctorData ?? null;
  }

  return {
    userId: user.id,
    email: user.email ?? profile.email,
    profile,
    doctor,
  };
}

/**
 * Page / Server Component guard: ensures user is signed in and active.
 */
export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login");
  }
  return ctx;
}

/**
 * Page / Server Component role guard: redirects unauthorized roles to /unauthorized.
 */
export async function requireRole(allowedRoles: UserRole[]): Promise<AuthContext> {
  const ctx = await requireAuth();
  if (!allowedRoles.includes(ctx.profile.role)) {
    redirect("/unauthorized");
  }
  return ctx;
}

/**
 * Route Handler API guard returning either AuthContext or a JSON NextResponse (401/403).
 */
export async function requireApiRole(
  allowedRoles: UserRole[]
): Promise<{ ctx: AuthContext; errorResponse?: never } | { ctx?: never; errorResponse: NextResponse }> {
  const ctx = await getAuthContext();
  if (!ctx) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required or account deactivated." },
        { status: 401 }
      ),
    };
  }
  if (!allowedRoles.includes(ctx.profile.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: `Access denied. Required role: ${allowedRoles.join(" or ")}.` },
        { status: 403 }
      ),
    };
  }
  return { ctx };
}

/**
 * Writes an audit_logs record using admin client (fallback to SSR client if secret key unavailable).
 */
export async function logAuditEvent(
  ctx: Pick<AuthContext, "userId" | "email" | "profile">,
  params: {
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  const payload = {
    actor_id: ctx.userId,
    actor_email: ctx.email,
    actor_role: ctx.profile.role,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    metadata: params.metadata ?? {},
  };

  try {
    const admin = createAdminClient();
    await admin.from("audit_logs").insert(payload);
  } catch {
    try {
      const supabase = await createClient();
      await supabase.from("audit_logs").insert(payload);
    } catch {
      // Non-fatal if audit logging fails in misconfigured env
    }
  }
}
