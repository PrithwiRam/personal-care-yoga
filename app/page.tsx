"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/auth-context";
import { ConfigRequiredView, LoadingScreen } from "@/components/shared/state-views";

export default function HomePage() {
  const router = useRouter();
  const { isConfigured, missingEnvVars, isLoading, user, profile } = useAuth();

  useEffect(() => {
    if (!isConfigured || isLoading) return;

    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (profile.must_change_password) {
      router.replace("/change-password");
      return;
    }

    router.replace(profile.role === "admin" ? "/admin" : "/client");
  }, [isConfigured, isLoading, user, profile, router]);

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  return <LoadingScreen label="Opening yoga studio portal..." />;
}
