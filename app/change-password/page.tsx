"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useRoleGuard } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { invokeEdgeFunction } from "@/lib/supabase/functions";
import { changePasswordSchema } from "@/lib/validation/schemas";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ConfigRequiredView, LoadingScreen } from "@/components/shared/state-views";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { z } from "zod";

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export default function ChangePasswordPage() {
  const router = useRouter();
  const {
    isConfigured,
    missingEnvVars,
    isLoading,
    isAuthorized,
    profile,
    publicStudio,
    refreshProfile,
    signOut,
  } = useRoleGuard({ allowTemporaryPassword: true });

  const [showPasswords, setShowPasswords] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
  });

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  if (isLoading || !isAuthorized || !profile) {
    return <LoadingScreen label="Loading password update..." />;
  }

  async function onSubmit(values: ChangePasswordValues) {
    if (!profile) return;
    setFormError(null);
    setIsSubmitting(true);

    try {
      await invokeEdgeFunction<{ success: boolean }>("change-password", {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });

      // Refresh session cleanly with the new credentials
      const supabase = getSupabaseBrowserClient();
      await supabase.auth.signInWithPassword({
        email: profile.email,
        password: values.newPassword,
      });

      const updated = await refreshProfile();
      toast.success("Your password has been updated.");
      if (updated) {
        router.replace(updated.role === "admin" ? "/admin" : "/client");
      }
    } catch (err) {
      setFormError(toHumanErrorMessage(err, "Unable to change password."));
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
            <div className="mb-1 flex items-center gap-2 text-[#39563E]">
              <ShieldCheck className="h-5 w-5" />
              <CardTitle>
                {profile.must_change_password
                  ? "Create Your Personal Password"
                  : "Change Password"}
              </CardTitle>
            </div>
            <CardDescription>
              {profile.must_change_password
                ? "For your security, please replace the temporary password assigned by the studio before continuing."
                : "Update your account password."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] px-3.5 py-2.5 text-sm text-[#853535]"
                >
                  {formError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="currentPassword">
                  {profile.must_change_password ? "Temporary Password" : "Current Password"}
                </Label>
                <div className="relative">
                  <Input
                    id="currentPassword"
                    type={showPasswords ? "text" : "password"}
                    autoComplete="current-password"
                    className="pr-11"
                    {...register("currentPassword")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((prev) => !prev)}
                    aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#4C5B4E]"
                  >
                    {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.currentPassword && (
                  <p className="text-xs text-[#B85C5C]">{errors.currentPassword.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="newPassword">New Password</Label>
                <Input
                  id="newPassword"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Min 8 chars with upper, lower & number"
                  {...register("newPassword")}
                />
                {errors.newPassword && (
                  <p className="text-xs text-[#B85C5C]">{errors.newPassword.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm New Password</Label>
                <Input
                  id="confirmPassword"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="new-password"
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
                    Updating password...
                  </>
                ) : (
                  "Save Password & Continue"
                )}
              </Button>

              <Button
                type="button"
                variant="ghost"
                className="w-full text-[#4C5B4E]"
                onClick={async () => {
                  await signOut();
                  router.replace("/login");
                }}
              >
                Sign out
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
