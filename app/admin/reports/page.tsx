"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, Printer, Save } from "lucide-react";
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
  toRegisterSymbol,
} from "@/lib/attendance/calculations";
import { buildCsvContent, downloadCsvFile } from "@/lib/reports/csv";
import {
  formatDisplayDate,
  formatShortDate,
  formatTimeDisplay,
  getMonthRange,
  getTodayIsoInTimezone,
} from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { cn } from "@/lib/utils/cn";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  MONTHLY_CLASSES_PER_CLIENT,
  type AttendanceRecord,
  type Batch,
  type MembershipPeriod,
  type Profile,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";

type ReportTab = "daily" | "monthly" | "register";

interface ReportsCachePayload {
  clients: Profile[];
  batches: Batch[];
  periods: MembershipPeriod[];
  sessions: YogaSession[];
  participants: SessionParticipant[];
  attendance: AttendanceRecord[];
}

const REPORTS_CACHE_KEY = "admin-reports";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export default function AdminReportsPage() {
  const { studioSettings, publicStudio } = useAuth();
  const studioName = studioSettings?.studio_name || publicStudio.studio_name;
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);
  const [todayYear, todayMonth] = todayIso.split("-").map(Number);

  const [initialCache] = useState<ReportsCachePayload | null>(() =>
    getCachedData<ReportsCachePayload>(REPORTS_CACHE_KEY),
  );
  const [activeTab, setActiveTab] = useState<ReportTab>("monthly");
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

  // Daily filters
  const [dailyDate, setDailyDate] = useState(todayIso);
  const [dailySessionId, setDailySessionId] = useState("");

  // Monthly / Register filters
  const [selectedMonth, setSelectedMonth] = useState(todayMonth - 1);
  const [selectedYear, setSelectedYear] = useState(todayYear);
  const [selectedClientId, setSelectedClientId] = useState("all");
  const [selectedBatchId, setSelectedBatchId] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [refreshTick, setRefreshTick] = useState(0);
  const [reportDrafts, setReportDrafts] = useState<
    Record<string, { status: "present" | "absent" | "unmarked"; notes: string }>
  >({});
  const [savingRowKey, setSavingRowKey] = useState<string | null>(null);

  const loadReportData = useCallback(() => {
    invalidateStudioCache();
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchReportData() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [clientsRes, batchesRes, periodsRes, sessionsRes, partRes, attRes] =
          await Promise.all([
            supabase
              .from("profiles")
              .select("*")
              .eq("role", "client")
              .order("full_name", { ascending: true }),
            supabase.from("batches").select("*").order("name", { ascending: true }),
            supabase.from("membership_periods").select("*"),
            supabase
              .from("sessions")
              .select("*")
              .order("session_date", { ascending: true })
              .order("start_time", { ascending: true }),
            supabase.from("session_participants").select("*"),
            supabase.from("attendance").select("*"),
          ]);

        if (clientsRes.error) throw clientsRes.error;
        if (batchesRes.error) throw batchesRes.error;
        if (periodsRes.error) throw periodsRes.error;
        if (sessionsRes.error) throw sessionsRes.error;
        if (partRes.error) throw partRes.error;
        if (attRes.error) throw attRes.error;

        if (!active) return;
        const payload: ReportsCachePayload = {
          clients: (clientsRes.data ?? []) as Profile[],
          batches: (batchesRes.data ?? []) as Batch[],
          periods: (periodsRes.data ?? []) as MembershipPeriod[],
          sessions: (sessionsRes.data ?? []) as YogaSession[],
          participants: (partRes.data ?? []) as SessionParticipant[],
          attendance: (attRes.data ?? []) as AttendanceRecord[],
        };
        setClients(payload.clients);
        setBatches(payload.batches);
        setPeriods(payload.periods);
        setSessions(payload.sessions);
        setParticipants(payload.participants);
        setAttendance(payload.attendance);
        setCachedData(REPORTS_CACHE_KEY, payload);
      } catch (err) {
        if (!active) return;
        if (!getCachedData<ReportsCachePayload>(REPORTS_CACHE_KEY)) {
          setError(toHumanErrorMessage(err, "Unable to load attendance reports."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchReportData();
    return () => {
      active = false;
    };
  }, [refreshTick]);

  // Helper maps
  const periodsByClient = useMemo(() => {
    const map = new Map<string, MembershipPeriod[]>();
    for (const p of periods) {
      const arr = map.get(p.client_id) ?? [];
      arr.push(p);
      map.set(p.client_id, arr);
    }
    return map;
  }, [periods]);

  const currentBatchByClient = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const c of clients) {
      const list = (periodsByClient.get(c.id) ?? []).sort((a, b) =>
        b.start_date.localeCompare(a.start_date),
      );
      const open = list.find((p) => p.end_date === null) ?? list[0];
      map.set(c.id, open?.batch_id ?? null);
    }
    return map;
  }, [clients, periodsByClient]);

  // Daily report logic
  const sessionsOnDailyDate = useMemo(
    () => sessions.filter((s) => s.session_date === dailyDate),
    [sessions, dailyDate],
  );

  const effectiveDailySessionId = useMemo(() => {
    if (sessionsOnDailyDate.some((s) => s.id === dailySessionId)) {
      return dailySessionId;
    }
    return sessionsOnDailyDate[0]?.id ?? "";
  }, [sessionsOnDailyDate, dailySessionId]);

  const selectedDailySession = useMemo(
    () => sessionsOnDailyDate.find((s) => s.id === effectiveDailySessionId) ?? null,
    [sessionsOnDailyDate, effectiveDailySessionId],
  );

  const dailyReportRows = useMemo(() => {
    if (!selectedDailySession) return [];
    const eligibleIds = new Set(
      participants
        .filter((p) => p.session_id === selectedDailySession.id)
        .map((p) => p.client_id),
    );
    const attByClient = new Map(
      attendance
        .filter((a) => a.session_id === selectedDailySession.id)
        .map((a) => [a.client_id, a]),
    );
    return clients
      .filter((c) => eligibleIds.has(c.id))
      .map((c) => {
        const rec = attByClient.get(c.id);
        return {
          client: c,
          status: resolveSessionDisplayStatus({
            session: selectedDailySession,
            isEligible: true,
            record: rec,
          }),
          notes: rec?.notes ?? "",
        };
      });
  }, [selectedDailySession, participants, attendance, clients]);

  const dailySummary = useMemo(() => {
    const totalEligible = dailyReportRows.length;
    const present = dailyReportRows.filter((r) => r.status === "present").length;
    const absent = dailyReportRows.filter((r) => r.status === "absent").length;
    return { totalEligible, present, absent };
  }, [dailyReportRows]);

  // Monthly / Register filtered clients & range
  const { start: monthStart, end: monthEnd } = useMemo(
    () => getMonthRange(selectedYear, selectedMonth),
    [selectedYear, selectedMonth],
  );

  const filteredReportClients = useMemo(() => {
    return clients.filter((c) => {
      if (selectedClientId !== "all" && c.id !== selectedClientId) return false;
      if (statusFilter === "active" && !c.is_active) return false;
      if (statusFilter === "inactive" && c.is_active) return false;
      if (selectedBatchId !== "all") {
        const batchId = currentBatchByClient.get(c.id) ?? null;
        if (selectedBatchId === "none" && batchId !== null) return false;
        if (selectedBatchId !== "none" && batchId !== selectedBatchId) return false;
      }
      return true;
    });
  }, [clients, selectedClientId, statusFilter, selectedBatchId, currentBatchByClient]);

  const batchNameMap = useMemo(
    () => new Map(batches.map((b) => [b.id, b.name])),
    [batches],
  );

  const monthlyClientRows = useMemo(() => {
    return filteredReportClients.map((client) => {
      const cycle = getClientMonthlyCycle({
        joiningDate: client.joining_date,
        cycleStartDate: client.cycle_start_date,
        cycleEndDate: client.cycle_end_date,
      });
      const bid = currentBatchByClient.get(client.id) ?? null;
      const sessionTiming = bid ? (batchNameMap.get(bid) ?? "General") : "General";
      const summary = calculateClientAttendanceSummary({
        clientId: client.id,
        joiningDate: client.joining_date,
        todayIso,
        sessions,
        participants,
        attendance,
        startDate: monthStart,
        endDate: monthEnd,
      });
      return { client, cycle, sessionTiming, summary };
    });
  }, [
    filteredReportClients,
    currentBatchByClient,
    batchNameMap,
    todayIso,
    sessions,
    participants,
    attendance,
    monthStart,
    monthEnd,
  ]);

  const monthlyStudioOverview = useMemo(() => {
    let eligible = 0;
    let present = 0;
    let absent = 0;
    for (const row of monthlyClientRows) {
      eligible += row.summary.eligibleCompletedSessions;
      present += row.summary.presentCount;
      absent += row.summary.absentCount;
    }
    const completedSessionsInMonth = sessions.filter(
      (s) =>
        s.status === "completed" &&
        s.session_date >= monthStart &&
        s.session_date <= monthEnd &&
        s.session_date <= todayIso,
    ).length;

    return {
      eligible,
      present,
      absent,
      completedSessionsInMonth,
    };
  }, [monthlyClientRows, sessions, monthStart, monthEnd, todayIso]);

  // Register sessions in selected month
  const registerSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (s.session_date < monthStart || s.session_date > monthEnd) return false;
      if (
        selectedBatchId !== "all" &&
        selectedBatchId !== "none" &&
        s.batch_id !== null &&
        s.batch_id !== selectedBatchId
      ) {
        return false;
      }
      return true;
    });
  }, [sessions, monthStart, monthEnd, selectedBatchId]);

  const participantSet = useMemo(() => {
    const set = new Set<string>();
    for (const p of participants) {
      set.add(`${p.session_id}:${p.client_id}`);
    }
    return set;
  }, [participants]);

  const attendanceLookup = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const a of attendance) {
      map.set(`${a.session_id}:${a.client_id}`, a);
    }
    return map;
  }, [attendance]);

  const monthlySessionReportRows = useMemo(() => {
    const rows: Array<{
      key: string;
      session: YogaSession;
      client: Profile;
      savedStatus: "present" | "absent" | "unmarked";
      savedNotes: string;
    }> = [];

    for (const session of registerSessions) {
      if (session.status === "cancelled" || session.session_date > todayIso) continue;
      for (const client of filteredReportClients) {
        if (!participantSet.has(`${session.id}:${client.id}`)) continue;
        const rec = attendanceLookup.get(`${session.id}:${client.id}`);
        rows.push({
          key: `${session.id}:${client.id}`,
          session,
          client,
          savedStatus: rec?.status ?? "unmarked",
          savedNotes: rec?.notes ?? "",
        });
      }
    }

    return rows.sort((a, b) => {
      const dateCmp = b.session.session_date.localeCompare(a.session.session_date);
      if (dateCmp !== 0) return dateCmp;
      return a.client.full_name.localeCompare(b.client.full_name);
    });
  }, [registerSessions, filteredReportClients, participantSet, attendanceLookup, todayIso]);

  function getReportRowDraft(
    key: string,
    savedStatus: "present" | "absent" | "unmarked",
    savedNotes: string,
  ) {
    return reportDrafts[key] ?? { status: savedStatus, notes: savedNotes };
  }

  function updateReportRowDraft(
    key: string,
    patch: Partial<{ status: "present" | "absent" | "unmarked"; notes: string }>,
    fallback: { status: "present" | "absent" | "unmarked"; notes: string },
  ) {
    setReportDrafts((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] ?? fallback),
        ...patch,
      },
    }));
  }

  async function saveMonthlySessionRow(
    key: string,
    sessionId: string,
    clientId: string,
    draft: { status: "present" | "absent" | "unmarked"; notes: string },
  ) {
    if (savingRowKey) return;
    setSavingRowKey(key);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("save_session_attendance", {
        p_session_id: sessionId,
        p_entries: [
          {
            client_id: clientId,
            status: draft.status,
            notes: draft.notes.trim() || null,
          },
        ],
        p_finalize: false,
      });
      if (rpcErr) throw rpcErr;

      toast.success("Monthly session report entry saved.");
      setReportDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      loadReportData();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save monthly session entry."));
    } finally {
      setSavingRowKey(null);
    }
  }

  // Exports
  function exportDailyCsv() {
    if (!selectedDailySession) return;
    const headers = [
      "Date",
      "Session",
      "Membership ID",
      "Client Name",
      "Attendance Status",
      "Remarks",
    ];
    const rows = dailyReportRows.map((r) => [
      selectedDailySession.session_date,
      selectedDailySession.session_name,
      r.client.membership_id ?? "",
      r.client.full_name,
      r.status === "unmarked" ? "—" : r.status.toUpperCase(),
      r.notes,
    ]);
    downloadCsvFile(
      `daily-attendance-${selectedDailySession.session_date}-${selectedDailySession.session_name}.csv`,
      buildCsvContent(headers, rows),
    );
    toast.success("Daily report CSV downloaded.");
  }

  function exportMonthlyCsv() {
    const headers = [
      "Month",
      "Membership ID",
      "Client Name",
      "Session Timing",
      "Start Date",
      "End Date",
      "Monthly Fee",
      "Total Classes",
      "Present",
      "Absent",
      "Status",
    ];
    const monthLabel = `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;
    const rows = monthlyClientRows.map(({ client, cycle, sessionTiming, summary }) => [
      monthLabel,
      client.membership_id ?? "",
      client.full_name,
      sessionTiming,
      cycle.startDate,
      cycle.endDate,
      client.monthly_fee ?? "",
      MONTHLY_CLASSES_PER_CLIENT,
      summary.presentCount,
      summary.absentCount,
      client.is_active ? "Active" : "Inactive",
    ]);
    downloadCsvFile(
      `monthly-report-${selectedYear}-${String(selectedMonth + 1).padStart(2, "0")}.csv`,
      buildCsvContent(headers, rows),
    );
    toast.success("Monthly report CSV downloaded.");
  }

  function exportMonthlySessionReportCsv() {
    const headers = [
      "Date",
      "Session",
      "Membership ID",
      "Client Name",
      "Present / Absent",
      "Remarks (Reason if Absent)",
    ];
    const rows = monthlySessionReportRows.map((r) => {
      const draft = getReportRowDraft(r.key, r.savedStatus, r.savedNotes);
      return [
        r.session.session_date,
        r.session.session_name,
        r.client.membership_id ?? "",
        r.client.full_name,
        draft.status === "unmarked" ? "—" : draft.status.toUpperCase(),
        draft.notes,
      ];
    });
    downloadCsvFile(
      `monthly-session-report-${selectedYear}-${String(selectedMonth + 1).padStart(2, "0")}.csv`,
      buildCsvContent(headers, rows),
    );
    toast.success("Monthly session report CSV downloaded.");
  }

  function exportRegisterCsv() {
    const headers = [
      "Membership ID",
      "Client Name",
      ...registerSessions.map((s) => `${s.session_date} (${s.session_name})`),
    ];
    const rows = filteredReportClients.map((client) => [
      client.membership_id ?? "",
      client.full_name,
      ...registerSessions.map((session) => {
        const isEligible = participantSet.has(`${session.id}:${client.id}`);
        const rec = attendanceLookup.get(`${session.id}:${client.id}`);
        const sym = toRegisterSymbol(
          resolveSessionDisplayStatus({ session, isEligible, record: rec }),
        );
        return sym === "U" ? "—" : sym;
      }),
    ]);
    downloadCsvFile(
      `attendance-register-${selectedYear}-${String(selectedMonth + 1).padStart(2, "0")}.csv`,
      buildCsvContent(headers, rows),
    );
    toast.success("Attendance register CSV downloaded.");
  }

  function exportAllRecordsCsv() {
    const clientMap = new Map(clients.map((c) => [c.id, c]));
    const sessionMap = new Map(sessions.map((s) => [s.id, s]));
    const headers = [
      "Session Date",
      "Session Name",
      "Session Status",
      "Membership ID",
      "Client Name",
      "Attendance Status",
      "Notes",
      "Marked At",
    ];
    const rows = attendance.map((rec) => {
      const s = sessionMap.get(rec.session_id);
      const c = clientMap.get(rec.client_id);
      return [
        s?.session_date ?? "",
        s?.session_name ?? "",
        s?.status ?? "",
        c?.membership_id ?? "",
        c?.full_name ?? "",
        rec.status.toUpperCase(),
        rec.notes ?? "",
        rec.marked_at,
      ];
    });
    downloadCsvFile(
      `complete-attendance-records-${todayIso}.csv`,
      buildCsvContent(headers, rows),
    );
    toast.success("Complete attendance records CSV downloaded.");
  }

  function exportAllClientsCsv() {
    const batchMap = new Map(batches.map((b) => [b.id, b.name]));
    const headers = [
      "Membership ID",
      "Full Name",
      "Email",
      "Phone",
      "Start Date",
      "End Date",
      "Monthly Fee",
      "Total Classes",
      "Session Timing",
      "Active Status",
    ];
    const rows = clients.map((c) => {
      const bid = currentBatchByClient.get(c.id);
      const cycle = getClientMonthlyCycle({
        joiningDate: c.joining_date,
        cycleStartDate: c.cycle_start_date,
        cycleEndDate: c.cycle_end_date,
      });
      return [
        c.membership_id ?? "",
        c.full_name,
        c.email,
        c.phone ?? "",
        cycle.startDate,
        cycle.endDate,
        c.monthly_fee ?? "",
        MONTHLY_CLASSES_PER_CLIENT,
        bid ? batchMap.get(bid) ?? "" : "",
        c.is_active ? "Active" : "Inactive",
      ];
    });
    downloadCsvFile(`all-clients-${todayIso}.csv`, buildCsvContent(headers, rows));
    toast.success("Complete client list CSV downloaded.");
  }

  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} onRetry={loadReportData} />;

  const years = Array.from({ length: 5 }, (_, i) => todayYear - 2 + i);

  return (
    <div className="space-y-6">
      {/* Header & Full Backup Exports */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Attendance Reports
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Daily summaries, monthly session reports, printable registers, and CSV backups
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={exportAllClientsCsv}>
            <Download className="h-4 w-4" />
            All Clients CSV
          </Button>
          <Button variant="outline" size="sm" onClick={exportAllRecordsCsv}>
            <Download className="h-4 w-4" />
            Complete Attendance CSV
          </Button>
          <Button variant="sage" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print View
          </Button>
        </div>
      </div>

      {/* Print header */}
      <div className="hidden print-only border-b pb-3 mb-4">
        <h2 className="text-xl font-bold">{studioName} — Attendance Report</h2>
        <p className="text-xs">Generated on {formatDisplayDate(todayIso)}</p>
      </div>

      {/* Report Mode Switcher */}
      <div className="no-print inline-flex flex-wrap gap-1 rounded-[16px] bg-[#DFD2BA] p-1">
        {(
          [
            { key: "monthly", label: "Monthly Report" },
            { key: "daily", label: "Daily Report" },
            { key: "register", label: "Attendance Register" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "rounded-[12px] px-3.5 py-2 text-xs sm:text-sm font-semibold transition-all duration-150 cursor-pointer",
              activeTab === tab.key
                ? "bg-[#557659] text-[#F8F2E6] shadow-[0_2px_6px_rgba(38,51,40,0.15)]"
                : "text-[#425244] hover:bg-[#F4ECE0]/60",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* DAILY REPORT */}
      {activeTab === "daily" && (
        <div className="space-y-4">
          <Card className="no-print">
            <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
              <div className="space-y-1">
                <Label htmlFor="daily-date">Date</Label>
                <Input
                  id="daily-date"
                  type="date"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="daily-session">Session</Label>
                <Select
                  id="daily-session"
                  value={effectiveDailySessionId}
                  onChange={(e) => setDailySessionId(e.target.value)}
                  disabled={sessionsOnDailyDate.length === 0}
                >
                  {sessionsOnDailyDate.length === 0 ? (
                    <option value="">No sessions on this date</option>
                  ) : (
                    sessionsOnDailyDate.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.session_name}
                        {s.start_time ? ` (${formatTimeDisplay(s.start_time)})` : ""} —{" "}
                        {s.status}
                      </option>
                    ))
                  )}
                </Select>
              </div>
              <Button
                variant="outline"
                disabled={!selectedDailySession}
                onClick={exportDailyCsv}
              >
                <Download className="h-4 w-4" />
                Download Daily CSV
              </Button>
            </CardContent>
          </Card>

          {!selectedDailySession ? (
            <EmptyState
              title="No session on selected date"
              description="Choose another date to view a daily session report."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card>
                  <CardContent className="p-3.5">
                    <p className="text-xs text-[#4C5B4E]">Eligible</p>
                    <p className="text-xl font-semibold text-[#39563E]">
                      {dailySummary.totalEligible}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-3.5">
                    <p className="text-xs text-[#4C5B4E]">Present</p>
                    <p className="text-xl font-semibold text-[#3E5B44]">
                      {dailySummary.present}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-3.5">
                    <p className="text-xs text-[#4C5B4E]">Absent</p>
                    <p className="text-xl font-semibold text-[#853535]">
                      {dailySummary.absent}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-3.5">
                    <p className="text-xs text-[#4C5B4E]">Total Classes / Client</p>
                    <p className="text-xl font-semibold text-[#39563E]">
                      {MONTHLY_CLASSES_PER_CLIENT}
                    </p>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>
                    {selectedDailySession.session_name} —{" "}
                    {formatDisplayDate(selectedDailySession.session_date)}
                  </CardTitle>
                  <CardDescription>
                    Status: {selectedDailySession.status.toUpperCase()}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-xs font-semibold uppercase text-[#4C5B4E]">
                        <tr>
                          <th className="px-3 py-2.5">ID</th>
                          <th className="px-3 py-2.5">Client Name</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D2C3A8]">
                        {dailyReportRows.map((row) => (
                          <tr key={row.client.id}>
                            <td className="px-3 py-2 font-mono text-xs">
                              {row.client.membership_id}
                            </td>
                            <td className="px-3 py-2 font-medium text-[#39563E]">
                              {row.client.full_name}
                            </td>
                            <td className="px-3 py-2">
                              {row.status === "present" ? (
                                <Badge variant="present">PRESENT</Badge>
                              ) : row.status === "absent" ? (
                                <Badge variant="absent">ABSENT</Badge>
                              ) : row.status === "cancelled" ? (
                                <Badge variant="cancelled">CANCELLED</Badge>
                              ) : (
                                <span className="text-xs text-[#4C5B4E]">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-xs text-[#4C5B4E]">
                              {row.notes || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* MONTHLY REPORT & REGISTER SHARED FILTERS */}
      {(activeTab === "monthly" || activeTab === "register") && (
        <Card className="no-print">
          <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 sm:items-end">
            <div className="space-y-1">
              <Label htmlFor="rep-month">Month</Label>
              <Select
                id="rep-month"
                value={String(selectedMonth)}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="rep-year">Year</Label>
              <Select
                id="rep-year"
                value={String(selectedYear)}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="rep-client">Client</Label>
              <Select
                id="rep-client"
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
              >
                <option value="all">All Clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} ({c.membership_id})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="rep-batch">Session Timing</Label>
              <Select
                id="rep-batch"
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
              >
                <option value="all">All Session Timings</option>
                <option value="none">General Sessions</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="rep-status">Status</Label>
              <Select
                id="rep-status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "all" | "active" | "inactive")
                }
              >
                <option value="all">All Members</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
              </Select>
            </div>

            <Button
              variant="outline"
              onClick={activeTab === "monthly" ? exportMonthlyCsv : exportRegisterCsv}
              disabled={filteredReportClients.length === 0}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </CardContent>
        </Card>
      )}

      {/* MONTHLY REPORT */}
      {activeTab === "monthly" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <CardContent className="p-3.5">
                <p className="text-xs text-[#4C5B4E]">Completed Sessions</p>
                <p className="text-xl font-semibold text-[#39563E]">
                  {monthlyStudioOverview.completedSessionsInMonth}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <p className="text-xs text-[#4C5B4E]">Total Present</p>
                <p className="text-xl font-semibold text-[#3E5B44]">
                  {monthlyStudioOverview.present}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <p className="text-xs text-[#4C5B4E]">Total Absent</p>
                <p className="text-xl font-semibold text-[#853535]">
                  {monthlyStudioOverview.absent}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <p className="text-xs text-[#4C5B4E]">Total Classes / Client</p>
                <p className="text-xl font-semibold text-[#39563E]">
                  {MONTHLY_CLASSES_PER_CLIENT}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                Monthly Summary — {MONTH_NAMES[selectedMonth]} {selectedYear}
              </CardTitle>
              <CardDescription>
                {MONTHLY_CLASSES_PER_CLIENT} total classes per client monthly cycle (join date to same date next month).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {monthlyClientRows.length === 0 ? (
                <EmptyState
                  title="No matching clients"
                  description="Adjust your filters to display monthly attendance data."
                />
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="space-y-3 md:hidden">
                    {monthlyClientRows.map(({ client, cycle, sessionTiming, summary }) => (
                      <div
                        key={client.id}
                        className="rounded-2xl border border-[#C8B89D] bg-[#EAE0CD]/75 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#39563E]">{client.full_name}</p>
                            <p className="font-mono text-xs text-[#4C5B4E]">
                              {client.membership_id} · {sessionTiming}
                            </p>
                          </div>
                          <span className="text-sm font-semibold text-[#39563E]">
                            {summary.presentCount} / {MONTHLY_CLASSES_PER_CLIENT}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 border-t border-[#D2C3A8] pt-2 text-xs">
                          <div>
                            <span className="block text-[#4C5B4E]">Start – End</span>
                            <span className="font-medium text-[#263328]">
                              {formatShortDate(cycle.startDate)} – {formatShortDate(cycle.endDate)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[#4C5B4E]">Fee</span>
                            <span className="font-medium text-[#263328]">
                              {client.monthly_fee !== null && client.monthly_fee !== undefined
                                ? `₹${client.monthly_fee}`
                                : "—"}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[#4C5B4E]">Absent</span>
                            <span className="font-semibold text-[#853535]">
                              {summary.absentCount}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-xs font-semibold uppercase text-[#4C5B4E]">
                        <tr>
                          <th className="px-3 py-2.5">ID</th>
                          <th className="px-3 py-2.5">Client Name</th>
                          <th className="px-3 py-2.5">Session Timing</th>
                          <th className="px-3 py-2.5">Start Date</th>
                          <th className="px-3 py-2.5">End Date</th>
                          <th className="px-3 py-2.5">Fee</th>
                          <th className="px-3 py-2.5">Total Classes</th>
                          <th className="px-3 py-2.5">Present</th>
                          <th className="px-3 py-2.5">Absent</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D2C3A8]">
                        {monthlyClientRows.map(({ client, cycle, sessionTiming, summary }) => (
                          <tr key={client.id}>
                            <td className="px-3 py-2 font-mono text-xs">
                              {client.membership_id}
                            </td>
                            <td className="px-3 py-2 font-medium text-[#39563E]">
                              {client.full_name}
                            </td>
                            <td className="px-3 py-2 text-xs text-[#4C5B4E]">
                              {sessionTiming}
                            </td>
                            <td className="px-3 py-2 text-xs text-[#4C5B4E]">
                              {formatDisplayDate(cycle.startDate)}
                            </td>
                            <td className="px-3 py-2 text-xs text-[#4C5B4E]">
                              {formatDisplayDate(cycle.endDate)}
                            </td>
                            <td className="px-3 py-2 text-xs text-[#263328]">
                              {client.monthly_fee !== null && client.monthly_fee !== undefined
                                ? `₹${client.monthly_fee}`
                                : "—"}
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#39563E]">
                              {MONTHLY_CLASSES_PER_CLIENT}
                            </td>
                            <td className="px-3 py-2 font-medium text-[#3E5B44]">
                              {summary.presentCount}
                            </td>
                            <td className="px-3 py-2 font-medium text-[#853535]">
                              {summary.absentCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  Monthly Session Report — {MONTH_NAMES[selectedMonth]} {selectedYear}
                </CardTitle>
                <CardDescription>
                  Mark Present or Absent and record Remarks (reason if absent) for each session entry.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={exportMonthlySessionReportCsv}
                disabled={monthlySessionReportRows.length === 0}
                className="no-print self-start"
              >
                <Download className="h-4 w-4" />
                Session Report CSV
              </Button>
            </CardHeader>
            <CardContent>
              {monthlySessionReportRows.length === 0 ? (
                <EmptyState
                  title="No session entries in this month"
                  description="Conduct sessions in this period to mark Present / Absent and add absent remarks."
                />
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="space-y-3 md:hidden">
                    {monthlySessionReportRows.map((row) => {
                      const draft = getReportRowDraft(
                        row.key,
                        row.savedStatus,
                        row.savedNotes,
                      );
                      const isDirty =
                        draft.status !== row.savedStatus ||
                        draft.notes.trim() !== row.savedNotes.trim();
                      const isSavingThis = savingRowKey === row.key;

                      return (
                        <div
                          key={row.key}
                          className="rounded-2xl border border-[#C8B89D] bg-[#EAE0CD]/75 p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-[#39563E]">
                                {row.client.full_name}{" "}
                                <span className="font-mono text-xs text-[#4C5B4E]">
                                  ({row.client.membership_id})
                                </span>
                              </p>
                              <p className="text-xs text-[#4C5B4E]">
                                {formatDisplayDate(row.session.session_date)} · {row.session.session_name}
                              </p>
                            </div>
                          </div>

                          <Select
                            aria-label={`Mobile Present or Absent for ${row.client.full_name} on ${row.session.session_date}`}
                            value={draft.status}
                            onChange={(e) =>
                              updateReportRowDraft(
                                row.key,
                                {
                                  status: e.target.value as
                                    | "present"
                                    | "absent"
                                    | "unmarked",
                                },
                                { status: row.savedStatus, notes: row.savedNotes },
                              )
                            }
                            className="h-10 text-base"
                          >
                            <option value="unmarked">— Select —</option>
                            <option value="present">Present</option>
                            <option value="absent">Absent</option>
                          </Select>

                          <div className="flex items-center gap-2">
                            <Input
                              aria-label={`Mobile Remarks for ${row.client.full_name} on ${row.session.session_date}`}
                              value={draft.notes}
                              onChange={(e) =>
                                updateReportRowDraft(
                                  row.key,
                                  { notes: e.target.value },
                                  { status: row.savedStatus, notes: row.savedNotes },
                                )
                              }
                              placeholder={
                                draft.status === "absent"
                                  ? "Write reason for absence..."
                                  : "Optional remark..."
                              }
                              className="h-10 text-base"
                            />
                            <Button
                              size="sm"
                              variant={isDirty ? "default" : "outline"}
                              disabled={!isDirty || isSavingThis}
                              onClick={() =>
                                saveMonthlySessionRow(
                                  row.key,
                                  row.session.id,
                                  row.client.id,
                                  draft,
                                )
                              }
                              className="h-10 shrink-0"
                            >
                              {isSavingThis ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Save className="h-4 w-4" />
                              )}
                              Save
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-xs font-semibold uppercase text-[#4C5B4E]">
                        <tr>
                          <th className="px-3 py-2.5">Date</th>
                          <th className="px-3 py-2.5">Session</th>
                          <th className="px-3 py-2.5">Client Name</th>
                          <th className="px-3 py-2.5 min-w-[150px]">Present / Absent</th>
                          <th className="px-3 py-2.5 min-w-[220px]">
                            Remarks (Reason if Absent)
                          </th>
                          <th className="no-print px-3 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D2C3A8]">
                        {monthlySessionReportRows.map((row) => {
                          const draft = getReportRowDraft(
                            row.key,
                            row.savedStatus,
                            row.savedNotes,
                          );
                          const isDirty =
                            draft.status !== row.savedStatus ||
                            draft.notes.trim() !== row.savedNotes.trim();
                          const isSavingThis = savingRowKey === row.key;

                          return (
                            <tr key={row.key}>
                              <td className="px-3 py-2 whitespace-nowrap text-xs text-[#4C5B4E]">
                                {formatDisplayDate(row.session.session_date)}
                              </td>
                              <td className="px-3 py-2 text-xs text-[#263328]">
                                {row.session.session_name}
                              </td>
                              <td className="px-3 py-2">
                                <p className="font-medium text-[#39563E]">
                                  {row.client.full_name}
                                </p>
                                <p className="font-mono text-[10px] text-[#4C5B4E]">
                                  {row.client.membership_id}
                                </p>
                              </td>
                              <td className="px-3 py-2">
                                <Select
                                  aria-label={`Present or Absent for ${row.client.full_name} on ${row.session.session_date}`}
                                  value={draft.status}
                                  onChange={(e) =>
                                    updateReportRowDraft(
                                      row.key,
                                      {
                                        status: e.target.value as
                                          | "present"
                                          | "absent"
                                          | "unmarked",
                                      },
                                      { status: row.savedStatus, notes: row.savedNotes },
                                    )
                                  }
                                  className="h-9 text-xs"
                                >
                                  <option value="unmarked">— Select —</option>
                                  <option value="present">Present</option>
                                  <option value="absent">Absent</option>
                                </Select>
                              </td>
                              <td className="px-3 py-2">
                                <Input
                                  aria-label={`Remarks for ${row.client.full_name} on ${row.session.session_date}`}
                                  value={draft.notes}
                                  onChange={(e) =>
                                    updateReportRowDraft(
                                      row.key,
                                      { notes: e.target.value },
                                      { status: row.savedStatus, notes: row.savedNotes },
                                    )
                                  }
                                  placeholder={
                                    draft.status === "absent"
                                      ? "Write reason for absence..."
                                      : "Optional remark..."
                                  }
                                  className="h-9 text-xs"
                                />
                              </td>
                              <td className="no-print px-3 py-2 text-right">
                                <Button
                                  size="sm"
                                  variant={isDirty ? "default" : "outline"}
                                  disabled={!isDirty || isSavingThis}
                                  onClick={() =>
                                    saveMonthlySessionRow(
                                      row.key,
                                      row.session.id,
                                      row.client.id,
                                      draft,
                                    )
                                  }
                                >
                                  {isSavingThis ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Save className="h-3.5 w-3.5" />
                                  )}
                                  Save
                                </Button>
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
      )}

      {/* ATTENDANCE REGISTER */}
      {activeTab === "register" && (
        <Card>
          <CardHeader>
            <CardTitle>
              Attendance Register — {MONTH_NAMES[selectedMonth]} {selectedYear}
            </CardTitle>
            <CardDescription>
              P = Present · A = Absent · C = Cancelled · - = Not Eligible
            </CardDescription>
          </CardHeader>
          <CardContent>
            {registerSessions.length === 0 || filteredReportClients.length === 0 ? (
              <EmptyState
                title="No register entries for this period"
                description="No sessions or matching clients exist for the selected month and filters."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#C8B89D]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-[#4C5B4E]">
                    <tr>
                      <th className="sticky left-0 z-10 bg-[#E6DAC4] px-3 py-2.5 font-semibold border-r border-[#C8B89D] min-w-[160px]">
                        Member
                      </th>
                      {registerSessions.map((session) => (
                        <th
                          key={session.id}
                          className="px-2.5 py-2 text-center font-medium whitespace-nowrap"
                          title={`${session.session_name} (${session.status})`}
                        >
                          <div>{formatShortDate(session.session_date)}</div>
                          <div className="text-[10px] text-[#7E887E] truncate max-w-[70px]">
                            {session.session_name}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D2C3A8]">
                    {filteredReportClients.map((client) => (
                      <tr key={client.id}>
                        <td className="sticky left-0 z-10 bg-[#F4ECE0] px-3 py-2 border-r border-[#C8B89D]">
                          <p className="font-medium text-[#39563E] truncate max-w-[150px]">
                            {client.full_name}
                          </p>
                          <p className="font-mono text-[10px] text-[#4C5B4E]">
                            {client.membership_id}
                          </p>
                        </td>
                        {registerSessions.map((session) => {
                          const isEligible = participantSet.has(
                            `${session.id}:${client.id}`,
                          );
                          const rec = attendanceLookup.get(
                            `${session.id}:${client.id}`,
                          );
                          const status = resolveSessionDisplayStatus({
                            session,
                            isEligible,
                            record: rec,
                          });
                          const symbol = toRegisterSymbol(status);
                          const displaySymbol = symbol === "U" ? "—" : symbol;

                          return (
                            <td key={session.id} className="px-2 py-2 text-center">
                              <span
                                title={`${client.full_name} - ${session.session_date}`}
                                className={cn(
                                  "inline-flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold",
                                  displaySymbol === "P" && "bg-[#D1E0CE] text-[#3E5B44]",
                                  displaySymbol === "A" && "bg-[#F7E8E6] text-[#853535]",
                                  displaySymbol === "C" && "bg-[#EAE0CE] text-[#685E4E]",
                                  (displaySymbol === "-" || displaySymbol === "—") &&
                                    "text-[#7E887E]",
                                )}
                              >
                                {displaySymbol}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
