import { cache } from "react";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  unwrapOne,
  type Doctor,
  type DoctorRoleType,
  type ExamKind,
  type Profile,
  type UserRole,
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
 * Loads the authenticated user's profile and (if doctor) linked doctor record in ONE DB query.
 * Deduplicated per server request via React.cache() so layout.tsx and page.tsx never double-query.
 * Verifies the JWT signature locally via getClaims() to eliminate redundant remote Auth HTTP hops.
 */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  const supabase = await createClient();

  let userId: string | null = null;
  let email: string | null = null;

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  if (!claimsError && claimsData?.claims?.sub) {
    userId = String(claimsData.claims.sub);
    email = typeof claimsData.claims.email === "string" ? claimsData.claims.email : null;
  } else {
    // Fallback to Auth server verification if claims cannot be verified locally
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) return null;
    userId = user.id;
    email = user.email ?? null;
  }

  if (!userId) return null;

  // Single joined query for profile + linked doctor record
  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select("*, doctors(*)")
    .eq("id", userId)
    .single<Profile & { doctors?: Doctor | Doctor[] | null }>();

  if (profileError || !profileRow || !profileRow.is_active) {
    return null;
  }

  const { doctors: rawDoctor, ...profile } = profileRow;
  const linkedDoctor = unwrapOne(rawDoctor);
  const doctor =
    profile.role === "doctor" && linkedDoctor?.is_active ? linkedDoctor : null;

  return {
    userId,
    email: email ?? profile.email,
    profile,
    doctor,
  };
});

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
): Promise<
  | { ctx: AuthContext; errorResponse?: never }
  | { ctx?: never; errorResponse: NextResponse }
> {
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
