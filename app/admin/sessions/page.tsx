"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Ban,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Clock,
  Loader2,
  Pencil,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import {
  getCachedData,
  invalidateStudioCache,
  setCachedData,
} from "@/lib/cache/studio-cache";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { sessionSchema } from "@/lib/validation/schemas";
import {
  computeDurationHours,
  computeEndTimeHHMM,
  formatDisplayDate,
  formatDurationHoursLabel,
  formatTimeDisplay,
  getDefaultSessionNameForTime,
  getSessionPeriodFromTime,
  getTodayIsoInTimezone,
} from "@/lib/utils/date";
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
import { Select } from "@/components/ui/select";
import type {
  AttendanceRecord,
  Batch,
  SessionParticipant,
  SessionStatus,
  YogaSession,
} from "@/types/database";
import type { z } from "zod";

type SessionFormValues = z.infer<typeof sessionSchema>;

interface SessionsCachePayload {
  sessions: YogaSession[];
  batches: Batch[];
  participants: SessionParticipant[];
  attendance: AttendanceRecord[];
}

const SESSIONS_CACHE_KEY = "admin-sessions";

function SessionsPageContent() {
  const searchParams = useSearchParams();
  const { studioSettings, publicStudio } = useAuth();
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);
  const defaultSessionName = studioSettings?.default_session_name || "Morning Yoga";
  const defaultSessionTime = studioSettings?.default_session_time
    ? studioSettings.default_session_time.slice(0, 5)
    : "07:00";

  const [initialCache] = useState<SessionsCachePayload | null>(() =>
    getCachedData<SessionsCachePayload>(SESSIONS_CACHE_KEY),
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<YogaSession[]>(
    () => initialCache?.sessions ?? [],
  );
  const [batches, setBatches] = useState<Batch[]>(() => initialCache?.batches ?? []);
  const [participants, setParticipants] = useState<SessionParticipant[]>(
    () => initialCache?.participants ?? [],
  );
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(
    () => initialCache?.attendance ?? [],
  );

  const [statusFilter, setStatusFilter] = useState<"all" | SessionStatus>("all");
  const [batchFilter, setBatchFilter] = useState("all");

  const [dialogOpen, setDialogOpen] = useState(
    () => searchParams.get("new") === "1",
  );
  const [editing, setEditing] = useState<YogaSession | null>(null);
  const [saving, setSaving] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<YogaSession | null>(null);
  const [completeTarget, setCompleteTarget] = useState<YogaSession | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<SessionFormValues>({
    resolver: zodResolver(sessionSchema),
    defaultValues: {
      sessionDate: todayIso,
      sessionName: defaultSessionName,
      batchId: "",
      startTime: defaultSessionTime,
      endTime: "",
    },
  });

  const loadData = useCallback(() => {
    invalidateStudioCache();
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchData() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [sessionsRes, batchesRes] = await Promise.all([
          supabase
            .from("sessions")
            .select("*")
            .order("session_date", { ascending: false })
            .order("start_time", { ascending: true }),
          supabase.from("batches").select("*").order("name", { ascending: true }),
        ]);

        if (sessionsRes.error) throw sessionsRes.error;
        if (batchesRes.error) throw batchesRes.error;

        const loadedSessions = (sessionsRes.data ?? []) as YogaSession[];
        const ids = loadedSessions.map((s) => s.id);
        let partList: SessionParticipant[] = [];
        let attList: AttendanceRecord[] = [];
        if (ids.length > 0) {
          const [partRes, attRes] = await Promise.all([
            supabase.from("session_participants").select("*").in("session_id", ids),
            supabase.from("attendance").select("*").in("session_id", ids),
          ]);
          if (partRes.error) throw partRes.error;
          if (attRes.error) throw attRes.error;
          partList = (partRes.data ?? []) as SessionParticipant[];
          attList = (attRes.data ?? []) as AttendanceRecord[];
        }

        if (!active) return;
        const loadedBatches = (batchesRes.data ?? []) as Batch[];
        setSessions(loadedSessions);
        setBatches(loadedBatches);
        setParticipants(partList);
        setAttendance(attList);
        setCachedData<SessionsCachePayload>(SESSIONS_CACHE_KEY, {
          sessions: loadedSessions,
          batches: loadedBatches,
          participants: partList,
          attendance: attList,
        });
      } catch (err) {
        if (!active) return;
        if (!getCachedData<SessionsCachePayload>(SESSIONS_CACHE_KEY)) {
          setError(toHumanErrorMessage(err, "Unable to load yoga sessions."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchData();
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b.name])), [batches]);

  const sessionStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { eligible: number; present: number; absent: number; unmarked: number }
    >();
    for (const s of sessions) {
      const eligible = participants.filter((p) => p.session_id === s.id).length;
      const att = attendance.filter((a) => a.session_id === s.id);
      const present = att.filter((a) => a.status === "present").length;
      const absent = att.filter((a) => a.status === "absent").length;
      map.set(s.id, {
        eligible,
        present,
        absent,
        unmarked: Math.max(0, eligible - present - absent),
      });
    }
    return map;
  }, [sessions, participants, attendance]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (batchFilter === "none" && s.batch_id !== null) return false;
      if (batchFilter !== "all" && batchFilter !== "none" && s.batch_id !== batchFilter) {
        return false;
      }
      return true;
    });
  }, [sessions, statusFilter, batchFilter]);

  function openCreateDialog() {
    setEditing(null);
    reset({
      sessionDate: todayIso,
      sessionName: defaultSessionName,
      batchId: "",
      startTime: defaultSessionTime,
      endTime: "",
    });
    setDialogOpen(true);
  }

  function openEditDialog(session: YogaSession) {
    setEditing(session);
    reset({
      sessionDate: session.session_date,
      sessionName: session.session_name,
      batchId: session.batch_id ?? "",
      startTime: session.start_time ? session.start_time.slice(0, 5) : "",
      endTime: session.end_time ? session.end_time.slice(0, 5) : "",
    });
    setDialogOpen(true);
  }

  async function onSubmit(values: SessionFormValues) {
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (editing) {
        const { error: updErr } = await supabase
          .from("sessions")
          .update({
            session_date: values.sessionDate,
            session_name: values.sessionName.trim(),
            batch_id: values.batchId || null,
            start_time: values.startTime ? `${values.startTime}:00` : null,
            end_time: values.endTime ? `${values.endTime}:00` : null,
          })
          .eq("id", editing.id);
        if (updErr) throw updErr;
        toast.success("Session updated.");
      } else {
        const { error: rpcErr } = await supabase.rpc("create_session_with_participants", {
          p_session_date: values.sessionDate,
          p_session_name: values.sessionName.trim(),
          p_batch_id: values.batchId || null,
          p_start_time: values.startTime ? `${values.startTime}:00` : null,
          p_end_time: values.endTime ? `${values.endTime}:00` : null,
        });
        if (rpcErr) throw rpcErr;
        toast.success(`Session "${values.sessionName.trim()}" created.`);
      }
      setDialogOpen(false);
      await loadData();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save yoga session."));
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelSession() {
    if (!cancelTarget) return;
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: updErr } = await supabase
        .from("sessions")
        .update({ status: "cancelled" })
        .eq("id", cancelTarget.id);
      if (updErr) throw updErr;
      toast.success(`Session "${cancelTarget.session_name}" marked as cancelled.`);
      setCancelTarget(null);
      await loadData();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Failed to cancel session."));
    } finally {
      setSaving(false);
    }
  }

  async function handleCompleteSession() {
    if (!completeTarget) return;
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: updErr } = await supabase
        .from("sessions")
        .update({ status: "completed" })
        .eq("id", completeTarget.id);
      if (updErr) throw updErr;
      toast.success(`Session "${completeTarget.session_name}" marked as completed.`);
      setCompleteTarget(null);
      await loadData();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Failed to complete session."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  const completeStats = completeTarget ? sessionStatsMap.get(completeTarget.id) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Yoga Sessions
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Schedule daily morning or evening classes, manage status, and open attendance sheets
          </p>
        </div>

        <Button size="touch" onClick={openCreateDialog}>
          <Plus className="h-4 w-4" />
          Create Session
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            aria-label="Filter sessions by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | SessionStatus)}
          >
            <option value="all">All Statuses ({sessions.length})</option>
            <option value="scheduled">Scheduled</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </Select>

          <Select
            aria-label="Filter sessions by session timing"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
          >
            <option value="all">All Session Timings</option>
            <option value="none">General (All Active Clients)</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </CardContent>
      </Card>

      {filteredSessions.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="h-5 w-5" />}
          title="No yoga sessions found"
          description="Create a session for today or an upcoming date to begin tracking attendance."
          action={
            <Button onClick={openCreateDialog}>
              <Plus className="h-4 w-4" />
              Create Session
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredSessions.map((session) => {
            const stats = sessionStatsMap.get(session.id) ?? {
              eligible: 0,
              present: 0,
              absent: 0,
              unmarked: 0,
            };
            const isFuture = session.session_date > todayIso;

            return (
              <Card key={session.id}>
                <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#39563E]">
                        {session.session_name}
                      </span>
                      {session.start_time && (
                        <Badge variant="default">
                          {getSessionPeriodFromTime(session.start_time) === "AM"
                            ? "Morning (AM)"
                            : "Evening (PM)"}
                        </Badge>
                      )}
                      <Badge variant={session.status}>{session.status}</Badge>
                      {isFuture && <Badge variant="neutral">Upcoming</Badge>}
                      {session.batch_id && (
                        <Badge variant="neutral">
                          {batchMap.get(session.batch_id) ?? "Batch"}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#4C5B4E]">
                      <span>{formatDisplayDate(session.session_date)}</span>
                      {session.start_time && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {formatTimeDisplay(session.start_time)}
                          {session.end_time
                            ? ` – ${formatTimeDisplay(session.end_time)}`
                            : ""}
                          {(() => {
                            const dur = computeDurationHours(
                              session.start_time,
                              session.end_time,
                            );
                            return dur ? ` (${formatDurationHoursLabel(dur)})` : "";
                          })()}
                        </span>
                      )}
                      <span>
                        Eligible: <strong>{stats.eligible}</strong> · Present:{" "}
                        <strong>{stats.present}</strong> · Absent:{" "}
                        <strong>{stats.absent}</strong> · Unmarked:{" "}
                        <strong>{stats.unmarked}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {session.status !== "cancelled" && !isFuture && (
                      <Button asChild size="sm" variant="sage">
                        <Link
                          href={`/admin/attendance?sessionId=${session.id}&date=${session.session_date}`}
                        >
                          <CheckSquare className="h-3.5 w-3.5" />
                          Attendance
                        </Link>
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditDialog(session)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    {session.status === "scheduled" && !isFuture && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCompleteTarget(session)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#39563E]" />
                        Complete
                      </Button>
                    )}
                    {session.status !== "cancelled" && (
                      <Button
                        variant="destructiveOutline"
                        size="sm"
                        onClick={() => setCancelTarget(session)}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Cancel
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create/Edit Session Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Yoga Session" : "Create Yoga Session"}</DialogTitle>
            <DialogDescription>
              Eligible active clients are automatically included based on date and optional batch.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {!editing && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="sage"
                  onClick={() => {
                    setValue("sessionName", "Morning Session");
                    setValue("startTime", "07:00");
                    setValue("endTime", "08:00");
                  }}
                >
                  Morning Session (AM)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="sage"
                  onClick={() => {
                    setValue("sessionName", "Evening Session");
                    setValue("startTime", "18:00");
                    setValue("endTime", "19:00");
                  }}
                >
                  Evening Session (PM)
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="session-date">Session Date *</Label>
                <Input
                  id="session-date"
                  type="date"
                  disabled={!!editing}
                  {...register("sessionDate")}
                />
                {errors.sessionDate && (
                  <p className="text-xs text-[#B85C5C]">{errors.sessionDate.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="session-batch">Session Timing (optional)</Label>
                <Select
                  id="session-batch"
                  disabled={!!editing}
                  {...register("batchId")}
                >
                  <option value="">General (All Active Clients)</option>
                  {batches
                    .filter((b) => b.is_active)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="session-name">Session Name *</Label>
                <Input
                  id="session-name"
                  placeholder="e.g., Morning Session or Evening Session"
                  {...register("sessionName")}
                />
                {errors.sessionName && (
                  <p className="text-xs text-[#B85C5C]">{errors.sessionName.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="session-start">Start Time (AM / PM auto-detected)</Label>
                <Input
                  id="session-start"
                  type="time"
                  {...register("startTime", {
                    onChange: (e) => {
                      const val = e.target.value;
                      if (!editing && val) {
                        const currentName = getValues("sessionName");
                        if (
                          currentName === "Morning Session" ||
                          currentName === "Evening Session" ||
                          currentName === defaultSessionName
                        ) {
                          setValue("sessionName", getDefaultSessionNameForTime(val));
                        }
                      }
                    },
                  })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="session-end">End Time / Hours Taken</Label>
                <Input id="session-end" type="time" {...register("endTime")} />
                <div className="flex flex-wrap gap-1">
                  {[0.5, 1, 1.5, 2].map((hr) => (
                    <button
                      key={hr}
                      type="button"
                      onClick={() => {
                        const st = getValues("startTime") || "07:00";
                        setValue("startTime", st);
                        setValue("endTime", computeEndTimeHHMM(st, hr));
                      }}
                      className="rounded-md border border-[#C8B89C] bg-[#F4ECE0] px-2 py-0.5 text-[11px] text-[#39563E] hover:bg-[#D1E0CE] cursor-pointer"
                    >
                      +{hr} hr{hr === 1 ? "" : "s"}
                    </button>
                  ))}
                </div>
                {errors.endTime && (
                  <p className="text-xs text-[#B85C5C]">{errors.endTime.message}</p>
                )}
              </div>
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
                  "Save Changes"
                ) : (
                  "Create Session"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complete Session Confirm (with Unmarked Warning!) */}
      <ConfirmDialog
        open={!!completeTarget}
        onOpenChange={(open) => !open && setCompleteTarget(null)}
        title={`Finalize "${completeTarget?.session_name}" as Completed?`}
        description={
          completeStats && completeStats.unmarked > 0
            ? `Warning: ${completeStats.unmarked} eligible client(s) are still UNMARKED. Completing this session includes it in attendance statistics (unmarked clients are counted separately and never treated as absent).`
            : "Completing this session locks it in as a held class and includes all marked attendance in studio and client percentages."
        }
        confirmLabel="Mark as Completed"
        isLoading={saving}
        onConfirm={handleCompleteSession}
      />

      {/* Cancel Session Confirm */}
      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        title={`Cancel "${cancelTarget?.session_name}"?`}
        description="Cancelled sessions will not affect attendance percentages for any client and cannot accept attendance edits."
        confirmLabel="Cancel Session"
        destructive
        isLoading={saving}
        onConfirm={handleCancelSession}
      />
    </div>
  );
}

export default function AdminSessionsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SessionsPageContent />
    </Suspense>
  );
}
