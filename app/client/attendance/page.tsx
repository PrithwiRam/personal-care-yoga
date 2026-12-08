"use client";

import { useEffect, useMemo, useState } from "react";
import { subMonths, format, parseISO } from "date-fns";
import { CalendarDays, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import {
  getCachedData,
  invalidateStudioCache,
  setCachedData,
} from "@/lib/cache/studio-cache";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  getClientMonthlyCycle,
  resolveSessionDisplayStatus,
} from "@/lib/attendance/calculations";
import {
  formatDisplayDate,
  formatTimeDisplay,
  getMonthRange,
  getTodayIsoInTimezone,
} from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import {
  AttendanceCalendar,
  type CalendarSessionItem,
} from "@/components/shared/attendance-calendar";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  MONTHLY_CLASSES_PER_CLIENT,
  type AttendanceRecord,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";

type PeriodFilter = "current_month" | "previous_month" | "all" | "custom";
type StatusFilter = "all" | "present" | "absent" | "cancelled";

interface ClientAttendanceCache {
  sessions: YogaSession[];
  participants: SessionParticipant[];
  attendance: AttendanceRecord[];
}

export default function ClientAttendancePage() {
  const { profile, studioSettings, publicStudio } = useAuth();
  const rawStudioName = studioSettings?.studio_name || publicStudio.studio_name;
  const studioName =
    !rawStudioName || rawStudioName === "Serenity Yoga Studio"
      ? "Personal Care Yoga"
      : rawStudioName;
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);
  const [todayYear, todayMonth] = todayIso.split("-").map(Number);
  const profileId = profile?.id ?? null;
  const cacheKey = profileId ? `client-attendance:${profileId}` : "";

  const [initialCache] = useState<ClientAttendanceCache | null>(() =>
    cacheKey ? getCachedData<ClientAttendanceCache>(cacheKey) : null,
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<YogaSession[]>(
    () => initialCache?.sessions ?? [],
  );
  const [participants, setParticipants] = useState<SessionParticipant[]>(
    () => initialCache?.participants ?? [],
  );
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(
    () => initialCache?.attendance ?? [],
  );
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [savingRemarkSessionId, setSavingRemarkSessionId] = useState<string | null>(null);

  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [customStart, setCustomStart] = useState(
    getMonthRange(todayYear, todayMonth - 1).start,
  );
  const [customEnd, setCustomEnd] = useState(todayIso);
  const [refreshTick, setRefreshTick] = useState(0);

  function loadHistory() {
    if (profileId) invalidateStudioCache("client-");
    setError(null);
    setRefreshTick((n) => n + 1);
  }

  useEffect(() => {
    if (!profileId) return;
    let active = true;

    async function fetchHistory() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [sessionsRes, partRes, attRes] = await Promise.all([
          supabase
            .from("sessions")
            .select("*")
            .order("session_date", { ascending: false })
            .order("start_time", { ascending: true }),
          supabase
            .from("session_participants")
            .select("*")
            .eq("client_id", profileId),
          supabase.from("attendance").select("*").eq("client_id", profileId),
        ]);

        if (sessionsRes.error) throw sessionsRes.error;
        if (partRes.error) throw partRes.error;
        if (attRes.error) throw attRes.error;

        if (!active) return;
        const payload: ClientAttendanceCache = {
          sessions: (sessionsRes.data ?? []) as YogaSession[],
          participants: (partRes.data ?? []) as SessionParticipant[],
          attendance: (attRes.data ?? []) as AttendanceRecord[],
        };
        setSessions(payload.sessions);
        setParticipants(payload.participants);
        setAttendance(payload.attendance);
        if (cacheKey) setCachedData(cacheKey, payload);
      } catch (err) {
        if (!active) return;
        if (!cacheKey || !getCachedData<ClientAttendanceCache>(cacheKey)) {
          setError(toHumanErrorMessage(err, "Unable to load attendance history."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchHistory();
    return () => {
      active = false;
    };
  }, [profileId, cacheKey, refreshTick]);

  const participantSet = useMemo(
    () => new Set(participants.map((p) => p.session_id)),
    [participants],
  );
  const attendanceMap = useMemo(
    () => new Map(attendance.map((a) => [a.session_id, a])),
    [attendance],
  );

  const calendarItems = useMemo<CalendarSessionItem[]>(() => {
    return sessions.map((session) => {
      const rec = attendanceMap.get(session.id);
      return {
        session,
        status: resolveSessionDisplayStatus({
          session,
          isEligible: participantSet.has(session.id),
          record: rec,
        }),
        notes: rec?.notes ?? null,
      };
    });
  }, [sessions, participantSet, attendanceMap]);

  const dateRange = useMemo(() => {
    if (periodFilter === "current_month") {
      return getMonthRange(todayYear, todayMonth - 1);
    }
    if (periodFilter === "previous_month") {
      const prev = subMonths(parseISO(todayIso), 1);
      const y = Number(format(prev, "yyyy"));
      const m = Number(format(prev, "M")) - 1;
      return getMonthRange(y, m);
    }
    if (periodFilter === "custom") {
      return { start: customStart, end: customEnd };
    }
    return null;
  }, [periodFilter, todayYear, todayMonth, todayIso, customStart, customEnd]);

  const filteredSessions = useMemo(() => {
    return sessions
      .map((session) => {
        const rec = attendanceMap.get(session.id);
        const status = resolveSessionDisplayStatus({
          session,
          isEligible: participantSet.has(session.id),
          record: rec,
        });
        return { session, status, notes: rec?.notes ?? "" };
      })
      .filter(({ session, status }) => {
        if (status === "ineligible" || status === "unmarked") return false;
        if (dateRange) {
          if (dateRange.start && session.session_date < dateRange.start) return false;
          if (dateRange.end && session.session_date > dateRange.end) return false;
        }
        if (statusFilter !== "all" && status !== statusFilter) return false;
        return true;
      });
  }, [sessions, participantSet, attendanceMap, dateRange, statusFilter]);

  async function saveSessionRemark(sessionId: string, notes: string) {
    if (savingRemarkSessionId) return;
    setSavingRemarkSessionId(sessionId);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("update_my_attendance_remark", {
        p_session_id: sessionId,
        p_notes: notes.trim() || null,
      });
      if (rpcErr) throw rpcErr;
      toast.success("Remark saved.");
      loadHistory();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save remark."));
    } finally {
      setSavingRemarkSessionId(null);
    }
  }

  if (!profile || loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={loadHistory} />;

  const cycle = getClientMonthlyCycle({
    joiningDate: profile.joining_date,
    cycleStartDate: profile.cycle_start_date,
    cycleEndDate: profile.cycle_end_date,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#4C5B4E]">
            {studioName}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            My Attendance
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            View your monthly calendar, personal class history, and absent remarks
          </p>
        </div>

        <div className="flex flex-wrap gap-3 rounded-xl border border-[#C8B89D] bg-[#F4ECE0] px-4 py-2.5 text-xs">
          <div>
            <span className="text-[#4C5B4E] block">Start Date (Join)</span>
            <strong className="text-[#39563E]">{formatDisplayDate(cycle.startDate)}</strong>
          </div>
          <div className="border-l border-[#D2C3A8] pl-3">
            <span className="text-[#4C5B4E] block">End Date</span>
            <strong className="text-[#39563E]">{formatDisplayDate(cycle.endDate)}</strong>
          </div>
          <div className="border-l border-[#D2C3A8] pl-3">
            <span className="text-[#4C5B4E] block">Total Classes</span>
            <strong className="text-[#39563E]">{MONTHLY_CLASSES_PER_CLIENT}</strong>
          </div>
        </div>
      </div>

      <AttendanceCalendar items={calendarItems} initialMonthIso={todayIso} />

      <Card>
        <CardHeader>
          <CardTitle>Attendance History</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="cli-period">Date Range</Label>
              <Select
                id="cli-period"
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as PeriodFilter)}
              >
                <option value="current_month">Current Month</option>
                <option value="previous_month">Previous Month</option>
                <option value="custom">Custom Date Range</option>
                <option value="all">All Time</option>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="cli-status">Status</Label>
              <Select
                id="cli-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              >
                <option value="all">All Statuses</option>
                <option value="present">Present</option>
                <option value="absent">Absent</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </div>

            {periodFilter === "custom" && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="cli-start">From</Label>
                  <Input
                    id="cli-start"
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cli-end">To</Label>
                  <Input
                    id="cli-end"
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>

          {filteredSessions.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title="No sessions match these filters"
              description="Try switching to All Time or adjusting your date range."
            />
          ) : (
            <>
              {/* Mobile cards */}
              <div className="space-y-3 md:hidden">
                {filteredSessions.map(({ session, status, notes }) => {
                  const draftNote = remarkDrafts[session.id] ?? notes;
                  const isDirty = draftNote.trim() !== notes.trim();
                  const canEditRemark = status === "present" || status === "absent";
                  const isSaving = savingRemarkSessionId === session.id;

                  return (
                    <div
                      key={session.id}
                      className="rounded-2xl border border-[#C8B89D] bg-[#EAE0CD]/75 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#39563E]">
                            {session.session_name}
                          </p>
                          <p className="text-xs text-[#4C5B4E]">
                            {formatDisplayDate(session.session_date)}
                            {session.start_time
                              ? ` · ${formatTimeDisplay(session.start_time)}`
                              : ""}
                          </p>
                        </div>
                        <Badge
                          variant={
                            status === "present"
                              ? "present"
                              : status === "absent"
                                ? "absent"
                                : "cancelled"
                          }
                        >
                          {status.toUpperCase()}
                        </Badge>
                      </div>

                      {canEditRemark && (
                        <div className="flex items-center gap-2">
                          <Input
                            value={draftNote}
                            onChange={(e) =>
                              setRemarkDrafts((prev) => ({
                                ...prev,
                                [session.id]: e.target.value,
                              }))
                            }
                            placeholder={
                              status === "absent"
                                ? "Write reason for absence..."
                                : "Optional remark..."
                            }
                            aria-label={`Mobile remarks for ${session.session_name} on ${session.session_date}`}
                            className="h-10 text-base"
                          />
                          <Button
                            size="sm"
                            variant={isDirty ? "default" : "outline"}
                            disabled={!isDirty || isSaving}
                            onClick={() => saveSessionRemark(session.id, draftNote)}
                            className="h-10 shrink-0"
                          >
                            {isSaving ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Save className="h-4 w-4" />
                            )}
                            Save
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-[#C8B89D] bg-[#F4ECE0]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-xs font-semibold uppercase text-[#4C5B4E]">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Session</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 min-w-[230px]">Remarks (Reason)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D2C3A8]">
                    {filteredSessions.map(({ session, status, notes }) => {
                      const draftNote = remarkDrafts[session.id] ?? notes;
                      const isDirty = draftNote.trim() !== notes.trim();
                      const canEditRemark = status === "present" || status === "absent";
                      const isSaving = savingRemarkSessionId === session.id;

                      return (
                        <tr key={session.id}>
                          <td className="px-4 py-3 whitespace-nowrap text-xs text-[#4C5B4E]">
                            {formatDisplayDate(session.session_date)}
                            {session.start_time
                              ? ` · ${formatTimeDisplay(session.start_time)}`
                              : ""}
                          </td>
                          <td className="px-4 py-3 font-medium text-[#39563E]">
                            {session.session_name}
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                status === "present"
                                  ? "present"
                                  : status === "absent"
                                    ? "absent"
                                    : "cancelled"
                              }
                            >
                              {status.toUpperCase()}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            {canEditRemark ? (
                              <div className="flex items-center gap-1.5">
                                <Input
                                  value={draftNote}
                                  onChange={(e) =>
                                    setRemarkDrafts((prev) => ({
                                      ...prev,
                                      [session.id]: e.target.value,
                                    }))
                                  }
                                  placeholder={
                                    status === "absent"
                                      ? "Write reason for absence..."
                                      : "Optional remark..."
                                  }
                                  aria-label={`Remarks for ${session.session_name} on ${session.session_date}`}
                                  className="h-9 text-xs"
                                />
                                <Button
                                  size="sm"
                                  variant={isDirty ? "default" : "outline"}
                                  disabled={!isDirty || isSaving}
                                  onClick={() => saveSessionRemark(session.id, draftNote)}
                                  className="h-9 shrink-0"
                                >
                                  {isSaving ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Save className="h-3.5 w-3.5" />
                                  )}
                                  Save
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-[#4C5B4E]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
