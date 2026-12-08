"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Layers, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  getCachedData,
  invalidateStudioCache,
  setCachedData,
} from "@/lib/cache/studio-cache";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { batchSchema } from "@/lib/validation/schemas";
import { formatTimeDisplay } from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Batch } from "@/types/database";
import type { z } from "zod";

type BatchFormValues = z.infer<typeof batchSchema>;

const BATCHES_CACHE_KEY = "admin-batches";

export default function AdminBatchesPage() {
  const [initialCache] = useState<Batch[] | null>(() =>
    getCachedData<Batch[]>(BATCHES_CACHE_KEY),
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState<string | null>(null);
  const [batches, setBatches] = useState<Batch[]>(() => initialCache ?? []);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Batch | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Batch | null>(null);
  const [saving, setSaving] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<BatchFormValues>({
    resolver: zodResolver(batchSchema),
    defaultValues: {
      name: "",
      description: "",
      startTime: "",
      endTime: "",
      isActive: true,
    },
  });

  const [refreshTick, setRefreshTick] = useState(0);

  function loadBatches() {
    invalidateStudioCache();
    setError(null);
    setRefreshTick((n) => n + 1);
  }

  useEffect(() => {
    let active = true;

    async function fetchBatches() {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data, error: fetchErr } = await supabase
          .from("batches")
          .select("*")
          .order("name", { ascending: true });
        if (fetchErr) throw fetchErr;
        if (!active) return;
        const list = (data ?? []) as Batch[];
        setBatches(list);
        setCachedData(BATCHES_CACHE_KEY, list);
      } catch (err) {
        if (!active) return;
        if (!getCachedData<Batch[]>(BATCHES_CACHE_KEY)) {
          setError(toHumanErrorMessage(err, "Unable to load batches."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchBatches();
    return () => {
      active = false;
    };
  }, [refreshTick]);

  function openCreate() {
    setEditing(null);
    reset({
      name: "",
      description: "",
      startTime: "",
      endTime: "",
      isActive: true,
    });
    setDialogOpen(true);
  }

  function openEdit(batch: Batch) {
    setEditing(batch);
    reset({
      name: batch.name,
      description: batch.description ?? "",
      startTime: batch.start_time ? batch.start_time.slice(0, 5) : "",
      endTime: batch.end_time ? batch.end_time.slice(0, 5) : "",
      isActive: batch.is_active,
    });
    setDialogOpen(true);
  }

  async function onSubmit(values: BatchFormValues) {
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const payload = {
        name: values.name.trim(),
        description: values.description?.trim() || null,
        start_time: values.startTime ? `${values.startTime}:00` : null,
        end_time: values.endTime ? `${values.endTime}:00` : null,
        is_active: values.isActive,
      };

      if (editing) {
        const { error: updErr } = await supabase
          .from("batches")
          .update(payload)
          .eq("id", editing.id);
        if (updErr) throw updErr;
        toast.success(`Updated session timing "${payload.name}".`);
      } else {
        const { error: insErr } = await supabase.from("batches").insert(payload);
        if (insErr) throw insErr;
        toast.success(`Created session timing "${payload.name}".`);
      }
      setDialogOpen(false);
      await loadBatches();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save session timing."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: delErr } = await supabase
        .from("batches")
        .delete()
        .eq("id", deleteTarget.id);
      if (delErr) throw delErr;
      toast.success(`Deleted session timing "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadBatches();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to delete session timing."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={loadBatches} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Session Timings
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Configure class time slots such as Morning 6:00 AM or Evening 6:00 PM
          </p>
        </div>

        <Button size="touch" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New Session Timing
        </Button>
      </div>

      {batches.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title="No session timings configured"
          description="Create reusable session timings (for example Morning 6:00 AM – 7:00 AM or Evening 6:00 PM – 7:00 PM) to assign to clients."
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create Session Timing
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {batches.map((batch) => (
            <Card key={batch.id}>
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-semibold text-[#39563E]">{batch.name}</h2>
                    {(batch.start_time || batch.end_time) && (
                      <p className="text-xs text-[#4C5B4E]">
                        {formatTimeDisplay(batch.start_time)}
                        {batch.end_time ? ` – ${formatTimeDisplay(batch.end_time)}` : ""}
                      </p>
                    )}
                  </div>
                  <Badge variant={batch.is_active ? "active" : "inactive"}>
                    {batch.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>

                {batch.description && (
                  <p className="text-sm text-[#4C5B4E]">{batch.description}</p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEdit(batch)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    variant="destructiveOutline"
                    size="sm"
                    onClick={() => setDeleteTarget(batch)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Session Timing" : "Create Session Timing"}</DialogTitle>
            <DialogDescription>
              Define a session time slot that clients can be assigned to.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="batch-name">Session Timing Name *</Label>
              <Input
                id="batch-name"
                placeholder="e.g., Morning 6:00 AM - 7:00 AM"
                {...register("name")}
              />
              {errors.name && (
                <p className="text-xs text-[#B85C5C]">{errors.name.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="batch-start">Start Time</Label>
                <Input id="batch-start" type="time" {...register("startTime")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-end">End Time</Label>
                <Input id="batch-end" type="time" {...register("endTime")} />
                {errors.endTime && (
                  <p className="text-xs text-[#B85C5C]">{errors.endTime.message}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="batch-desc">Description</Label>
              <Textarea
                id="batch-desc"
                placeholder="Optional session notes..."
                {...register("description")}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#C4B397] bg-[#F4ECE0] px-3.5 py-2.5">
              <span className="text-sm font-medium text-[#39563E]">Active Session Timing</span>
              <Controller
                control={control}
                name="isActive"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label="Active session timing"
                  />
                )}
              />
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : editing ? (
                  "Save Session Timing"
                ) : (
                  "Create Session Timing"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete session timing "${deleteTarget?.name}"?`}
        description="Existing historical sessions and attendance records remain intact; the session timing reference will simply be cleared."
        confirmLabel="Delete Session Timing"
        destructive
        isLoading={saving}
        onConfirm={handleDelete}
      />
    </div>
  );
}
