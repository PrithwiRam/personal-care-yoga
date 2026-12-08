"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { invokeEdgeFunction } from "@/lib/supabase/functions";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { addOneMonthIso } from "@/lib/attendance/calculations";
import { createClientSchema, editClientSchema } from "@/lib/validation/schemas";
import { formatTimeDisplay } from "@/lib/utils/date";
import { generateClientTemporaryPassword } from "@/lib/utils/password";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Batch, ClientWithDetails, Profile } from "@/types/database";
import type { IssuedCredentials } from "./credentials-dialog";
import type { z } from "zod";

type CreateClientValues = z.infer<typeof createClientSchema>;
type EditClientValues = z.infer<typeof editClientSchema>;

function formatBatchOptionLabel(b: Batch): string {
  if (b.start_time && b.end_time) {
    return `${b.name} (${formatTimeDisplay(b.start_time)} – ${formatTimeDisplay(b.end_time)})`;
  }
  if (b.start_time) {
    return `${b.name} (${formatTimeDisplay(b.start_time)})`;
  }
  return b.name;
}

const PRESET_MORNING = "__preset__:Morning Session";
const PRESET_EVENING = "__preset__:Evening Session";
const CUSTOM_TIMING_VALUE = "__custom__";

function findMatchingBatchId(batches: Batch[], targetName: string): string | null {
  const normalized = targetName.trim().toLowerCase();
  const match = batches.find((b) => b.name.trim().toLowerCase() === normalized);
  return match ? match.id : null;
}

function getDefaultBatchValue(batches: Batch[], currentBatchId?: string | null): string {
  if (currentBatchId) return currentBatchId;
  return findMatchingBatchId(batches, "Morning Session") ?? PRESET_MORNING;
}

