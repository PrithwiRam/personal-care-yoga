"use client";

import { AlertCircle, Leaf, RefreshCw, Settings, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function LoadingScreen({ label = "Loading studio workspace..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen flex-col items-center justify-center bg-[linear-gradient(135deg,#C6D7C2_0%,#E7DAC4_50%,#BED2BA_100%)] px-4 text-center"
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-[24%] bg-gradient-to-br from-[#DCE8DC] to-[#C3D6BF] text-[#35503A] border border-[#A6BEA3] shadow-[0_6px_16px_-4px_rgba(78,109,85,0.22)]">
        <Leaf className="h-6 w-6 animate-pulse" />
      </div>
      <p className="text-sm font-medium text-[#35503A]">{label}</p>
      <p className="mt-1 text-xs text-[#4A5A4C]">Please wait a moment</p>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading content">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[22px] border border-dashed border-[#C8B89C] bg-[#EFE8DA]/75 px-6 py-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D1E0CE] text-[#39563E]">
        {icon ?? <Leaf className="h-5 w-5" />}
      </div>
      <h3 className="text-base font-semibold text-[#39563E]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[#4C5B4E]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-2xl border border-[#DFC1BD] bg-[#F7E8E6]/60 px-6 py-8 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#F7E8E6] text-[#853535]">
        <AlertCircle className="h-5 w-5" />
      </div>
      <h3 className="text-base font-semibold text-[#853535]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[#683232]">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
          <RefreshCw className="h-4 w-4" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function OfflineBanner({ isOnline }: { isOnline: boolean }) {
  if (isOnline) return null;
  return (
    <div
      role="status"
      aria-live="assertive"
      className="no-print flex items-center justify-center gap-2 bg-[#853535] px-4 py-2 text-xs font-medium text-white"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>
        You appear to be offline. Saved attendance and live data require an active internet connection.
      </span>
    </div>
  );
}

export function ConfigRequiredView({ missingVars }: { missingVars: string[] }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E6DAC4] p-4">
      <Card className="w-full max-w-lg overflow-hidden">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-[#D1E0CE] text-[#39563E]">
            <Settings className="h-5 w-5" />
          </div>
          <CardTitle>Supabase Configuration Required</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-[#263328]">
          <p className="text-[#4C5B4E]">
            This application requires Supabase environment variables before authentication and database queries can run.
          </p>
          <div className="rounded-xl border border-[#C4B397] bg-[#E6DAC4] p-3 font-mono text-xs overflow-x-auto">
            <p className="font-semibold text-[#39563E]">Missing variables:</p>
            <ul className="mt-1 list-disc pl-5 text-[#853535]">
              {missingVars.map((v) => (
                <li key={v} className="break-all">{v}</li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-[#4C5B4E]">
            Copy <code>.env.example</code> to <code>.env.local</code> for local development, or configure these variables in Cloudflare Pages project settings and rebuild.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
