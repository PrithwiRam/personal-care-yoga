"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useRoleGuard } from "@/lib/auth/auth-context";
import { formatDisplayDate, getTodayIsoInTimezone } from "@/lib/utils/date";
import { cn } from "@/lib/utils/cn";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ConfigRequiredView, LoadingScreen } from "@/components/shared/state-views";
import { Button } from "@/components/ui/button";

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/attendance", label: "Attendance", icon: CheckSquare },
  { href: "/admin/clients", label: "Clients", icon: Users },
  { href: "/admin/sessions", label: "Sessions", icon: CalendarDays },
  { href: "/admin/batches", label: "Session Timings", icon: Layers },
  { href: "/admin/reports", label: "Reports", icon: BarChart3 },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

const MOBILE_BOTTOM_NAV = [
  { href: "/admin", label: "Home", icon: LayoutDashboard, exact: true },
  { href: "/admin/attendance", label: "Attendance", icon: CheckSquare },
  { href: "/admin/clients", label: "Clients", icon: Users },
  { href: "/admin/sessions", label: "Sessions", icon: CalendarDays },
  { href: "/admin/reports", label: "Reports", icon: BarChart3 },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    isConfigured,
    missingEnvVars,
    isLoading,
    isAuthorized,
    profile,
    studioSettings,
    publicStudio,
    signOut,
  } = useRoleGuard({ requiredRole: "admin" });

  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  useEffect(() => {
    if (!isAuthorized) return;
    const timer = window.setTimeout(() => {
      for (const item of ADMIN_NAV_ITEMS) {
        router.prefetch(item.href);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isAuthorized, router]);

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  if (isLoading || !isAuthorized || !profile) {
    return <LoadingScreen label="Loading administrator workspace..." />;
  }

  const rawStudioName = studioSettings?.studio_name || publicStudio.studio_name;
  const studioName =
    !rawStudioName || rawStudioName === "Serenity Yoga Studio"
      ? "Personal Care Yoga"
      : rawStudioName;
  const studioLogo = studioSettings?.studio_logo ?? publicStudio.studio_logo;
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayFormatted = formatDisplayDate(getTodayIsoInTimezone(timezone));

  function isNavActive(href: string, exact?: boolean) {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  async function handleLogout() {
    await signOut();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-dvh bg-transparent text-[#263328] overflow-x-hidden">
      {/* Desktop collapsible sidebar */}
      <aside
        className={cn(
          "no-print hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[#A6BCA1] bg-[#CEDDCA]/92 backdrop-blur-xl transition-all duration-200",
          collapsed ? "w-20" : "w-64",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#AEC2A9] px-4">
          <Link href="/admin" className="flex items-center gap-2.5 min-w-0">
            <StudioLogo logoUrl={studioLogo} studioName={studioName} size="sm" />
            {!collapsed && (
              <span className="truncate text-sm font-semibold tracking-[-0.01em] text-[#2F4933]">
                {studioName}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-xl p-1.5 text-[#3F5943] hover:bg-[#F4ECE0]/70 hover:text-[#2F4933] transition-colors"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav aria-label="Administrator navigation" className="flex-1 space-y-1 p-3">
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-[14px] px-3 py-2.5 text-sm font-medium transition-all duration-150 active:scale-[0.98]",
                  active
                    ? "bg-[#F4ECE0] text-[#35503A] shadow-[0_2px_10px_rgba(38,51,40,0.08)]"
                    : "text-[#354E39] hover:bg-[#F4ECE0]/55 hover:text-[#263328]",
                  collapsed && "justify-center px-2",
                )}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[#E2D6C0] p-3">
          <button
            type="button"
            onClick={handleLogout}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-[#853535] hover:bg-[#F7E8E6] transition-colors cursor-pointer",
              collapsed && "justify-center px-2",
            )}
          >
            <LogOut className="h-5 w-5 shrink-0" />
            {!collapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top header */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#AFC2AA] bg-[#D7E3D2]/88 px-4 backdrop-blur-xl backdrop-saturate-150 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open menu"
              className="rounded-xl p-2 text-[#2F4933] hover:bg-[#F4ECE0]/60 active:scale-95 transition-all lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2.5 lg:hidden min-w-0">
              <StudioLogo logoUrl={studioLogo} studioName={studioName} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#4E6D55]">
                  {studioName}
                </p>
                <p className="text-[11px] text-[#5A675B]">{todayFormatted}</p>
              </div>
            </div>
            <div className="hidden lg:block">
              <p className="text-sm font-medium text-[#4E6D55]">{todayFormatted}</p>
              <p className="text-xs text-[#5A675B]">Instructor Workspace</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-[#2C382D]">{profile.full_name}</p>
              <p className="text-xs text-[#5A675B]">Administrator</p>
            </div>
            <Link
              href="/admin/settings"
              aria-label="Studio settings and profile"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#DCE7DA] text-xs font-semibold text-[#4E6D55] hover:bg-[#CEDDCE]"
            >
              {profile.full_name
                .split(" ")
                .map((n) => n[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()}
            </Link>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              className="hidden sm:inline-flex text-[#5A675B] hover:text-[#853535]"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden md:inline">Logout</span>
            </Button>
          </div>
        </header>

        {/* Mobile slide-over drawer for secondary routes & logout */}
        {mobileDrawerOpen && (
          <div className="no-print fixed inset-0 z-50 lg:hidden">
            <div
              className="fixed inset-0 bg-[#1E2820]/30 backdrop-blur-xs"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-[#A6BCA1] bg-[#D5E2D0]/95 shadow-2xl backdrop-blur-2xl">
              <div className="flex h-16 items-center justify-between border-b border-[#E2D6C0] px-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <StudioLogo logoUrl={studioLogo} studioName={studioName} size="sm" />
                  <span className="truncate text-sm font-semibold text-[#4E6D55]">
                    {studioName}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="rounded-lg p-1.5 text-[#5A675B]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="border-b border-[#E2D6C0] px-4 py-3 bg-[#EFE6D5]">
                <p className="text-sm font-medium text-[#4E6D55]">{profile.full_name}</p>
                <p className="text-xs text-[#5A675B]">{profile.email}</p>
              </div>
              <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
                {ADMIN_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item.href, item.exact);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileDrawerOpen(false)}
                      className={cn(
                        "flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium",
                        active
                          ? "bg-[#DCE7DA] text-[#4E6D55]"
                          : "text-[#5A675B] hover:bg-[#EFE6D5]",
                      )}
                    >
                      <Icon className="h-5 w-5" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
              <div className="border-t border-[#E2D6C0] p-3">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#853535] hover:bg-[#F7E8E6]"
                >
                  <LogOut className="h-5 w-5" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Page body */}
        <main className="flex-1 px-3.5 py-4 pb-28 sm:px-4 sm:py-5 lg:px-8 lg:py-7 lg:pb-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>

        {/* Mobile bottom navigation */}
        <nav
          aria-label="Quick mobile navigation"
          className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#AFC2AA] bg-[#D7E3D2]/92 pb-[calc(0.35rem+env(safe-area-inset-bottom))] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
        >
          {MOBILE_BOTTOM_NAV.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-semibold tracking-tight transition-all active:scale-95",
                  active ? "text-[#2F4933]" : "text-[#4A614D]",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-12 items-center justify-center rounded-full transition-all",
                    active && "bg-[#F4ECE0] shadow-[0_2px_8px_rgba(38,51,40,0.1)]",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
