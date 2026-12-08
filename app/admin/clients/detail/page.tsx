"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  Download,
  KeyRound,
  Pencil,
  UserCheck,
  UserX,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { invokeEdgeFunction } from "@/lib/supabase/functions";
import {
  calculateClientAttendanceSummary,
  getClientMonthlyCycle,
  resolveSessionDisplayStatus,
} from "@/lib/attendance/calculations";
import { buildCsvContent, downloadCsvFile } from "@/lib/reports/csv";
import {
  formatDisplayDate,
  formatTimeDisplay,
  getTodayIsoInTimezone,
} from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { EditClientDialog } from "@/components/clients/client-form-dialog";
import {
  CredentialsDialog,
  type IssuedCredentials,
} from "@/components/clients/credentials-dialog";
import {
  AttendanceCalendar,
  type CalendarSessionItem,
} from "@/components/shared/attendance-calendar";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState, ErrorState, PageSkeleton } from "@/components/shared/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MONTHLY_CLASSES_PER_CLIENT,
  type AttendanceRecord,
  type Batch,
  type ClientPrivateDetails,
  type ClientWithDetails,
  type MembershipPeriod,
  type Profile,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";

const MonthlyTrendChart = dynamic(
  () => import("@/components/dashboard/admin-charts").then((m) => m.MonthlyTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> },
);

function ClientDetailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const clientId = searchParams.get("id") ?? "";
  const { studioSettings, publicStudio } = useAuth();
  const studioName = studioSettings?.studio_name || publicStudio.studio_name;
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [client, setClient] = useState<ClientWithDetails | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [sessions, setSessions] = useState<YogaSession[]>([]);
  const [participants, setParticipants] = useState<SessionParticipant[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);

  const [editOpen, setEditOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedCredentials | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadDetail = useCallback(() => {
    setLoading(true);
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchDetail() {
      if (!clientId) {
        if (active) {
          setError("Missing client identifier in URL.");
          setLoading(false);
        }
        return;
      }

      try {
        const supabase = getSupabaseBrowserClient();

        const [profileRes, notesRes, batchesRes, periodsRes, partRes, attRes] =
          await Promise.all([
            supabase
              .from("profiles")
              .select("*")
              .eq("id", clientId)
              .eq("role", "client")
              .maybeSingle(),
            supabase
              .from("client_private_details")
              .select("*")
              .eq("client_id", clientId)
              .maybeSingle(),
            supabase.from("batches").select("*").order("name", { ascending: true }),
            supabase
              .from("membership_periods")
              .select("*")
              .eq("client_id", clientId)
              .order("start_date", { ascending: false }),
            supabase.from("session_participants").select("*").eq("client_id", clientId),
            supabase.from("attendance").select("*").eq("client_id", clientId),
          ]);

        if (profileRes.error) throw profileRes.error;
        if (!profileRes.data) {
          if (active) {
            setError("Client profile was not found.");
            setLoading(false);
          }
          return;
        }
        if (notesRes.error) throw notesRes.error;
        if (batchesRes.error) throw batchesRes.error;
        if (periodsRes.error) throw periodsRes.error;
        if (partRes.error) throw partRes.error;
        if (attRes.error) throw attRes.error;

        const profileData = profileRes.data as Profile;
        const notesData = notesRes.data as ClientPrivateDetails | null;
        const batchList = (batchesRes.data ?? []) as Batch[];
        const periodList = (periodsRes.data ?? []) as MembershipPeriod[];
        const partList = (partRes.data ?? []) as SessionParticipant[];
        const attList = (attRes.data ?? []) as AttendanceRecord[];

        const batchMap = new Map(batchList.map((b) => [b.id, b]));
        const activePeriod = periodList.find((p) => p.end_date === null) ?? periodList[0];
        const currentBatchId = activePeriod?.batch_id ?? null;

        const sessionIds = partList.map((p) => p.session_id);
        let sessionList: YogaSession[] = [];
        if (sessionIds.length > 0) {
          const { data: sessionData, error: sessionErr } = await supabase
            .from("sessions")
            .select("*")
            .in("id", sessionIds)
            .order("session_date", { ascending: false });
          if (sessionErr) throw sessionErr;
          sessionList = (sessionData ?? []) as YogaSession[];
        }

        if (!active) return;
        setClient({
          ...profileData,
          currentBatchId,
          currentBatchName: currentBatchId ? (batchMap.get(currentBatchId)?.name ?? null) : null,
          notes: notesData?.administrator_notes ?? "",
          membershipPeriods: periodList,
        });
        setBatches(batchList);
        setParticipants(partList);
        setAttendance(attList);
        setSessions(sessionList);
      } catch (err) {
        if (!active) return;
        setError(toHumanErrorMessage(err, "Unable to load client details."));
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchDetail();
    return () => {
      active = false;
    };
  }, [clientId, refreshTick]);

  const summary = useMemo(() => {
    if (!client) return null;
    return calculateClientAttendanceSummary({
      clientId: client.id,
      joiningDate: client.joining_date,
      todayIso,
      sessions,
      participants,
      attendance,
    });
  }, [client, todayIso, sessions, participants, attendance]);

  const attendanceMap = useMemo(
    () => new Map(attendance.map((a) => [a.session_id, a])),
    [attendance],
  );

  const calendarItems = useMemo<CalendarSessionItem[]>(() => {
    return sessions.map((session) => {
      const record = attendanceMap.get(session.id);
      return {
        session,
        status: resolveSessionDisplayStatus({
          session,
          isEligible: true,
          record,
        }),
        notes: record?.notes,
      };
    });
  }, [sessions, attendanceMap]);

  const monthlyChartData = useMemo(() => {
    if (!client) return [];
    const byMonth = new Map<string, { present: number; absent: number; sessions: number }>();
    for (const s of sessions) {
      if (s.status !== "completed" || s.session_date > todayIso) continue;
      if (s.session_date < client.joining_date) continue;
      const ym = s.session_date.slice(0, 7);
      const bucket = byMonth.get(ym) ?? { present: 0, absent: 0, sessions: 0 };
      const att = attendanceMap.get(s.id);
      if (att) {
        bucket.sessions += 1;
        if (att.status === "present") bucket.present += 1;
        if (att.status === "absent") bucket.absent += 1;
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
  }, [client, sessions, attendanceMap, todayIso]);

  function handleExportClientHistory() {
    if (!client) return;
    try {
      const headers = [
        "Membership ID",
        "Client Name",
        "Session Date",
        "Session Name",
        "Start Time",
        "Session Status",
        "Attendance Status",
        "Notes",
      ];
      const rows = sessions.map((s) => {
        const rec = attendanceMap.get(s.id);
        const status = resolveSessionDisplayStatus({
          session: s,
          isEligible: true,
          record: rec,
        });
        return [
          client.membership_id ?? "",
          client.full_name,
          s.session_date,
          s.session_name,
          s.start_time ?? "",
          s.status,
          status.toUpperCase(),
          rec?.notes ?? "",
        ];
      });
      const csv = buildCsvContent(headers, rows);
      downloadCsvFile(`${client.membership_id || "client"}-attendance-${todayIso}.csv`, csv);
      toast.success("Client attendance history exported.");
    } catch {
      toast.error("Failed to export client attendance CSV.");
    }
  }

  async function handleToggleStatus() {
    if (!client) return;
    setBusy(true);
    try {
      await invokeEdgeFunction("manage-client", {
        action: client.is_active ? "deactivate" : "reactivate",
        clientId: client.id,
        effectiveDate: todayIso,
        batchId: client.currentBatchId,
      });
      toast.success(
        client.is_active
          ? `${client.full_name} deactivated.`
          : `${client.full_name} reactivated.`,
      );
      setStatusDialogOpen(false);
      await loadDetail();
    } catch (err) {
      toast.error(toHumanErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    if (!client) return;
    setBusy(true);
    try {
      const res = await invokeEdgeFunction<{
        email: string;
        fullName: string;
        temporaryPassword: string;
      }>("reset-client-password", { clientId: client.id });
      setResetDialogOpen(false);
      setIssuedCredentials({
        fullName: res.fullName,
        membershipId: client.membership_id,
        email: res.email,
        temporaryPassword: res.temporaryPassword,
        studioName,
      });
    } catch (err) {
      toast.error(toHumanErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <PageSkeleton />;
  if (error || !client || !summary) {
    return (
      <ErrorState
        message={error ?? "Client details unavailable"}
        onRetry={() => (clientId ? loadDetail() : router.push("/admin/clients"))}
      />
    );
  }

  const batchMap = new Map(batches.map((b) => [b.id, b.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Link
            href="/admin/clients"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4C5B4E] hover:text-[#39563E]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Client Directory
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold text-[#39563E]">{client.full_name}</h1>
            <span className="rounded-lg bg-[#DFD3BA] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#39563E]">
              {client.membership_id}
            </span>
            <Badge variant={client.is_active ? "active" : "inactive"}>
              {client.is_active ? "Active" : "Inactive"}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleExportClientHistory}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
          <Button variant="outline" size="sm" onClick={() => setResetDialogOpen(true)}>
            <KeyRound className="h-4 w-4" />
            Reset Password
          </Button>
          <Button
            variant={client.is_active ? "destructiveOutline" : "sage"}
            size="sm"
            onClick={() => setStatusDialogOpen(true)}
          >
            {client.is_active ? (
              <>
                <UserX className="h-4 w-4" />
                Deactivate
              </>
            ) : (
              <>
                <UserCheck className="h-4 w-4" />
                Reactivate
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Personal Info & Attendance Stats */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Member Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">Email</span>
              <span className="font-medium text-[#263328] break-all">{client.email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">Phone</span>
              <span className="font-medium text-[#263328]">{client.phone ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">Start Date</span>
              <span className="font-medium text-[#263328]">
                {formatDisplayDate(client.cycle_start_date || client.joining_date)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">End Date</span>
              <span className="font-medium text-[#263328]">
                {formatDisplayDate(
                  getClientMonthlyCycle({
                    joiningDate: client.joining_date,
                    cycleStartDate: client.cycle_start_date,
                    cycleEndDate: client.cycle_end_date,
                  }).endDate,
                )}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">Session Timing</span>
              <span className="font-medium text-[#263328]">
                {client.currentBatchName ?? "—"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">Monthly Fee</span>
              <span className="font-medium text-[#39563E]">
                {client.monthly_fee !== null && client.monthly_fee !== undefined
                  ? `₹${client.monthly_fee}`
                  : "—"}
              </span>
            </div>
            {client.deactivated_at && (
              <div className="flex justify-between gap-2">
                <span className="text-[#4C5B4E]">Deactivated</span>
                <span className="font-medium text-[#853535]">
                  {formatDisplayDate(client.deactivated_at.slice(0, 10))}
                </span>
              </div>
            )}
            <div className="border-t border-[#D2C3A8] pt-2.5">
              <p className="text-xs font-medium text-[#4C5B4E]">
                Private Administrator Notes
              </p>
              <p className="mt-1 text-sm text-[#263328] whitespace-pre-wrap">
                {client.notes || "No notes recorded."}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Attendance Summary</CardTitle>
            <CardDescription>
              Calculated strictly from completed, eligible sessions
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#D2C3A8] bg-[#E6DAC4] p-3">
                <p className="text-xs text-[#4C5B4E]">Total Classes / Month</p>
                <p className="mt-1 text-2xl font-semibold text-[#39563E]">
                  {MONTHLY_CLASSES_PER_CLIENT}
                </p>
              </div>
              <div className="rounded-xl border border-[#B5CBB4] bg-[#D1E0CE]/50 p-3">
                <p className="text-xs text-[#39563E]">Attended (Present)</p>
                <p className="mt-1 text-2xl font-semibold text-[#3E5B44]">
                  {summary.presentCount}
                </p>
              </div>
              <div className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6]/60 p-3">
                <p className="text-xs text-[#853535]">Absent</p>
                <p className="mt-1 text-2xl font-semibold text-[#853535]">
                  {summary.absentCount}
                </p>
              </div>
            </div>

            {client.membershipPeriods.length > 0 && (
              <div className="border-t border-[#D2C3A8] pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#4C5B4E]">
                  Membership Periods
                </p>
                <div className="space-y-1.5">
                  {client.membershipPeriods.map((mp) => (
                    <div
                      key={mp.id}
                      className="flex flex-wrap items-center justify-between rounded-lg bg-[#E6DAC4] px-3 py-1.5 text-xs"
                    >
                      <span>
                        {formatDisplayDate(mp.start_date)} →{" "}
                        {mp.end_date ? formatDisplayDate(mp.end_date) : "Present"}
                      </span>
                      <span className="font-medium text-[#39563E]">
                        {mp.batch_id ? batchMap.get(mp.batch_id) ?? "Batch" : "General"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Chart + Calendar */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <MonthlyTrendChart data={monthlyChartData} />
        <AttendanceCalendar items={calendarItems} initialMonthIso={todayIso} />
      </div>

      {/* Complete Attendance History */}
      <Card>
        <CardHeader>
          <CardTitle>Complete Attendance History</CardTitle>
          <CardDescription>All sessions for which this member was eligible</CardDescription>
        </CardHeader>
        <CardContent>
          {sessions.length === 0 ? (
            <EmptyState
              title="No sessions found"
              description="No eligible yoga sessions exist for this client yet."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-xs font-semibold uppercase text-[#4C5B4E]">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Session</th>
                    <th className="px-3 py-2.5">Session Status</th>
                    <th className="px-3 py-2.5">Attendance</th>
                    <th className="px-3 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D2C3A8]">
                  {sessions.map((session) => {
                    const rec = attendanceMap.get(session.id);
                    const status = resolveSessionDisplayStatus({
                      session,
                      isEligible: true,
                      record: rec,
                    });
                    return (
                      <tr key={session.id}>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {formatDisplayDate(session.session_date)}
                        </td>
                        <td className="px-3 py-2.5">
                          <Link
                            href={`/admin/attendance?sessionId=${session.id}&date=${session.session_date}`}
                            className="font-medium text-[#39563E] hover:underline"
                          >
                            {session.session_name}
                          </Link>
                          {session.start_time && (
                            <span className="ml-2 text-xs text-[#4C5B4E]">
                              {formatTimeDisplay(session.start_time)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={session.status}>{session.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              status === "present"
                                ? "present"
                                : status === "absent"
                                  ? "absent"
                                  : status === "cancelled"
                                    ? "cancelled"
                                    : "unmarked"
                            }
                          >
                            {status.toUpperCase()}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-[#4C5B4E]">
                          {rec?.notes ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <EditClientDialog
        client={client}
        open={editOpen}
        onOpenChange={setEditOpen}
        batches={batches}
        onUpdated={loadDetail}
      />

      <ConfirmDialog
        open={statusDialogOpen}
        onOpenChange={setStatusDialogOpen}
        title={
          client.is_active
            ? `Deactivate ${client.full_name}?`
            : `Reactivate ${client.full_name}?`
        }
        description={
          client.is_active
            ? "Historical attendance will remain intact, login access will be revoked, and the client will be excluded from future sessions."
            : "This restores login access and opens a new membership period from today."
        }
        confirmLabel={client.is_active ? "Deactivate" : "Reactivate"}
        destructive={client.is_active}
        isLoading={busy}
        onConfirm={handleToggleStatus}
      />

      <ConfirmDialog
        open={resetDialogOpen}
        onOpenChange={setResetDialogOpen}
        title={`Reset Password for ${client.full_name}?`}
        description="Generates a new temporary password, invalidates active sessions, and prompts the client to set a new password upon login."
        confirmLabel="Generate Temporary Password"
        isLoading={busy}
        onConfirm={handleResetPassword}
      />

      <CredentialsDialog
        credentials={issuedCredentials}
        onClose={() => setIssuedCredentials(null)}
      />
    </div>
  );
}

export default function AdminClientDetailPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientDetailContent />
    </Suspense>
  );
}
