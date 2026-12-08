"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import {
  getRememberSessionPreference,
  getSupabaseBrowserClient,
  setRememberSessionPreference,
} from "@/lib/supabase/client";
import { loginSchema } from "@/lib/validation/schemas";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ConfigRequiredView, LoadingScreen } from "@/components/shared/state-views";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { z } from "zod";

type LoginValues = z.infer<typeof loginSchema>;

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    isConfigured,
    missingEnvVars,
    isLoading,
    user,
    profile,
    publicStudio,
    authNotice,
    clearAuthNotice,
    refreshProfile,
  } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const reason = searchParams.get("reason");
  const inactiveReasonMessage =
    reason === "inactive"
      ? "Your account is inactive. Please contact the yoga studio administrator to restore access."
      : null;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
      rememberMe: getRememberSessionPreference(),
    },
  });

  useEffect(() => {
    if (!isConfigured || isLoading) return;
    if (user && profile) {
      if (profile.must_change_password) {
        router.replace("/change-password");
      } else {
        router.replace(profile.role === "admin" ? "/admin" : "/client");
      }
    }
  }, [isConfigured, isLoading, user, profile, router]);

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  if (isLoading) {
    return <LoadingScreen label="Checking authentication..." />;
  }

  const displayError = formError ?? authNotice ?? inactiveReasonMessage;

  async function onSubmit(values: LoginValues) {
    setFormError(null);
    if (authNotice) clearAuthNotice();
    setIsSubmitting(true);

    try {
      setRememberSessionPreference(values.rememberMe);
      const supabase = getSupabaseBrowserClient();

      const { error } = await supabase.auth.signInWithPassword({
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });

      if (error) {
        setFormError(toHumanErrorMessage(error, "Invalid email address or password."));
        return;
      }

      const loadedProfile = await refreshProfile();
      if (!loadedProfile) {
        setFormError(
          "Your account is inactive or unavailable. Please contact the studio administrator.",
        );
        return;
      }

      toast.success(`Welcome back, ${loadedProfile.full_name}`);
      if (loadedProfile.must_change_password) {
        router.replace("/change-password");
      } else {
        router.replace(loadedProfile.role === "admin" ? "/admin" : "/client");
      }
    } catch (err) {
      setFormError(toHumanErrorMessage(err, "Unable to sign in right now. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-[linear-gradient(135deg,#C6D7C2_0%,#E7DAC4_50%,#BED2BA_100%)] px-4 py-8 pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <StudioLogo
            logoUrl={publicStudio.studio_logo}
            studioName={publicStudio.studio_name}
            size="lg"
            className="mb-3.5"
          />
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[#35503A]">
            {publicStudio.studio_name}
          </h1>
          <p className="mt-1 text-sm text-[#4A5A4C]">
            Sign in to access your attendance portal
          </p>
        </div>

        <Card className="border-[#B5C6B2]">
          <CardHeader>
            <CardTitle>Sign In</CardTitle>
            <CardDescription>
              Use the email and password provided by your yoga studio.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {displayError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] px-3.5 py-2.5 text-sm text-[#853535]"
                >
                  {displayError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="email">Email Address</Label>
                <div className="relative">
                  <Mail
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E887E]"
                  />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    className="pl-10"
                    aria-invalid={!!errors.email}
                    {...register("email")}
                  />
                </div>
                {errors.email && (
                  <p className="text-xs text-[#B85C5C]">{errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-[#39563E] underline-offset-4 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E887E]"
                  />
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="pl-10 pr-11"
                    aria-invalid={!!errors.password}
                    {...register("password")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#4C5B4E] hover:bg-[#E6DAC4] hover:text-[#39563E]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs text-[#B85C5C]">{errors.password.message}</p>
                )}
              </div>

              <label className="flex items-center gap-2.5 text-sm text-[#4C5B4E] cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[#C8B89C] accent-[#39563E]"
                  {...register("rememberMe")}
                />
                <span>Remember my session on this device</span>
              </label>

              <Button
                type="submit"
                size="touch"
                className="w-full"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-[#4C5B4E]">
          Member accounts are created exclusively by your yoga instructor.
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingScreen label="Loading login..." />}>
      <LoginPageContent />
    </Suspense>
  );
}
