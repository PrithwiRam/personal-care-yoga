"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Loader2, Save, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { studioSettingsSchema } from "@/lib/validation/schemas";
import { formatDateTimeDisplay } from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { StudioLogo } from "@/components/shared/studio-logo";
import { ErrorState, PageSkeleton } from "@/components/shared/state-views";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AuditLog, StudioSettings } from "@/types/database";
import type { z } from "zod";

type SettingsValues = z.infer<typeof studioSettingsSchema>;

const TIMEZONE_OPTIONS = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Singapore",
  "Asia/Dubai",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
];

const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export default function AdminSettingsPage() {
  const { refreshStudioSettings } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<StudioSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SettingsValues>({
    resolver: zodResolver(studioSettingsSchema),
  });

  const loadSettings = useCallback(() => {
    setLoading(true);
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchSettings() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [settingsRes, logsRes] = await Promise.all([
          supabase
            .from("studio_settings")
            .select("*")
            .eq("singleton_key", true)
            .single(),
          supabase
            .from("audit_logs")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(20),
        ]);

        if (settingsRes.error) throw settingsRes.error;
        const row = settingsRes.data as StudioSettings;
        if (!active) return;
        setSettings(row);
        setAuditLogs((logsRes.data ?? []) as AuditLog[]);

        reset({
          studioName: row.studio_name,
          contactNumber: row.contact_number ?? "",
          address: row.address ?? "",
          timezone: row.timezone || "Asia/Kolkata",
          defaultSessionName: row.default_session_name || "Morning Yoga",
          defaultSessionTime: row.default_session_time
            ? row.default_session_time.slice(0, 5)
            : "07:00",
          themePreference:
            row.theme_preference === "forest" || row.theme_preference === "ivory"
              ? row.theme_preference
              : "sage",
        });
      } catch (err) {
        if (!active) return;
        setError(toHumanErrorMessage(err, "Unable to load studio settings."));
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchSettings();
    return () => {
      active = false;
    };
  }, [reset, refreshTick]);

  async function onSubmit(values: SettingsValues) {
    if (!settings) return;
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: updErr } = await supabase
        .from("studio_settings")
        .update({
          studio_name: values.studioName.trim(),
          contact_number: values.contactNumber?.trim() || null,
          address: values.address?.trim() || null,
          timezone: values.timezone,
          default_session_name: values.defaultSessionName.trim(),
          default_session_time: values.defaultSessionTime
            ? `${values.defaultSessionTime}:00`
            : null,
          theme_preference: values.themePreference,
        })
        .eq("id", settings.id);

      if (updErr) throw updErr;
      await refreshStudioSettings();
      await loadSettings();
      toast.success("Studio settings saved.");
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save studio settings."));
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !settings) return;

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      toast.error("Please choose a PNG, JPG, or WEBP image file.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      toast.error("Logo image must be 2 MB or smaller.");
      e.target.value = "";
      return;
    }

    setUploadingLogo(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const filePath = `logo-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("studio-assets")
        .upload(filePath, file, {
          contentType: file.type,
          upsert: true,
        });
      if (uploadErr) throw uploadErr;

      const {
        data: { publicUrl },
      } = supabase.storage.from("studio-assets").getPublicUrl(filePath);

      const { error: updErr } = await supabase
        .from("studio_settings")
        .update({ studio_logo: publicUrl })
        .eq("id", settings.id);
      if (updErr) throw updErr;

      await refreshStudioSettings();
      await loadSettings();
      toast.success("Studio logo updated.");
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Failed to upload studio logo."));
    } finally {
      setUploadingLogo(false);
      e.target.value = "";
    }
  }

  async function handleRemoveLogo() {
    if (!settings) return;
    setUploadingLogo(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: updErr } = await supabase
        .from("studio_settings")
        .update({ studio_logo: null })
        .eq("id", settings.id);
      if (updErr) throw updErr;
      await refreshStudioSettings();
      await loadSettings();
      toast.success("Reverted to default wellness logo.");
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to remove logo."));
    } finally {
      setUploadingLogo(false);
    }
  }

  if (loading) return <PageSkeleton />;
  if (error || !settings) return <ErrorState message={error ?? "Settings unavailable"} onRetry={loadSettings} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Studio Settings
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Customize studio branding, timezone, default sessions, and administrator security
          </p>
        </div>

        <Button asChild variant="outline">
          <Link href="/change-password">
            <KeyRound className="h-4 w-4" />
            Change Admin Password
          </Link>
        </Button>
      </div>

      {/* Studio Logo Card */}
      <Card>
        <CardHeader>
          <CardTitle>Studio Logo</CardTitle>
          <CardDescription>
            Upload a PNG, JPG, or WEBP image (max 2 MB) stored in Supabase Storage.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          <StudioLogo
            logoUrl={settings.studio_logo}
            studioName={settings.studio_name}
            size="lg"
          />
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#D1E0CE] px-4 text-sm font-medium text-[#39563E] hover:bg-[#CEDDCE]">
              {uploadingLogo ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>{uploadingLogo ? "Uploading..." : "Upload Logo"}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleLogoUpload}
                disabled={uploadingLogo}
                className="sr-only"
              />
            </label>
            {settings.studio_logo && (
              <Button
                variant="outline"
                size="default"
                onClick={handleRemoveLogo}
                disabled={uploadingLogo}
              >
                <Trash2 className="h-4 w-4" />
                Use Default Logo
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Studio Preferences Form */}
      <Card>
        <CardHeader>
          <CardTitle>Studio Details & Defaults</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="studioName">Studio Name *</Label>
                <Input id="studioName" {...register("studioName")} />
                {errors.studioName && (
                  <p className="text-xs text-[#B85C5C]">{errors.studioName.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contactNumber">Contact Number</Label>
                <Input id="contactNumber" {...register("contactNumber")} />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="address">Studio Address</Label>
                <Textarea id="address" {...register("address")} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="timezone">Timezone *</Label>
                <Select id="timezone" {...register("timezone")}>
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="themePreference">Theme Accent</Label>
                <Select id="themePreference" {...register("themePreference")}>
                  <option value="sage">Sage Wellness (Default)</option>
                  <option value="forest">Deep Forest</option>
                  <option value="ivory">Warm Ivory</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="defaultSessionName">Default Session Name *</Label>
                <Input id="defaultSessionName" {...register("defaultSessionName")} />
                {errors.defaultSessionName && (
                  <p className="text-xs text-[#B85C5C]">
                    {errors.defaultSessionName.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="defaultSessionTime">Default Session Time</Label>
                <Input
                  id="defaultSessionTime"
                  type="time"
                  {...register("defaultSessionTime")}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="touch" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Save Settings
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Recent Audit Logs */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Audit Trail</CardTitle>
          <CardDescription>
            Security-protected activity records generated automatically by the database and backend
          </CardDescription>
        </CardHeader>
        <CardContent>
          {auditLogs.length === 0 ? (
            <p className="text-sm text-[#4C5B4E]">No audit events recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D2C3A8] bg-[#E6DAC4] px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[#D1E0CE] px-2 py-0.5 font-mono font-medium text-[#39563E]">
                      {log.action}
                    </span>
                    <span className="text-[#4C5B4E]">{log.entity_type}</span>
                  </div>
                  <span className="text-[#4C5B4E]">
                    {formatDateTimeDisplay(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
