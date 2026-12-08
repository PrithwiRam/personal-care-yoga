"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { invokeEdgeFunction } from "@/lib/supabase/functions";
import { resetRecoveryPasswordSchema } from "@/lib/validation/schemas";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ConfigRequiredView, LoadingScreen } from "@/components/shared/state-views";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { z } from "zod";

type ResetValues = z.infer<typeof resetRecoveryPasswordSchema>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const { isConfigured, missingEnvVars, isLoading, user, publicStudio, refreshProfile } = useAuth();
  const [ready, setReady] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetRecoveryPasswordSchema),
  });

  useEffect(() => {
    if (!isConfigured || isLoading) return;
    const supabase = getSupabaseBrowserClient();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") {
        setReady(true);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [isConfigured, isLoading]);

  const isRecoveryReady = ready || !!user;

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  if (isLoading) {
    return <LoadingScreen label="Verifying recovery link..." />;
  }

  async function onSubmit(values: ResetValues) {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      await invokeEdgeFunction<{ success: boolean }>("change-password", {
        mode: "recovery",
        newPassword: values.newPassword,
      });

      const updated = await refreshProfile();
      toast.success("Password updated successfully.");
      if (updated) {
        router.replace(updated.role === "admin" ? "/admin" : "/client");
      } else {
        router.replace("/login");
      }
    } catch (err) {
      setErrorMessage(toHumanErrorMessage(err, "Unable to reset password. Your recovery link may have expired."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#E6DAC4] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <StudioLogo
            logoUrl={publicStudio.studio_logo}
            studioName={publicStudio.studio_name}
            size="lg"
            className="mb-3"
          />
          <h1 className="text-xl font-semibold text-[#39563E]">
            {publicStudio.studio_name}
          </h1>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Set New Password</CardTitle>
            <CardDescription>
              Choose a strong password for your studio account.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!isRecoveryReady ? (
              <div className="space-y-4 text-sm text-[#4C5B4E]">
                <p>
                  This recovery link is invalid or has expired. Request a new password reset link or ask your studio administrator for a temporary password.
                </p>
                <Button asChild className="w-full">
                  <Link href="/forgot-password">Request New Link</Link>
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] px-3.5 py-2.5 text-sm text-[#853535]"
                  >
                    {errorMessage}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="newPassword">New Password</Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E887E]" />
                    <Input
                      id="newPassword"
                      type={showPassword ? "text" : "password"}
                      className="pl-10 pr-11"
                      placeholder="At least 8 characters"
                      {...register("newPassword")}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#4C5B4E]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.newPassword && (
                    <p className="text-xs text-[#B85C5C]">{errors.newPassword.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">Confirm New Password</Label>
                  <Input
                    id="confirmPassword"
                    type={showPassword ? "text" : "password"}
                    placeholder="Re-enter your new password"
                    {...register("confirmPassword")}
                  />
                  {errors.confirmPassword && (
                    <p className="text-xs text-[#B85C5C]">{errors.confirmPassword.message}</p>
                  )}
                </div>

                <Button type="submit" size="touch" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving password...
                    </>
                  ) : (
                    "Save New Password"
                  )}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
