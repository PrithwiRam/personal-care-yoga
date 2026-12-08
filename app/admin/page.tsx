"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  BarChart3,
  CalendarPlus,
  CheckCircle2,
  CheckSquare,
  Clock,
  History,
  Search,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { format, parseISO, subDays } from "date-fns";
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
} from "@/lib/attendance/calculations";
import {
  computeDurationHours,
  formatDisplayDate,
  formatDurationHoursLabel,
  formatShortDate,
  formatTimeDisplay,
  getSessionPeriodFromTime,
  getTodayIsoInTimezone,
} from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import {
  QuickClientAttendanceDialog,
  type DashboardClientRow,
} from "@/components/attendance/quick-client-attendance-dialog";
import { ErrorState, PageSkeleton, EmptyState } from "@/components/shared/state-views";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MONTHLY_CLASSES_PER_CLIENT,
  type AttendanceRecord,
  type Batch,
  type MembershipPeriod,
  type Profile,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";
import type { MonthlyTrendPoint } from "@/components/dashboard/admin-charts";

const MonthlyTrendChart = dynamic(
  () => import("@/components/dashboard/admin-charts").then((m) => m.MonthlyTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-80 w-full" /> },
);

const PresentAbsentDistributionChart = dynamic(
  () =>
    import("@/components/dashboard/admin-charts").then(
      (m) => m.PresentAbsentDistributionChart,
    ),
  { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> },
);

interface DashboardCachePayload {
  clients: Profile[];
  batches: Batch[];
  periods: MembershipPeriod[];
  sessions: YogaSession[];
  participants: SessionParticipant[];
  attendance: AttendanceRecord[];
}

const DASHBOARD_CACHE_KEY = "admin-dashboard";

export default function AdminDashboardPage() {
  const { studioSettings, publicStudio } = useAuth();
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);

  const [initialCache] = useState<DashboardCachePayload | null>(() =>
    getCachedData<DashboardCachePayload>(DASHBOARD_CACHE_KEY),
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState<string | null>(null);
  const [clients, setClients] = useState<Profile[]>(() => initialCache?.clients ?? []);
  const [batches, setBatches] = useState<Batch[]>(() => initialCache?.batches ?? []);
  const [periods, setPeriods] = useState<MembershipPeriod[]>(
    () => initialCache?.periods ?? [],
  );
  const [sessions, setSessions] = useState<YogaSession[]>(
    () => initialCache?.sessions ?? [],
  );
  const [participants, setParticipants] = useState<SessionParticipant[]>(
    () => initialCache?.participants ?? [],
  );
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(
    () => initialCache?.attendance ?? [],
  );
  const [selectedTodaySessionId, setSelectedTodaySessionId] = useState<string>("");
  const [clientSearch, setClientSearch] = useState("");
  const [quickClient, setQuickClient] = useState<DashboardClientRow | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadDashboard = useCallback(() => {
    invalidateStudioCache();
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchDashboard() {
      try {
        const supabase = getSupabaseBrowserClient();
        const sixMonthsAgo = format(subDays(parseISO(todayIso), 180), "yyyy-MM-dd");

        const [clientsRes, sessionsRes, batchesRes, periodsRes] = await Promise.all([
          supabase
            .from("profiles")
            .select("*")
            .eq("role", "client")
            .order("full_name", { ascending: true }),
          supabase
            .from("sessions")
            .select("*")
            .gte("session_date", sixMonthsAgo)
            .order("session_date", { ascending: false })
            .order("start_time", { ascending: true }),
          supabase.from("batches").select("*"),
          supabase
            .from("membership_periods")
            .select("*")
            .order("start_date", { ascending: false }),
        ]);

        if (clientsRes.error) throw clientsRes.error;
        if (sessionsRes.error) throw sessionsRes.error;
        if (batchesRes.error) throw batchesRes.error;
        if (periodsRes.error) throw periodsRes.error;

        const loadedClients = (clientsRes.data ?? []) as Profile[];
        const loadedSessions = (sessionsRes.data ?? []) as YogaSession[];

        const sessionIds = loadedSessions.map((s) => s.id);
        let loadedParticipants: SessionParticipant[] = [];
        let loadedAttendance: AttendanceRecord[] = [];
        if (sessionIds.length > 0) {
          const [partRes, attRes] = await Promise.all([
            supabase.from("session_participants").select("*").in("session_id", sessionIds),
            supabase.from("attendance").select("*").in("session_id", sessionIds),
          ]);
          if (partRes.error) throw partRes.error;
          if (attRes.error) throw attRes.error;
          loadedParticipants = (partRes.data ?? []) as SessionParticipant[];
          loadedAttendance = (attRes.data ?? []) as AttendanceRecord[];
        }

        if (!active) return;

        const payload: DashboardCachePayload = {
          clients: loadedClients,
          batches: (batchesRes.data ?? []) as Batch[],
          periods: (periodsRes.data ?? []) as MembershipPeriod[],
          sessions: loadedSessions,
          participants: loadedParticipants,
          attendance: loadedAttendance,
        };
        setClients(payload.clients);
        setBatches(payload.batches);
        setPeriods(payload.periods);
        setSessions(payload.sessions);
        setParticipants(payload.participants);
        setAttendance(payload.attendance);
        setCachedData(DASHBOARD_CACHE_KEY, payload);

        const todaySessions = loadedSessions.filter(
          (s) => s.session_date === todayIso && s.status !== "cancelled",
        );
        if (todaySessions.length > 0) {
          setSelectedTodaySessionId((prev) =>
            todaySessions.some((s) => s.id === prev) ? prev : todaySessions[0].id,
          );
        } else {
          setSelectedTodaySessionId("");
        }
      } catch (err) {
        if (!active) return;
        if (!getCachedData<DashboardCachePayload>(DASHBOARD_CACHE_KEY)) {
          setError(toHumanErrorMessage(err, "Unable to load studio dashboard data."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchDashboard();
    return () => {
      active = false;
    };
  }, [todayIso, refreshTick]);

  const totalClients = clients.length;
  const activeClients = useMemo(
    () => clients.filter((c) => c.is_active).length,
    [clients],
  );
  const inactiveClients = totalClients - activeClients;

  const todaySessions = useMemo(
    () =>
      sessions.filter(
        (s) => s.session_date === todayIso && s.status !== "cancelled",
      ),
    [sessions, todayIso],
  );

  const selectedTodaySession = useMemo(
    () => todaySessions.find((s) => s.id === selectedTodaySessionId) ?? todaySessions[0] ?? null,
    [todaySessions, selectedTodaySessionId],
  );

  const selectedTodayStats = useMemo(() => {
    if (!selectedTodaySession) {
      return { eligible: 0, present: 0, absent: 0, unmarked: 0 };
    }
    const eligibleSet = new Set(
      participants
        .filter((p) => p.session_id === selectedTodaySession.id)
        .map((p) => p.client_id),
    );
    const sessionAtt = attendance.filter(
      (a) => a.session_id === selectedTodaySession.id && eligibleSet.has(a.client_id),
    );
    const present = sessionAtt.filter((a) => a.status === "present").length;
    const absent = sessionAtt.filter((a) => a.status === "absent").length;
    const unmarked = Math.max(0, eligibleSet.size - present - absent);
    return { eligible: eligibleSet.size, present, absent, unmarked };
  }, [selectedTodaySession, participants, attendance]);

  const currentMonthPrefix = todayIso.slice(0, 7);

  const monthlyTrend = useMemo<MonthlyTrendPoint[]>(() => {
    const completed = sessions.filter(
      (s) => s.status === "completed" && s.session_date <= todayIso,
    );
    const byMonth = new Map<
      string,
      { present: number; absent: number; sessions: number }
    >();

    for (const s of completed) {
      const ym = s.session_date.slice(0, 7);
      const bucket = byMonth.get(ym) ?? { present: 0, absent: 0, sessions: 0 };
      const att = attendance.filter((a) => a.session_id === s.id);
      if (att.length > 0) {
        bucket.sessions += 1;
        for (const a of att) {
          if (a.status === "present") bucket.present += 1;
          if (a.status === "absent") bucket.absent += 1;
        }
        byMonth.set(ym, bucket);
      }
    }

    return Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([ym, stats]) => {
        const marked = stats.present + stats.absent;
        return {
          month: format(parseISO(`${ym}-01`), "MMM yy"),
          rate: marked === 0 ? 0 : Math.round((stats.present / marked) * 100),
          markedSessions: stats.sessions,
        };
      });
  }, [sessions, attendance, todayIso]);

  const monthlyDistribution = useMemo(() => {
    const completedThisMonth = sessions.filter(
      (s) =>
        s.status === "completed" &&
        s.session_date.startsWith(currentMonthPrefix) &&
        s.session_date <= todayIso,
    );
    const sessionIds = new Set(completedThisMonth.map((s) => s.id));
    const eligibleTotal = participants.filter((p) => sessionIds.has(p.session_id)).length;
    const monthAtt = attendance.filter((a) => sessionIds.has(a.session_id));
    const present = monthAtt.filter((a) => a.status === "present").length;
    const absent = monthAtt.filter((a) => a.status === "absent").length;
    const unmarked = Math.max(0, eligibleTotal - present - absent);
    return { present, absent, unmarked };
  }, [sessions, participants, attendance, currentMonthPrefix, todayIso]);

  const recentSessions = useMemo(() => sessions.slice(0, 6), [sessions]);

  const dashboardClients = useMemo<DashboardClientRow[]>(() => {
    const batchMap = new Map(batches.map((b) => [b.id, b.name]));

    return clients.map((client) => {
      const clientPeriods = periods.filter((p) => p.client_id === client.id);
      const activePeriod =
        clientPeriods.find((p) => p.end_date === null) ?? clientPeriods[0];
      const batchName = activePeriod?.batch_id
        ? (batchMap.get(activePeriod.batch_id) ?? null)
        : null;

      const cycle = getClientMonthlyCycle({
        joiningDate: client.joining_date,
        cycleStartDate: client.cycle_start_date,
        cycleEndDate: client.cycle_end_date,
      });

      const monthlySummary = calculateClientAttendanceSummary({
        clientId: client.id,
        joiningDate: client.joining_date,
        todayIso,
        sessions,
        participants,
        attendance,
        startDate: cycle.startDate,
        endDate: cycle.endDate,
      });

      let todayStatus: DashboardClientRow["todayStatus"] = "none";
      if (selectedTodaySession) {
        const isEligible = participants.some(
          (p) => p.session_id === selectedTodaySession.id && p.client_id === client.id,
        );
        if (isEligible) {
          const rec = attendance.find(
            (a) => a.session_id === selectedTodaySession.id && a.client_id === client.id,
          );
          todayStatus = rec ? rec.status : "unmarked";
        }
      }

      return {
        ...client,
        batchName,
        monthlySummary,
        cycleStartDate: cycle.startDate,
        cycleEndDate: cycle.endDate,
        totalClasses: cycle.totalClasses,
        todayStatus,
        todaySessionId: selectedTodaySession?.id ?? null,
      };
    });
  }, [clients, batches, periods, sessions, participants, attendance, todayIso, selectedTodaySession]);

  const filteredDashboardClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return dashboardClients;
    return dashboardClients.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        (c.membership_id ?? "").toLowerCase().includes(q) ||
        (c.phone ?? "").toLowerCase().includes(q),
    );
  }, [dashboardClients, clientSearch]);

  if (loading) {
    return <PageSkeleton />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadDashboard} />;
  }

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Studio Dashboard
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Overview of members, daily attendance, and recent sessions
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild size="touch">
            <Link href="/admin/attendance">
              <CheckSquare className="h-4 w-4" />
              Mark Today&apos;s Attendance
            </Link>
          </Button>
          <Button asChild variant="sage" size="touch">
            <Link href="/admin/clients?new=1">
              <UserPlus className="h-4 w-4" />
              Add Client
            </Link>
          </Button>
        </div>
      </div>

      {/* Quick Actions Bar */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Button asChild variant="outline" className="justify-start h-auto py-3">
          <Link href="/admin/clients">
            <Users className="h-4 w-4 text-[#39563E]" />
            <span>All Clients</span>
          </Link>
        </Button>
        <Button asChild variant="outline" className="justify-start h-auto py-3">
          <Link href="/admin/sessions?new=1">
            <CalendarPlus className="h-4 w-4 text-[#39563E]" />
            <span>Create Session</span>
          </Link>
        </Button>
        <Button asChild variant="outline" className="justify-start h-auto py-3">
          <Link href="/admin/attendance">
            <History className="h-4 w-4 text-[#39563E]" />
            <span>Attendance History</span>
          </Link>
        </Button>
        <Button asChild variant="outline" className="justify-start h-auto py-3">
          <Link href="/admin/reports">
            <BarChart3 className="h-4 w-4 text-[#39563E]" />
            <span>Monthly Report</span>
          </Link>
        </Button>
      </div>

      {/* Client & Monthly Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-[#4C5B4E]">
              <span className="text-xs font-medium">Total Clients</span>
              <Users className="h-4 w-4 text-[#739476]" />
            </div>
            <p className="mt-2 text-2xl font-semibold text-[#39563E]">{totalClients}</p>
            <p className="mt-1 text-xs text-[#4C5B4E]">Registered members</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-[#4C5B4E]">
              <span className="text-xs font-medium">Active Clients</span>
              <UserCheck className="h-4 w-4 text-[#739476]" />
            </div>
            <p className="mt-2 text-2xl font-semibold text-[#39563E]">{activeClients}</p>
            <p className="mt-1 text-xs text-[#4C5B4E]">Eligible for classes</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-[#4C5B4E]">
              <span className="text-xs font-medium">Inactive Clients</span>
              <UserX className="h-4 w-4 text-[#7E887E]" />
            </div>
            <p className="mt-2 text-2xl font-semibold text-[#263328]">{inactiveClients}</p>
            <p className="mt-1 text-xs text-[#4C5B4E]">Paused or archived</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-[#4C5B4E]">
              <span className="text-xs font-medium">Total Classes / Client</span>
              <CheckCircle2 className="h-4 w-4 text-[#739476]" />
            </div>
            <p className="mt-2 text-2xl font-semibold text-[#39563E]">
              {MONTHLY_CLASSES_PER_CLIENT}
            </p>
            <p className="mt-1 text-xs text-[#4C5B4E]">Monthly classes per client</p>
          </CardContent>
        </Card>
      </div>

      {/* Studio Clients Roster (Tap any client for short details & attendance) */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Studio Clients ({clients.length})</CardTitle>
            <CardDescription>
              Tap any client to view short details or mark Morning / Evening attendance
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E887E]" />
            <Input
              aria-label="Search dashboard clients"
              placeholder="Search client..."
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              className="h-9 pl-9 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent>
          {filteredDashboardClients.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={
                clients.length === 0
                  ? "No clients added yet"
                  : "No clients match your search"
              }
              description={
                clients.length === 0
                  ? "Use the Add Client button at the top to add your studio members so they appear here for instant attendance marking."
                  : "Try clearing the search box."
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredDashboardClients.map((client) => (
                <div
                  key={client.id}
                  className="flex flex-col justify-between gap-2.5 rounded-[18px] border border-[#C6B59A] bg-[#EAE0CD]/85 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] transition-all duration-150 hover:border-[#6E9071] hover:bg-[#D1E0CE]/55"
                >
                  <button
                    type="button"
                    onClick={() => setQuickClient(client)}
                    className="text-left space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#39563E] truncate">
                        {client.full_name}
                      </span>
                      <span className="rounded bg-[#DFD3BA] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#39563E] shrink-0">
                        {client.membership_id}
                      </span>
                    </div>
                    <p className="text-xs text-[#4C5B4E] truncate">
                      {client.batchName ?? "General"}
                      {client.phone ? ` · ${client.phone}` : ""}
                      {client.monthly_fee !== null && client.monthly_fee !== undefined
                        ? ` · Fee ₹${client.monthly_fee}`
                        : ""}
                    </p>
                    <p className="text-[11px] text-[#4C5B4E]">
                      Cycle: {formatShortDate(client.cycleStartDate)} –{" "}
                      {formatShortDate(client.cycleEndDate)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                      <Badge variant={client.is_active ? "active" : "inactive"}>
                        {client.is_active ? "Active" : "Inactive"}
                      </Badge>
                      <span className="text-[#4C5B4E]">
                        Classes:{" "}
                        <strong className="text-[#39563E]">
                          {client.monthlySummary.presentCount} / {client.totalClasses}
                        </strong>
                      </span>
                      {client.todayStatus === "present" && (
                        <Badge variant="present">Today: P</Badge>
                      )}
                      {client.todayStatus === "absent" && (
                        <Badge variant="absent">Today: A</Badge>
                      )}
                    </div>
                  </button>

                  <Button
                    size="sm"
                    variant="sage"
                    className="w-full"
                    onClick={() => setQuickClient(client)}
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    Add Attendance
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Today's Session Attendance Focus */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Today&apos;s Session Attendance</CardTitle>
            <CardDescription>
              {todaySessions.length === 0
                ? "No active sessions scheduled for today yet."
                : `${todaySessions.length} active session${todaySessions.length > 1 ? "s" : ""} today (${formatDisplayDate(todayIso)})`}
            </CardDescription>
          </div>
          {todaySessions.length > 1 && (
            <div className="w-full sm:w-64">
              <Select
                aria-label="Select today's session"
                value={selectedTodaySession?.id ?? ""}
                onChange={(e) => setSelectedTodaySessionId(e.target.value)}
              >
                {todaySessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.session_name}
                    {session.start_time ? ` (${formatTimeDisplay(session.start_time)})` : ""}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {!selectedTodaySession ? (
            <EmptyState
              title="No session scheduled for today"
              description="Create today's yoga session or start marking attendance directly — today's session will be created automatically."
              action={
                <Button asChild>
                  <Link href="/admin/attendance">Mark Today&apos;s Attendance</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#E6DAC4] p-3 border border-[#D2C3A8]">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#39563E]">
                    {selectedTodaySession.session_name}
                  </span>
                  <Badge variant={selectedTodaySession.status}>
                    {selectedTodaySession.status}
                  </Badge>
                </div>
                <div className="flex items-center gap-3 text-xs text-[#4C5B4E]">
                  {selectedTodaySession.start_time && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {getSessionPeriodFromTime(selectedTodaySession.start_time) === "AM"
                        ? "Morning (AM)"
                        : "Evening (PM)"}{" "}
                      · {formatTimeDisplay(selectedTodaySession.start_time)}
                      {selectedTodaySession.end_time
                        ? ` – ${formatTimeDisplay(selectedTodaySession.end_time)}`
                        : ""}
                      {(() => {
                        const dur = computeDurationHours(
                          selectedTodaySession.start_time,
                          selectedTodaySession.end_time,
                        );
                        return dur ? ` (${formatDurationHoursLabel(dur)})` : "";
                      })()}
                    </span>
                  )}
                  <Link
                    href={`/admin/attendance?sessionId=${selectedTodaySession.id}&date=${selectedTodaySession.session_date}`}
                    className="font-medium text-[#39563E] underline-offset-4 hover:underline"
                  >
                    Open Attendance Sheet
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#D2C3A8] bg-[#F4ECE0] p-3">
                  <p className="text-xs text-[#4C5B4E]">Eligible Today</p>
                  <p className="mt-1 text-xl font-semibold text-[#39563E]">
                    {selectedTodayStats.eligible}
                  </p>
                </div>
                <div className="rounded-xl border border-[#B5CBB4] bg-[#D1E0CE]/50 p-3">
                  <p className="text-xs text-[#39563E]">Present</p>
                  <p className="mt-1 text-xl font-semibold text-[#3E5B44]">
                    {selectedTodayStats.present}
                  </p>
                </div>
                <div className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6]/60 p-3">
                  <p className="text-xs text-[#853535]">Absent</p>
                  <p className="mt-1 text-xl font-semibold text-[#853535]">
                    {selectedTodayStats.absent}
                  </p>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <MonthlyTrendChart data={monthlyTrend} />
        <PresentAbsentDistributionChart
          present={
            selectedTodaySession
              ? selectedTodayStats.present
              : monthlyDistribution.present
          }
          absent={
            selectedTodaySession
              ? selectedTodayStats.absent
              : monthlyDistribution.absent
          }
          subtitle={
            selectedTodaySession
              ? `Selected today's session: ${selectedTodaySession.session_name}`
              : "Completed sessions this month"
          }
        />
      </div>

      <div>

        {/* Recent Sessions */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Sessions</CardTitle>
              <CardDescription>Latest scheduled and completed classes</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/sessions">View all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentSessions.length === 0 ? (
              <EmptyState
                title="No sessions created yet"
                description="Create your first yoga session to begin recording attendance."
                action={
                  <Button asChild size="sm">
                    <Link href="/admin/sessions?new=1">Create Session</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-[#D2C3A8]">
                {recentSessions.map((session) => {
                  const eligibleCount = participants.filter(
                    (p) => p.session_id === session.id,
                  ).length;
                  const presentCount = attendance.filter(
                    (a) => a.session_id === session.id && a.status === "present",
                  ).length;

                  return (
                    <Link
                      key={session.id}
                      href={`/admin/attendance?sessionId=${session.id}&date=${session.session_date}`}
                      className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-[#E6DAC4] rounded-lg px-2 -mx-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#39563E]">
                          {session.session_name}
                        </p>
                        <p className="text-xs text-[#4C5B4E]">
                          {formatDisplayDate(session.session_date)}
                          {session.start_time ? ` · ${formatTimeDisplay(session.start_time)}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-[#4C5B4E]">
                          {presentCount}/{eligibleCount} present
                        </span>
                        <Badge variant={session.status}>{session.status}</Badge>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <QuickClientAttendanceDialog
        key={quickClient?.id ?? "none"}
        client={quickClient}
        open={!!quickClient}
        onOpenChange={(open) => !open && setQuickClient(null)}
        todayIso={todayIso}
        timezone={timezone}
        existingDateSessions={todaySessions}
        onSaved={loadDashboard}
      />
    </div>
  );
}
