"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, Home, LogOut, User } from "lucide-react";
import { useRoleGuard } from "@/lib/auth/auth-context";
import { cn } from "@/lib/utils/cn";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ConfigRequiredView, LoadingScreen } from "@/components/shared/state-views";
import { Button } from "@/components/ui/button";

const CLIENT_NAV = [
  { href: "/client", label: "Dashboard", mobileLabel: "Home", icon: Home, exact: true },
  {
    href: "/client/attendance",
    label: "Attendance",
    mobileLabel: "Attendance",
    icon: CalendarDays,
  },
  { href: "/client/profile", label: "Profile", mobileLabel: "Profile", icon: User },
];

export function ClientShell({ children }: { children: React.ReactNode }) {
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
  } = useRoleGuard({ requiredRole: "client" });

  useEffect(() => {
    if (!isAuthorized) return;
    const timer = window.setTimeout(() => {
      for (const item of CLIENT_NAV) {
        router.prefetch(item.href);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isAuthorized, router]);

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  if (isLoading || !isAuthorized || !profile) {
    return <LoadingScreen label="Loading member portal..." />;
  }

  const rawStudioName = studioSettings?.studio_name || publicStudio.studio_name;
  const studioName =
    !rawStudioName || rawStudioName === "Serenity Yoga Studio"
      ? "Personal Care Yoga"
      : rawStudioName;
  const studioLogo = studioSettings?.studio_logo ?? publicStudio.studio_logo;

  function isNavActive(href: string, exact?: boolean) {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  async function handleLogout() {
    await signOut();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-dvh flex-col bg-transparent text-[#263328] overflow-x-hidden">
      <header className="sticky top-0 z-30 border-b border-[#AFC2AA] bg-[#D7E3D2]/88 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/client" className="flex items-center gap-2.5 min-w-0">
            <StudioLogo logoUrl={studioLogo} studioName={studioName} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#4E6D55]">
                {studioName}
              </p>
              <p className="text-[11px] text-[#5A675B]">Member Portal</p>
            </div>
          </Link>

          <nav
            aria-label="Member navigation"
            className="hidden sm:flex items-center gap-1"
          >
            {CLIENT_NAV.map((item) => {
              const active = isNavActive(item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-[14px] px-3.5 py-2 text-sm font-medium transition-all duration-150 active:scale-[0.98]",
                    active
                      ? "bg-[#F4ECE0] text-[#35503A] shadow-[0_2px_10px_rgba(38,51,40,0.08)]"
                      : "text-[#354E39] hover:bg-[#F4ECE0]/55 hover:text-[#263328]",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              className="ml-2 text-[#5A675B] hover:text-[#853535]"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </nav>

          <div className="flex items-center gap-2 sm:hidden">
            <span className="rounded-lg bg-[#DFD3BA] px-2 py-0.5 font-mono text-xs font-medium text-[#4E6D55]">
              {profile.membership_id}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 px-3.5 py-4 pb-28 sm:px-6 sm:py-7 sm:pb-10">
        <div className="mx-auto w-full max-w-5xl">{children}</div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile member navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-[#AFC2AA] bg-[#D7E3D2]/92 pb-[calc(0.35rem+env(safe-area-inset-bottom))] backdrop-blur-xl backdrop-saturate-150 sm:hidden"
      >
        {CLIENT_NAV.map((item) => {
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
              <span>{item.mobileLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
