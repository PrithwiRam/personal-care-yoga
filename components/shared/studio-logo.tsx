"use client";

import { useState } from "react";
import { cn } from "@/lib/utils/cn";

interface StudioLogoProps {
  logoUrl?: string | null;
  studioName?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES = {
  sm: "h-8 w-8",
  md: "h-10 w-10",
  lg: "h-14 w-14",
};

export function StudioLogo({
  logoUrl,
  studioName = "Yoga Studio",
  size = "md",
  className,
}: StudioLogoProps) {
  const [imgError, setImgError] = useState(false);

  const isSafeExternalUrl =
    logoUrl &&
    !imgError &&
    (logoUrl.startsWith("https://") ||
      logoUrl.startsWith("http://") ||
      logoUrl.startsWith("/"));

  if (isSafeExternalUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={`${studioName} logo`}
        onError={() => setImgError(true)}
        className={cn(
          "rounded-[24%] object-cover border border-[#D2C5AE] bg-[#F4ECE0] shadow-[0_4px_12px_-2px_rgba(44,56,45,0.12)] shrink-0",
          SIZE_CLASSES[size],
          className,
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        "inline-flex items-center justify-center rounded-[24%] bg-gradient-to-br from-[#E4EEE3] to-[#D1E0D0] text-[#46634D] border border-[#B6CCB5] shadow-[0_6px_16px_-4px_rgba(78,109,85,0.22),inset_0_1px_0_rgba(255,255,255,0.75)] shrink-0",
        SIZE_CLASSES[size],
        className,
      )}
      aria-label={`${studioName} logo`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.svg"
        alt={`${studioName} logo`}
        className="h-3/4 w-3/4 object-contain"
      />
    </div>
  );
}
