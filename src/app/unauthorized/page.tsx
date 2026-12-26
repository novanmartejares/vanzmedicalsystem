import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getAuthContext, getRoleHomePath } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

export default async function UnauthorizedPage() {
  const ctx = await getAuthContext();
  const homeHref = ctx ? getRoleHomePath(ctx.profile.role) : "/login";

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-200">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="font-mono text-xs font-semibold uppercase tracking-widest text-rose-600">
          HTTP 403 — Access Denied
        </div>
        <h1 className="mt-2 text-2xl font-bold text-[#0F2942]">
          Unauthorized Route
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Your current account role{" "}
          {ctx ? (
            <strong className="font-semibold text-slate-900">
              ({ctx.profile.role.toUpperCase()})
            </strong>
          ) : null}{" "}
          does not have permission to access this workspace.
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            href={homeHref}
            className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
          >
            Go to My Workspace
          </Link>
          <Link
            href="/login"
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Switch Account
          </Link>
        </div>
      </div>
    </div>
  );
}