async function resolveOrCreateBatchId({
  batchId,
  customTiming,
  batches,
}: {
  batchId?: string;
  customTiming?: string;
  batches: Batch[];
}): Promise<string | null> {
  const raw = batchId ?? "";
  let targetName = "";

  if (raw === CUSTOM_TIMING_VALUE) {
    targetName = (customTiming ?? "").trim();
  } else if (raw.startsWith("__preset__:")) {
    targetName = raw.slice("__preset__:".length).trim();
  } else {
    return raw || null;
  }

  if (targetName.length < 2) {
    throw new Error("Please write a session timing (at least 2 characters).");
  }

  const localId = findMatchingBatchId(batches, targetName);
  if (localId) return localId;

  const supabase = getSupabaseBrowserClient();
  const { data: existing } = await supabase
    .from("batches")
    .select("id")
    .ilike("name", targetName)
    .maybeSingle();

  if (existing?.id) {
    return existing.id as string;
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("batches")
    .insert({
      name: targetName,
      start_time: null,
      end_time: null,
      is_active: true,
    })
    .select("id")
    .single();

  if (insertErr) throw insertErr;
  return (inserted as { id: string }).id;
}

function SessionTimingSelector({
  selectId,
  customInputId,
  batches,
  includeInactiveBatches,
  batchRegisterProps,
  customRegisterProps,
  customError,
}: {
  selectId: string;
  customInputId: string;
  batches: Batch[];
  includeInactiveBatches?: boolean;
  batchRegisterProps: ReturnType<ReturnType<typeof useForm<CreateClientValues>>["register"]>;
  customRegisterProps: ReturnType<ReturnType<typeof useForm<CreateClientValues>>["register"]>;
  customError?: string;
}) {
  const visibleBatches = includeInactiveBatches
    ? batches
    : batches.filter((b) => b.is_active);
  const hasMorning = visibleBatches.some(
    (b) => b.name.trim().toLowerCase() === "morning session",
  );
  const hasEvening = visibleBatches.some(
    (b) => b.name.trim().toLowerCase() === "evening session",
  );

  return (
    <div className="space-y-1.5 sm:col-span-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={selectId}>Session Timing *</Label>
          <Select id={selectId} {...batchRegisterProps}>
            {!hasMorning && <option value={PRESET_MORNING}>Morning Session</option>}
            {!hasEvening && <option value={PRESET_EVENING}>Evening Session</option>}
            {visibleBatches.map((b) => (
              <option key={b.id} value={b.id}>
                {formatBatchOptionLabel(b)}
                {includeInactiveBatches && !b.is_active ? " (Inactive)" : ""}
              </option>
            ))}
            <option value={CUSTOM_TIMING_VALUE}>Write Custom Time...</option>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={customInputId}>Write Session Time (custom)</Label>
          <Input
            id={customInputId}
            placeholder="e.g., 6:30 AM - 7:30 AM or Morning 7 AM"
            {...customRegisterProps}
          />
          {customError && <p className="text-xs text-[#B85C5C]">{customError}</p>}
        </div>
      </div>
    </div>
  );
}

export function CreateClientDialog({
  open,
  onOpenChange,
  batches,
  todayIso,
  studioName,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  batches: Batch[];
  todayIso: string;
  studioName: string;
  onCreated: (credentials: IssuedCredentials) => void;
}) {
  const [showPw, setShowPw] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<CreateClientValues>({
    resolver: zodResolver(createClientSchema),
    defaultValues: {
      fullName: "",
      email: "",
      phone: "",
      joiningDate: todayIso,
      cycleEndDate: addOneMonthIso(todayIso),
      batchId: getDefaultBatchValue(batches),
      customTiming: "",
      monthlyFee: "",
      temporaryPassword: generateClientTemporaryPassword(12),
      notes: "",
      isActive: true,
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        fullName: "",
        email: "",
        phone: "",
        joiningDate: todayIso,
        cycleEndDate: addOneMonthIso(todayIso),
        batchId: getDefaultBatchValue(batches),
        customTiming: "",
        monthlyFee: "",
        temporaryPassword: generateClientTemporaryPassword(12),
        notes: "",
        isActive: true,
      });
    }
  }, [open, todayIso, batches, reset]);

  async function onSubmit(values: CreateClientValues) {
    setSubmitting(true);
    try {
      const resolvedBatchId = await resolveOrCreateBatchId({
        batchId: values.batchId,
        customTiming: values.customTiming,
        batches,
      });

      const response = await invokeEdgeFunction<{
        client: Profile;
        temporaryPassword: string;
      }>("create-client", {
        fullName: values.fullName.trim(),
        email: values.email.trim().toLowerCase(),
        phone: values.phone?.trim() || null,
        joiningDate: values.joiningDate,
        cycleStartDate: values.joiningDate,
        cycleEndDate: values.cycleEndDate,
        batchId: resolvedBatchId,
        monthlyFee: values.monthlyFee?.trim() ? Number(values.monthlyFee) : null,
        temporaryPassword: values.temporaryPassword,
        notes: values.notes?.trim() || "",
        isActive: values.isActive,
      });

      toast.success(
        `Client ${response.client.full_name} (${response.client.membership_id}) created.`,
      );
      onOpenChange(false);
      onCreated({
        fullName: response.client.full_name,
        membershipId: response.client.membership_id,
        email: response.client.email,
        temporaryPassword: response.temporaryPassword,
        studioName,
      });
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Failed to create client account."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Add New Client</DialogTitle>
          <DialogDescription>
            Each member receives 12 classes per monthly cycle from Start Date to the same date next month.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="create-fullName">Full Name *</Label>
              <Input
                id="create-fullName"
                placeholder="e.g., Ananya Sharma"
                {...register("fullName")}
              />
              {errors.fullName && (
                <p className="text-xs text-[#B85C5C]">{errors.fullName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-email">Email Address *</Label>
              <Input
                id="create-email"
                type="email"
                placeholder="ananya@example.com"
                {...register("email")}
              />
              {errors.email && (
                <p className="text-xs text-[#B85C5C]">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-phone">Phone Number (optional)</Label>
              <Input
                id="create-phone"
                type="tel"
                placeholder="+91 98765 43210"
                {...register("phone")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-joiningDate">Start / Joining Date *</Label>
              <Input
                id="create-joiningDate"
                type="date"
                {...register("joiningDate", {
                  onChange: (e) => {
                    const val = e.target.value;
                    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                      setValue("cycleEndDate", addOneMonthIso(val), {
                        shouldValidate: true,
                      });
                    }
                  },
                })}
              />
              {errors.joiningDate && (
                <p className="text-xs text-[#B85C5C]">{errors.joiningDate.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-cycleEndDate">End Date (1 Month Cycle) *</Label>
              <Input
                id="create-cycleEndDate"
                type="date"
                {...register("cycleEndDate")}
              />
              {errors.cycleEndDate && (
                <p className="text-xs text-[#B85C5C]">{errors.cycleEndDate.message}</p>
              )}
            </div>

            <SessionTimingSelector
              selectId="create-batchId"
              customInputId="create-customTiming"
              batches={batches}
              batchRegisterProps={register("batchId", {
                onChange: (e) => {
                  if (e.target.value !== CUSTOM_TIMING_VALUE) {
                    setValue("customTiming", "", { shouldValidate: true });
                  }
                },
              })}
              customRegisterProps={register("customTiming", {
                onChange: (e) => {
                  if (e.target.value.trim().length > 0) {
                    setValue("batchId", CUSTOM_TIMING_VALUE, { shouldValidate: true });
                  }
                },
              })}
              customError={errors.customTiming?.message}
            />

            <div className="space-y-1.5">
              <Label htmlFor="create-fee">Monthly Fee (₹)</Label>
              <Input
                id="create-fee"
                type="number"
                min="0"
                step="1"
                placeholder="e.g., 1500"
                {...register("monthlyFee")}
              />
              {errors.monthlyFee && (
                <p className="text-xs text-[#B85C5C]">{errors.monthlyFee.message}</p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="create-tempPw">Temporary Password *</Label>
                <button
                  type="button"
                  onClick={() =>
                    setValue("temporaryPassword", generateClientTemporaryPassword(12), {
                      shouldValidate: true,
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#39563E] hover:underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Generate random password
                </button>
              </div>
              <div className="relative">
                <Input
                  id="create-tempPw"
                  type={showPw ? "text" : "password"}
                  className="pr-10 font-mono"
                  {...register("temporaryPassword")}
                />
                <button
                  type="button"
                  onClick={() => setShowPw((p) => !p)}
                  aria-label={showPw ? "Hide temporary password" : "Show temporary password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#4C5B4E]"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[#4C5B4E]">
                The client will be required to change this password on their first login.
              </p>
              {errors.temporaryPassword && (
                <p className="text-xs text-[#B85C5C]">{errors.temporaryPassword.message}</p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="create-notes">Administrator Notes (private)</Label>
              <Textarea
                id="create-notes"
                placeholder="Health considerations, preferences, or fee notes..."
                {...register("notes")}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#C4B397] bg-[#F4ECE0] px-3.5 py-2.5 sm:col-span-2">
              <div>
                <p className="text-sm font-medium text-[#39563E]">Active Membership</p>
                <p className="text-xs text-[#4C5B4E]">
                  Active clients can sign in and appear on daily attendance sheets (12 classes / month).
                </p>
              </div>
              <Controller
                control={control}
                name="isActive"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label="Active membership"
                  />
                )}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating Account...
                </>
              ) : (
                "Create Client Account"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditClientDialog({
  client,
  open,
  onOpenChange,
  batches,
  onUpdated,
}: {
  client: ClientWithDetails | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  batches: Batch[];
  onUpdated: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<EditClientValues>({
    resolver: zodResolver(editClientSchema),
    defaultValues: {
      fullName: "",
      email: "",
      phone: "",
      joiningDate: "",
      cycleEndDate: "",
      batchId: "",
      customTiming: "",
      monthlyFee: "",
      notes: "",
      isActive: true,
    },
  });

  useEffect(() => {
    if (client && open) {
      const start = client.cycle_start_date || client.joining_date;
      const end = client.cycle_end_date || addOneMonthIso(start);
      reset({
        fullName: client.full_name,
        email: client.email,
        phone: client.phone ?? "",
        joiningDate: start,
        cycleEndDate: end,
        batchId: getDefaultBatchValue(batches, client.currentBatchId),
        customTiming: "",
        monthlyFee:
          client.monthly_fee !== null && client.monthly_fee !== undefined
            ? String(client.monthly_fee)
            : "",
        notes: client.notes ?? "",
        isActive: client.is_active,
      });
    }
  }, [client, open, batches, reset]);

  if (!client) return null;

  async function onSubmit(values: EditClientValues) {
    if (!client) return;
    setSubmitting(true);
    try {
      const resolvedBatchId = await resolveOrCreateBatchId({
        batchId: values.batchId,
        customTiming: values.customTiming,
        batches,
      });

      await invokeEdgeFunction("manage-client", {
        action: "update",
        clientId: client.id,
        fullName: values.fullName.trim(),
        email: values.email.trim().toLowerCase(),
        phone: values.phone?.trim() || null,
        joiningDate: values.joiningDate,
        cycleStartDate: values.joiningDate,
        cycleEndDate: values.cycleEndDate,
        batchId: resolvedBatchId,
        monthlyFee: values.monthlyFee?.trim() ? Number(values.monthlyFee) : null,
        notes: values.notes?.trim() || "",
        isActive: values.isActive,
      });

      toast.success(`Updated details for ${values.fullName.trim()}.`);
      onOpenChange(false);
      onUpdated();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to update client details."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Client ({client.membership_id})</DialogTitle>
          <DialogDescription>
            Update session timing, monthly fee, and 12-class cycle start/end dates.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="edit-fullName">Full Name *</Label>
              <Input id="edit-fullName" {...register("fullName")} />
              {errors.fullName && (
                <p className="text-xs text-[#B85C5C]">{errors.fullName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-email">Email Address *</Label>
              <Input id="edit-email" type="email" {...register("email")} />
              {errors.email && (
                <p className="text-xs text-[#B85C5C]">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-phone">Phone Number</Label>
              <Input id="edit-phone" type="tel" {...register("phone")} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-joiningDate">Start / Joining Date *</Label>
              <Input
                id="edit-joiningDate"
                type="date"
                {...register("joiningDate", {
                  onChange: (e) => {
                    const val = e.target.value;
                    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                      setValue("cycleEndDate", addOneMonthIso(val), {
                        shouldValidate: true,
                      });
                    }
                  },
                })}
              />
              {errors.joiningDate && (
                <p className="text-xs text-[#B85C5C]">{errors.joiningDate.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-cycleEndDate">End Date *</Label>
              <Input
                id="edit-cycleEndDate"
                type="date"
                {...register("cycleEndDate")}
              />
              {errors.cycleEndDate && (
                <p className="text-xs text-[#B85C5C]">{errors.cycleEndDate.message}</p>
              )}
            </div>

            <SessionTimingSelector
              selectId="edit-batchId"
              customInputId="edit-customTiming"
              batches={batches}
              includeInactiveBatches
              batchRegisterProps={register("batchId", {
                onChange: (e) => {
                  if (e.target.value !== CUSTOM_TIMING_VALUE) {
                    setValue("customTiming", "", { shouldValidate: true });
                  }
                },
              })}
              customRegisterProps={register("customTiming", {
                onChange: (e) => {
                  if (e.target.value.trim().length > 0) {
                    setValue("batchId", CUSTOM_TIMING_VALUE, { shouldValidate: true });
                  }
                },
              })}
              customError={errors.customTiming?.message}
            />

            <div className="space-y-1.5">
              <Label htmlFor="edit-fee">Monthly Fee (₹)</Label>
              <Input
                id="edit-fee"
                type="number"
                min="0"
                step="1"
                placeholder="e.g., 1500"
                {...register("monthlyFee")}
              />
              {errors.monthlyFee && (
                <p className="text-xs text-[#B85C5C]">{errors.monthlyFee.message}</p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="edit-notes">Administrator Notes</Label>
              <Textarea id="edit-notes" {...register("notes")} />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#C4B397] bg-[#F4ECE0] px-3.5 py-2.5 sm:col-span-2">
              <div>
                <p className="text-sm font-medium text-[#39563E]">Active Status</p>
                <p className="text-xs text-[#4C5B4E]">
                  Inactive clients are excluded from future attendance sheets and blocked from logging in.
                </p>
              </div>
              <Controller
                control={control}
                name="isActive"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label="Active status"
                  />
                )}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
