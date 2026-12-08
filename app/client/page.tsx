"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import {
  getCachedData,
  invalidateStudioCache,
  setCachedData,
} from "@/lib/cache/studio-cache";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  calculateClientAttendanceSummary,
  getClientMonthlyCycle,
  resolveSessionDisplayStatus,
} from "@/lib/attendance/calculations";
import {
  formatDisplayDate,
  formatTimeDisplay,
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  MONTHLY_CLASSES_PER_CLIENT,
  type AttendanceRecord,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";

interface ClientPortalCache {
  sessions: YogaSession[];
  participants: SessionParticipant[];
  attendance: AttendanceRecord[];
}

export default function ClientDashboardPage() {
  const { profile, studioSettings, publicStudio } = useAuth();
  const rawStudioName = studioSettings?.studio_name || publicStudio.studio_name;
  const studioName =
    !rawStudioName || rawStudioName === "Serenity Yoga Studio"
      ? "Personal Care Yoga"
      : rawStudioName;
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);
  const profileId = profile?.id ?? null;
  const cacheKey = profileId ? `client-dashboard:${profileId}` : "";

  const [initialCache] = useState<ClientPortalCache | null>(() =>
    cacheKey ? getCachedData<ClientPortalCache>(cacheKey) : null,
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
  const [refreshTick, setRefreshTick] = useState(0);

  const loadClientData = useCallback(() => {
    if (profileId) invalidateStudioCache(`client-`);
    setError(null);
    setRefreshTick((n) => n + 1);
  }, [profileId]);

  useEffect(() => {
    if (!profileId) return;
    let active = true;

    async function fetchClientData() {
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
        const payload: ClientPortalCache = {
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
        if (!cacheKey || !getCachedData<ClientPortalCache>(cacheKey)) {
          setError(toHumanErrorMessage(err, "Unable to load your attendance summary."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchClientData();
    return () => {
      active = false;
    };
  }, [profileId, cacheKey, refreshTick]);

  const cycle = useMemo(() => {
    if (!profile) return null;
    return getClientMonthlyCycle({
      joiningDate: profile.joining_date,
      cycleStartDate: profile.cycle_start_date,
      cycleEndDate: profile.cycle_end_date,
    });
  }, [profile]);

  const cycleSummary = useMemo(() => {
    if (!profile || !cycle) return null;
    return calculateClientAttendanceSummary({
      clientId: profile.id,
      joiningDate: profile.joining_date,
      todayIso,
      sessions,
      participants,
      attendance,
      startDate: cycle.startDate,
      endDate: cycle.endDate,
    });
  }, [profile, cycle, todayIso, sessions, participants, attendance]);

  const attendanceBySession = useMemo(
    () => new Map(attendance.map((a) => [a.session_id, a])),
    [attendance],
  );

  const participantSet = useMemo(
    () => new Set(participants.map((p) => p.session_id)),
    [participants],
  );

  const calendarItems = useMemo<CalendarSessionItem[]>(() => {
    return sessions.map((session) => {
      const rec = attendanceBySession.get(session.id);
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
  }, [sessions, attendanceBySession, participantSet]);

  const recentSessions = useMemo(
    () =>
      sessions
        .filter((s) => {
          const rec = attendanceBySession.get(s.id);
          const st = resolveSessionDisplayStatus({
            session: s,
            isEligible: participantSet.has(s.id),
            record: rec,
          });
          return st === "present" || st === "absent" || st === "cancelled";
        })
        .slice(0, 5),
    [sessions, attendanceBySession, participantSet],
  );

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
      loadClientData();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save remark."));
    } finally {
      setSavingRemarkSessionId(null);
    }
  }

  if (!profile || loading) return <PageSkeleton />;
  if (error || !cycleSummary || !cycle) {
    return <ErrorState message={error ?? "Unable to load dashboard"} onRetry={loadClientData} />;
  }

  const remainingClasses = Math.max(
    0,
    MONTHLY_CLASSES_PER_CLIENT - cycleSummary.presentCount,
  );

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <Card className="border-[#9EB59D] bg-[linear-gradient(135deg,#F4ECE0_0%,#D2E1CF_100%)]">
        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[#4C5B4E]">
                {studioName}
              </p>
              <h1 className="mt-1 text-2xl font-semibold text-[#39563E]">
                Namaste, {profile.full_name}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#4C5B4E]">
                <span className="rounded-md bg-[#F4ECE0] px-2.5 py-1 font-mono font-semibold text-[#39563E] border border-[#C4B397]">
                  ID: {profile.membership_id}
                </span>
                <Badge variant={profile.is_active ? "active" : "inactive"}>
                  {profile.is_active ? "Active Member" : "Inactive"}
                </Badge>
                <span>
                  Start Date: <strong className="text-[#263328]">{formatDisplayDate(cycle.startDate)}</strong>
                </span>
                <span>
                  End Date: <strong className="text-[#263328]">{formatDisplayDate(cycle.endDate)}</strong>
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-[#B5CBB4] bg-[#F4ECE0] px-5 py-3 text-left sm:text-right">
              <p className="text-xs text-[#4C5B4E]">Classes This Month Cycle</p>
              <p className="text-3xl font-bold text-[#39563E]">
                {cycleSummary.presentCount} / {MONTHLY_CLASSES_PER_CLIENT}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Attendance Overview Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-3.5">
            <p className="text-xs text-[#4C5B4E]">Total Classes</p>
            <p className="mt-1 text-xl font-semibold text-[#39563E]">
              {MONTHLY_CLASSES_PER_CLIENT}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-xs text-[#4C5B4E]">Attended</p>
            <p className="mt-1 text-xl font-semibold text-[#3E5B44]">
              {cycleSummary.presentCount}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-xs text-[#4C5B4E]">Absent</p>
            <p className="mt-1 text-xl font-semibold text-[#853535]">
              {cycleSummary.absentCount}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-xs text-[#4C5B4E]">Remaining Classes</p>
            <p className="mt-1 text-xl font-semibold text-[#39563E]">
              {remainingClasses}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Calendar + Recent Sessions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <AttendanceCalendar
            items={calendarItems}
            initialMonthIso={todayIso}
            title="Monthly Attendance Calendar"
            description="Tap any highlighted day to see your class session and status"
          />
        </div>

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Sessions</CardTitle>
              <CardDescription>Your latest yoga classes</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/client/attendance">
                View All
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentSessions.length === 0 ? (
              <EmptyState
                title="No classes recorded yet"
                description="Your attendance sessions will appear here once classes are scheduled."
              />
            ) : (
              <div className="divide-y divide-[#D2C3A8]">
                {recentSessions.map((session) => {
                  const rec = attendanceBySession.get(session.id);
                  const status = resolveSessionDisplayStatus({
                    session,
                    isEligible: participantSet.has(session.id),
                    record: rec,
                  });
                  const savedNotes = rec?.notes ?? "";
                  const draftNote = remarkDrafts[session.id] ?? savedNotes;
                  const canEditRemark = status === "present" || status === "absent";
                  const isDirty = draftNote.trim() !== savedNotes.trim();

                  return (
                    <div key={session.id} className="space-y-2 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#39563E]">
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
                                ? "Write reason if absent..."
                                : "Add remark..."
                            }
                            aria-label={`Remarks for ${session.session_name} on ${session.session_date}`}
                            className="h-10 text-base sm:h-8 sm:text-xs"
                          />
                          <Button
                            size="sm"
                            variant={isDirty ? "default" : "outline"}
                            disabled={!isDirty || savingRemarkSessionId === session.id}
                            onClick={() => saveSessionRemark(session.id, draftNote)}
                            className="h-10 px-3 text-xs sm:h-8 sm:px-2.5 shrink-0"
                          >
                            {savingRemarkSessionId === session.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Save className="h-3 w-3" />
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
