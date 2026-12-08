"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, Lock, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { invokeEdgeFunction } from "@/lib/supabase/functions";
import { getClientMonthlyCycle } from "@/lib/attendance/calculations";
import { changePasswordSchema } from "@/lib/validation/schemas";
import { formatDisplayDate } from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MONTHLY_CLASSES_PER_CLIENT,
  type Batch,
  type MembershipPeriod,
} from "@/types/database";
import type { z } from "zod";

type PasswordFormValues = z.infer<typeof changePasswordSchema>;

export default function ClientProfilePage() {
  const router = useRouter();
  const { profile, signOut, refreshProfile } = useAuth();
  const [batchName, setBatchName] = useState<string>("General");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
  });

  const profileId = profile?.id ?? null;

  useEffect(() => {
    if (!profileId) return;
    let active = true;

    async function loadMembershipBatch() {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data: periods } = await supabase
          .from("membership_periods")
          .select("*")
          .eq("client_id", profileId)
          .order("start_date", { ascending: false });

        const list = (periods ?? []) as MembershipPeriod[];
        const activePeriod = list.find((p) => p.end_date === null) ?? list[0];
        if (activePeriod?.batch_id) {
          const { data: batch } = await supabase
            .from("batches")
            .select("*")
            .eq("id", activePeriod.batch_id)
            .maybeSingle();
          if (active && batch) {
            setBatchName((batch as Batch).name);
            return;
          }
        }
        if (active) setBatchName("General (All Classes)");
      } catch {
        // Keep fallback
      }
    }

    loadMembershipBatch();
    return () => {
      active = false;
    };
  }, [profileId]);

  if (!profile) return null;

  const cycle = getClientMonthlyCycle({
    joiningDate: profile.joining_date,
    cycleStartDate: profile.cycle_start_date,
    cycleEndDate: profile.cycle_end_date,
  });

  async function onSubmitPassword(values: PasswordFormValues) {
    if (!profile) return;
    setPwError(null);
    setSavingPassword(true);
    try {
      await invokeEdgeFunction<{ success: boolean }>("change-password", {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });

      const supabase = getSupabaseBrowserClient();
      await supabase.auth.signInWithPassword({
        email: profile.email,
        password: values.newPassword,
      });
      await refreshProfile();
      reset();
      toast.success("Password updated successfully.");
    } catch (err) {
      setPwError(toHumanErrorMessage(err, "Unable to change password."));
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleLogout() {
    await signOut();
    router.replace("/login");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            My Profile
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Your studio membership details and account security
          </p>
        </div>
        <Button variant="destructiveOutline" onClick={handleLogout}>
          <LogOut className="h-4 w-4" />
          Sign Out
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Read-only Membership Details */}
        <Card>
          <CardHeader>
            <CardTitle>Membership Information</CardTitle>
            <CardDescription>
              Contact your yoga studio instructor if any profile details need updating.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Full Name</span>
              <span className="font-medium text-[#39563E]">{profile.full_name}</span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Membership ID</span>
              <span className="font-mono font-semibold text-[#39563E]">
                {profile.membership_id}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Email</span>
              <span className="font-medium text-[#263328] break-all">
                {profile.email}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Phone Number</span>
              <span className="font-medium text-[#263328]">{profile.phone ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Start Date (Join)</span>
              <span className="font-medium text-[#263328]">
                {formatDisplayDate(cycle.startDate)}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">End Date</span>
              <span className="font-medium text-[#263328]">
                {formatDisplayDate(cycle.endDate)}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Total Classes / Month</span>
              <span className="font-semibold text-[#39563E]">
                {MONTHLY_CLASSES_PER_CLIENT} classes
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Monthly Fee</span>
              <span className="font-medium text-[#263328]">
                {profile.monthly_fee !== null && profile.monthly_fee !== undefined
                  ? `₹${profile.monthly_fee}`
                  : "—"}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#D2C3A8] pb-2">
              <span className="text-[#4C5B4E]">Session Time</span>
              <span className="font-medium text-[#263328]">{batchName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#4C5B4E]">Membership Status</span>
              <Badge variant={profile.is_active ? "active" : "inactive"}>
                {profile.is_active ? "Active" : "Inactive"}
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2 text-[#39563E]">
              <Lock className="h-4 w-4" />
              <CardTitle>Change Password</CardTitle>
            </div>
            <CardDescription>
              Keep your account secure with a strong personal password.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmitPassword)} className="space-y-4">
              {pwError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] px-3.5 py-2.5 text-sm text-[#853535]"
                >
                  {pwError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="profile-currentPw">Current Password</Label>
                <div className="relative">
                  <Input
                    id="profile-currentPw"
                    type={showPasswords ? "text" : "password"}
                    className="pr-10"
                    {...register("currentPassword")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((p) => !p)}
                    aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#4C5B4E]"
                  >
                    {showPasswords ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {errors.currentPassword && (
                  <p className="text-xs text-[#B85C5C]">
                    {errors.currentPassword.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="profile-newPw">New Password</Label>
                <Input
                  id="profile-newPw"
                  type={showPasswords ? "text" : "password"}
                  placeholder="Min 8 chars with upper, lower & number"
                  {...register("newPassword")}
                />
                {errors.newPassword && (
                  <p className="text-xs text-[#B85C5C]">{errors.newPassword.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="profile-confirmPw">Confirm New Password</Label>
                <Input
                  id="profile-confirmPw"
                  type={showPasswords ? "text" : "password"}
                  {...register("confirmPassword")}
                />
                {errors.confirmPassword && (
                  <p className="text-xs text-[#B85C5C]">
                    {errors.confirmPassword.message}
                  </p>
                )}
              </div>

              <Button type="submit" size="touch" className="w-full" disabled={savingPassword}>
                {savingPassword ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Updating...
                  </>
                ) : (
                  "Update Password"
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
