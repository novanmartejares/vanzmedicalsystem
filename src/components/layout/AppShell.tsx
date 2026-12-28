"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ClipboardCheck,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Stethoscope,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { Doctor, Profile, UserRole } from "@/types/database";
import { cn, formatRoleLabel, formatSpecialtyLabel } from "@/lib/utils";
import { ChangePasswordModal } from "./ChangePasswordModal";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/dashboard",
    label: "Admin Overview",
    icon: LayoutDashboard,
    roles: ["admin"],
  },
  {
    href: "/encoder",
    label: "Encoder Workspace",
    icon: FileSpreadsheet,
    roles: ["admin", "encoder"],
  },
  {
    href: "/uploads",
    label: "Upload & Import Center",
    icon: Upload,
    roles: ["admin", "encoder"],
  },
  {
    href: "/qc",
    label: "Doctor QC Queue",
    icon: ClipboardCheck,
    roles: ["admin", "doctor"],
  },
  {
    href: "/doctors",
    label: "Doctors & Signatories",
    icon: Stethoscope,
    roles: ["admin"],
  },
  {
    href: "/users",
    label: "Users & Roles",
    icon: Users,
    roles: ["admin"],
  },
  {
    href: "/settings",
    label: "Clinic & Settings",
    icon: Settings,
    roles: ["admin"],
  },
];

export function AppShell({
  profile,
  doctor,
  children,
}: {
  profile: Profile;
  doctor: Doctor | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(profile.role));

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F2942] text-slate-100">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/20 text-teal-300 ring-1 ring-teal-400/30">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">
              MedCompliance
            </div>
            <div className="text-[11px] text-slate-400">
              APE • PEME • X-Ray Ops
            </div>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Role Pill */}
      <div className="border-b border-white/10 px-5 py-3.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-teal-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{formatRoleLabel(profile.role)}</span>
        </div>
        <div className="mt-1 truncate text-sm font-medium text-white">
          {profile.full_name || profile.email}
        </div>
        <div className="truncate text-xs text-slate-400">{profile.email}</div>
        {profile.role === "doctor" && (
          <div className="mt-2 inline-block rounded-md bg-teal-500/15 px-2 py-0.5 text-[11px] font-medium text-teal-200 ring-1 ring-teal-400/25">
            {formatSpecialtyLabel(doctor?.role_type)}
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  active ? "text-white" : "text-slate-400"
                )}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Footer / Change Password & Logout */}
      <div className="space-y-1 border-t border-white/10 p-3">
        <button
          onClick={() => {
            setMobileOpen(false);
            setShowChangePw(true);
          }}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          <KeyRound className="h-4 w-4 text-slate-400" />
          <span>Change Password</span>
        </button>
        <button
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" />
          <span>{loggingOut ? "Signing out..." : "Sign Out"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[85vw]">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="text-sm font-bold text-[#0F2942]">MedCompliance</div>
          <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
            {profile.role.toUpperCase()}
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>

      {showChangePw && (
        <ChangePasswordModal onClose={() => setShowChangePw(false)} />
      )}
    </div>
  );
}
