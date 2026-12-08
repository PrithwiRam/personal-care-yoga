"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CheckCircle2, Loader2, Mail } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { forgotPasswordSchema } from "@/lib/validation/schemas";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ConfigRequiredView } from "@/components/shared/state-views";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { z } from "zod";

type ForgotValues = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPasswordPage() {
  const { isConfigured, missingEnvVars, publicStudio } = useAuth();
  const [sent, setSent] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  if (!isConfigured) {
    return <ConfigRequiredView missingVars={missingEnvVars} />;
  }

  async function onSubmit(values: ForgotValues) {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(
        values.email.trim().toLowerCase(),
        { redirectTo },
      );

      if (error) {
        setErrorMessage(
          toHumanErrorMessage(
            error,
            "Unable to send reset email. Please ask your studio instructor for a temporary password reset.",
          ),
        );
        return;
      }

      setSent(true);
    } catch (err) {
      setErrorMessage(toHumanErrorMessage(err));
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
            <CardTitle>Reset Password</CardTitle>
            <CardDescription>
              Enter your registered email address to receive a password recovery link.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {sent ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-xl border border-[#A8C2A7] bg-[#D1E0CE] p-3.5 text-sm text-[#3E5B44]">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                  <p>
                    If an active account matches that email and email delivery is enabled, a password reset link has been sent.
                  </p>
                </div>
                <p className="text-xs text-[#4C5B4E]">
                  Did not receive an email? Your studio instructor can generate a temporary password directly from the Client Management dashboard.
                </p>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/login">
                    <ArrowLeft className="h-4 w-4" />
                    Back to Sign In
                  </Link>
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
                      {...register("email")}
                    />
                  </div>
                  {errors.email && (
                    <p className="text-xs text-[#B85C5C]">{errors.email.message}</p>
                  )}
                </div>

                <Button
                  type="submit"
                  size="touch"
                  className="w-full"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending link...
                    </>
                  ) : (
                    "Send Recovery Link"
                  )}
                </Button>

                <div className="rounded-xl bg-[#DFD2BA] p-3 text-xs text-[#4C5B4E]">
                  Need immediate help? Ask your yoga studio administrator to reset your password and share a temporary login code.
                </div>

                <Button asChild variant="ghost" className="w-full">
                  <Link href="/login">
                    <ArrowLeft className="h-4 w-4" />
                    Return to Sign In
                  </Link>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
