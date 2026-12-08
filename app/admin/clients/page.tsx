"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Download,
  Eye,
  KeyRound,
  Pencil,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import {
  getCachedData,
  invalidateStudioCache,
  setCachedData,
} from "@/lib/cache/studio-cache";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { invokeEdgeFunction } from "@/lib/supabase/functions";
import {
  calculateClientAttendanceSummary,
  getClientMonthlyCycle,
} from "@/lib/attendance/calculations";
import { buildCsvContent, downloadCsvFile } from "@/lib/reports/csv";
import { formatDisplayDate, getTodayIsoInTimezone } from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import {
  CreateClientDialog,
  EditClientDialog,
} from "@/components/clients/client-form-dialog";
import {
  CredentialsDialog,
  type IssuedCredentials,
} from "@/components/clients/credentials-dialog";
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

type SortKey = "name_asc" | "name_desc" | "id_asc" | "joining_desc" | "classes_desc";

interface ClientsCachePayload {
  clients: ClientWithDetails[];
  batches: Batch[];
  cycleAttendanceCounts: Array<[string, number]>;
}

const CLIENTS_CACHE_KEY = "admin-clients";

function ClientsPageContent() {
  const searchParams = useSearchParams();
  const { studioSettings, publicStudio } = useAuth();
  const studioName = studioSettings?.studio_name || publicStudio.studio_name;
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);

  const [initialCache] = useState<ClientsCachePayload | null>(() =>
    getCachedData<ClientsCachePayload>(CLIENTS_CACHE_KEY),
  );
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState<string | null>(null);
  const [clients, setClients] = useState<ClientWithDetails[]>(
    () => initialCache?.clients ?? [],
  );
  const [batches, setBatches] = useState<Batch[]>(() => initialCache?.batches ?? []);
  const [cycleAttendanceCounts, setCycleAttendanceCounts] = useState<Map<string, number>>(
    () => new Map(initialCache?.cycleAttendanceCounts ?? []),
  );

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [batchFilter, setBatchFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortKey>("name_asc");

  const [createOpen, setCreateOpen] = useState(
    () => searchParams.get("new") === "1",
  );
  const [editingClient, setEditingClient] = useState<ClientWithDetails | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedCredentials | null>(null);

  const [statusTarget, setStatusTarget] = useState<ClientWithDetails | null>(null);
  const [resetTarget, setResetTarget] = useState<ClientWithDetails | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientWithDetails | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadClients = useCallback(() => {
    invalidateStudioCache();
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchClients() {
      try {
        const supabase = getSupabaseBrowserClient();

        const [profilesRes, notesRes, batchesRes, periodsRes, completedSessionsRes] =
          await Promise.all([
            supabase
              .from("profiles")
              .select("*")
              .eq("role", "client")
              .order("full_name", { ascending: true }),
            supabase.from("client_private_details").select("*"),
            supabase.from("batches").select("*").order("name", { ascending: true }),
            supabase
              .from("membership_periods")
              .select("*")
              .order("start_date", { ascending: false }),
            supabase
              .from("sessions")
              .select("*")
              .eq("status", "completed"),
          ]);

        if (profilesRes.error) throw profilesRes.error;
        if (notesRes.error) throw notesRes.error;
        if (batchesRes.error) throw batchesRes.error;
        if (periodsRes.error) throw periodsRes.error;
        if (completedSessionsRes.error) throw completedSessionsRes.error;

        const profiles = (profilesRes.data ?? []) as Profile[];
        const notesList = (notesRes.data ?? []) as ClientPrivateDetails[];
        const batchList = (batchesRes.data ?? []) as Batch[];
        const periodList = (periodsRes.data ?? []) as MembershipPeriod[];
        const completedSessions = (completedSessionsRes.data ?? []) as YogaSession[];

        const batchMap = new Map(batchList.map((b) => [b.id, b]));
        const notesMap = new Map(notesList.map((n) => [n.client_id, n.administrator_notes]));
        const periodsByClient = new Map<string, MembershipPeriod[]>();
        for (const p of periodList) {
          const arr = periodsByClient.get(p.client_id) ?? [];
          arr.push(p);
          periodsByClient.set(p.client_id, arr);
        }

        const sessionIds = completedSessions.map((s) => s.id);
        let participants: SessionParticipant[] = [];
        let attendance: AttendanceRecord[] = [];
        if (sessionIds.length > 0) {
          const [partRes, attRes] = await Promise.all([
            supabase
              .from("session_participants")
              .select("*")
              .in("session_id", sessionIds),
            supabase.from("attendance").select("*").in("session_id", sessionIds),
          ]);
          if (partRes.error) throw partRes.error;
          if (attRes.error) throw attRes.error;
          participants = (partRes.data ?? []) as SessionParticipant[];
          attendance = (attRes.data ?? []) as AttendanceRecord[];
        }

        const countMap = new Map<string, number>();
        const combined: ClientWithDetails[] = profiles.map((p) => {
          const clientPeriods = periodsByClient.get(p.id) ?? [];
          const activePeriod =
            clientPeriods.find((mp) => mp.end_date === null) ?? clientPeriods[0];
          const currentBatchId = activePeriod?.batch_id ?? null;
          const currentBatchName = currentBatchId
            ? (batchMap.get(currentBatchId)?.name ?? null)
            : null;

          const cycle = getClientMonthlyCycle({
            joiningDate: p.joining_date,
            cycleStartDate: p.cycle_start_date,
            cycleEndDate: p.cycle_end_date,
          });

          const summary = calculateClientAttendanceSummary({
            clientId: p.id,
            joiningDate: p.joining_date,
            todayIso,
            sessions: completedSessions,
            participants,
            attendance,
            startDate: cycle.startDate,
            endDate: cycle.endDate,
          });
          countMap.set(p.id, summary.presentCount);

          return {
            ...p,
            currentBatchId,
            currentBatchName,
            notes: notesMap.get(p.id) ?? "",
            membershipPeriods: clientPeriods,
          };
        });

        if (!active) return;
        setBatches(batchList);
        setClients(combined);
        setCycleAttendanceCounts(countMap);
        setCachedData<ClientsCachePayload>(CLIENTS_CACHE_KEY, {
          clients: combined,
          batches: batchList,
          cycleAttendanceCounts: Array.from(countMap.entries()),
        });
      } catch (err) {
        if (!active) return;
        if (!getCachedData<ClientsCachePayload>(CLIENTS_CACHE_KEY)) {
          setError(toHumanErrorMessage(err, "Unable to load client directory."));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchClients();
    return () => {
      active = false;
    };
  }, [todayIso, refreshTick]);

  const filteredClients = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = clients.filter((client) => {
      if (statusFilter === "active" && !client.is_active) return false;
      if (statusFilter === "inactive" && client.is_active) return false;

      if (batchFilter === "morning") {
        const batch = client.currentBatchId
          ? batches.find((b) => b.id === client.currentBatchId)
          : null;
        const nameLower = (client.currentBatchName ?? "").toLowerCase();
        const isMorningName =
          nameLower.includes("morning") || /\bam\b/.test(nameLower);
        const isMorningStart = Boolean(batch?.start_time && batch.start_time < "12:00:00");
        if (!isMorningName && !isMorningStart) return false;
      } else if (batchFilter === "evening") {
        const batch = client.currentBatchId
          ? batches.find((b) => b.id === client.currentBatchId)
          : null;
        const nameLower = (client.currentBatchName ?? "").toLowerCase();
        const isEveningName =
          nameLower.includes("evening") || /\bpm\b/.test(nameLower);
        const isEveningStart = Boolean(batch?.start_time && batch.start_time >= "12:00:00");
        if (!isEveningName && !isEveningStart) return false;
      } else if (batchFilter !== "all" && client.currentBatchId !== batchFilter) {
        return false;
      }

      if (!query) return true;
      return (
        client.full_name.toLowerCase().includes(query) ||
        client.email.toLowerCase().includes(query) ||
        (client.phone ?? "").toLowerCase().includes(query) ||
        (client.membership_id ?? "").toLowerCase().includes(query)
      );
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case "name_asc":
          return a.full_name.localeCompare(b.full_name);
        case "name_desc":
          return b.full_name.localeCompare(a.full_name);
        case "id_asc":
          return (a.membership_id ?? "").localeCompare(b.membership_id ?? "");
        case "joining_desc":
          return b.joining_date.localeCompare(a.joining_date);
        case "classes_desc": {
          const ca = cycleAttendanceCounts.get(a.id) ?? 0;
          const cb = cycleAttendanceCounts.get(b.id) ?? 0;
          return cb - ca;
        }
      }
    });

    return list;
  }, [clients, batches, search, statusFilter, batchFilter, sortBy, cycleAttendanceCounts]);

  async function handleToggleActiveStatus() {
    if (!statusTarget) return;
    setActionBusy(true);
    try {
      const action = statusTarget.is_active ? "deactivate" : "reactivate";
      await invokeEdgeFunction("manage-client", {
        action,
        clientId: statusTarget.id,
        effectiveDate: todayIso,
        batchId: statusTarget.currentBatchId,
      });

      toast.success(
        statusTarget.is_active
          ? `${statusTarget.full_name} has been deactivated.`
          : `${statusTarget.full_name} has been reactivated.`,
      );
      setStatusTarget(null);
      await loadClients();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to update membership status."));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleResetPassword() {
    if (!resetTarget) return;
    setActionBusy(true);
    try {
      const res = await invokeEdgeFunction<{
        clientId: string;
        email: string;
        fullName: string;
        temporaryPassword: string;
      }>("reset-client-password", {
        clientId: resetTarget.id,
      });

      toast.success(`Temporary password generated for ${res.fullName}.`);
      setResetTarget(null);
      setIssuedCredentials({
        fullName: res.fullName,
        membershipId: resetTarget.membership_id,
        email: res.email,
        temporaryPassword: res.temporaryPassword,
        studioName,
      });
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Failed to reset client password."));
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePermanentDelete() {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      await invokeEdgeFunction("manage-client", {
        action: "delete",
        clientId: deleteTarget.id,
        confirmPermanentDelete: true,
      });

      toast.success(`Permanently removed ${deleteTarget.full_name}.`);
      setDeleteTarget(null);
      setDeleteConfirmInput("");
      await loadClients();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Failed to delete client record."));
    } finally {
      setActionBusy(false);
    }
  }

  function handleExportClientsCsv() {
    try {
      const headers = [
        "Membership ID",
        "Full Name",
        "Email",
        "Phone",
        "Start Date",
        "End Date",
        "Session Timing",
        "Monthly Fee",
        "Total Classes",
        "Classes Attended",
        "Status",
      ];
      const rows = filteredClients.map((c) => {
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
          c.currentBatchName ?? "—",
          c.monthly_fee !== null && c.monthly_fee !== undefined ? c.monthly_fee : "",
          MONTHLY_CLASSES_PER_CLIENT,
          cycleAttendanceCounts.get(c.id) ?? 0,
          c.is_active ? "Active" : "Inactive",
        ];
      });
      const csv = buildCsvContent(headers, rows);
      downloadCsvFile(`yoga-clients-${todayIso}.csv`, csv);
      toast.success("Client list CSV downloaded.");
    } catch {
      toast.error("Failed to generate client CSV export.");
    }
  }

  if (loading) {
    return <PageSkeleton />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadClients} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Clients
          </h1>
          <p className="text-sm text-[#4C5B4E]">
            Manage member profiles, batches, login credentials, and membership status
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="touch"
            onClick={handleExportClientsCsv}
            disabled={filteredClients.length === 0}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button size="touch" onClick={() => setCreateOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Add Client
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E887E]" />
              <Input
                aria-label="Search clients"
                placeholder="Search name, ID, email, phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>

            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "inactive")
              }
            >
              <option value="all">All Statuses ({clients.length})</option>
              <option value="active">
                Active ({clients.filter((c) => c.is_active).length})
              </option>
              <option value="inactive">
                Inactive ({clients.filter((c) => !c.is_active).length})
              </option>
            </Select>

            <Select
              aria-label="Filter by session timing"
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
            >
              <option value="all">All Session Timings</option>
              <option value="morning">Morning Session</option>
              <option value="evening">Evening Session</option>
              {batches
                .filter((b) => {
                  const n = b.name.trim().toLowerCase();
                  return n !== "morning session" && n !== "evening session";
                })
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </Select>

            <Select
              aria-label="Sort clients"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
            >
              <option value="name_asc">Name (A to Z)</option>
              <option value="name_desc">Name (Z to A)</option>
              <option value="id_asc">Membership ID</option>
              <option value="joining_desc">Newest Joined</option>
              <option value="classes_desc">Most Classes Attended</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      {filteredClients.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={clients.length === 0 ? "No clients registered yet" : "No matching clients"}
          description={
            clients.length === 0
              ? "Add your first yoga studio member to begin tracking attendance."
              : "Try adjusting your search or filter criteria."
          }
          action={
            clients.length === 0 ? (
              <Button onClick={() => setCreateOpen(true)}>
                <UserPlus className="h-4 w-4" />
                Add First Client
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                  setBatchFilter("all");
                }}
              >
                Reset Filters
              </Button>
            )
          }
        />
      ) : (
        <>
          {/* Mobile card view */}
          <div className="space-y-3 lg:hidden">
            {filteredClients.map((client) => {
              const attended = cycleAttendanceCounts.get(client.id) ?? 0;
              const cycle = getClientMonthlyCycle({
                joiningDate: client.joining_date,
                cycleStartDate: client.cycle_start_date,
                cycleEndDate: client.cycle_end_date,
              });
              return (
                <Card key={client.id}>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/admin/clients/detail?id=${client.id}`}
                            className="font-semibold text-[#39563E] hover:underline"
                          >
                            {client.full_name}
                          </Link>
                          <span className="rounded-md bg-[#DFD2BA] px-2 py-0.5 font-mono text-xs text-[#39563E]">
                            {client.membership_id}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#4C5B4E] break-all">
                          {client.email}
                        </p>
                        {client.phone && (
                          <p className="text-xs text-[#4C5B4E]">{client.phone}</p>
                        )}
                      </div>
                      <Badge variant={client.is_active ? "active" : "inactive"}>
                        {client.is_active ? "Active" : "Inactive"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#E6DAC4] p-2.5 text-xs sm:grid-cols-4">
                      <div>
                        <span className="block text-[#4C5B4E]">Start – End Date</span>
                        <span className="font-medium text-[#263328]">
                          {formatDisplayDate(cycle.startDate)} – {formatDisplayDate(cycle.endDate)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[#4C5B4E]">Session Timing</span>
                        <span className="font-medium text-[#263328]">
                          {client.currentBatchName ?? "—"}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[#4C5B4E]">Fee</span>
                        <span className="font-semibold text-[#39563E]">
                          {client.monthly_fee !== null && client.monthly_fee !== undefined
                            ? `₹${client.monthly_fee}`
                            : "—"}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[#4C5B4E]">Classes</span>
                        <span className="font-semibold text-[#39563E]">
                          {attended} / {MONTHLY_CLASSES_PER_CLIENT}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button asChild variant="sage" size="sm">
                        <Link href={`/admin/clients/detail?id=${client.id}`}>
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingClient(client)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setResetTarget(client)}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Reset PW
                      </Button>
                      <Button
                        variant={client.is_active ? "destructiveOutline" : "sage"}
                        size="sm"
                        onClick={() => setStatusTarget(client)}
                      >
                        {client.is_active ? (
                          <>
                            <UserX className="h-3.5 w-3.5" />
                            Deactivate
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            Reactivate
                          </>
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop table view */}
          <Card className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#C8B89D] bg-[#E6DAC4] text-xs font-semibold uppercase tracking-wide text-[#4C5B4E]">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Start – End Date</th>
                    <th className="px-4 py-3">Session Timing</th>
                    <th className="px-4 py-3">Fee</th>
                    <th className="px-4 py-3">Classes</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D2C3A8]">
                  {filteredClients.map((client) => {
                    const attended = cycleAttendanceCounts.get(client.id) ?? 0;
                    const cycle = getClientMonthlyCycle({
                      joiningDate: client.joining_date,
                      cycleStartDate: client.cycle_start_date,
                      cycleEndDate: client.cycle_end_date,
                    });
                    return (
                      <tr key={client.id} className="hover:bg-[#E6DAC4]/70">
                        <td className="px-4 py-3">
                          <Link
                            href={`/admin/clients/detail?id=${client.id}`}
                            className="font-medium text-[#39563E] hover:underline"
                          >
                            {client.full_name}
                          </Link>
                          <p className="font-mono text-xs text-[#4C5B4E]">
                            {client.membership_id}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-[#263328]">{client.email}</p>
                          <p className="text-xs text-[#4C5B4E]">
                            {client.phone ?? "No phone"}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#4C5B4E] whitespace-nowrap">
                          {formatDisplayDate(cycle.startDate)} →{" "}
                          {formatDisplayDate(cycle.endDate)}
                        </td>
                        <td className="px-4 py-3 text-[#263328]">
                          {client.currentBatchName ?? (
                            <span className="text-[#7E887E]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-[#39563E]">
                          {client.monthly_fee !== null && client.monthly_fee !== undefined
                            ? `₹${client.monthly_fee}`
                            : "—"}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#39563E]">
                          {attended} / {MONTHLY_CLASSES_PER_CLIENT}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={client.is_active ? "active" : "inactive"}>
                            {client.is_active ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              asChild
                              variant="ghost"
                              size="sm"
                              title="View client details"
                            >
                              <Link href={`/admin/clients/detail?id=${client.id}`}>
                                <Eye className="h-4 w-4" />
                              </Link>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Edit client"
                              aria-label={`Edit ${client.full_name}`}
                              onClick={() => setEditingClient(client)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Reset temporary password"
                              aria-label={`Reset password for ${client.full_name}`}
                              onClick={() => setResetTarget(client)}
                            >
                              <KeyRound className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title={client.is_active ? "Deactivate client" : "Reactivate client"}
                              aria-label={
                                client.is_active
                                  ? `Deactivate ${client.full_name}`
                                  : `Reactivate ${client.full_name}`
                              }
                              onClick={() => setStatusTarget(client)}
                            >
                              {client.is_active ? (
                                <UserX className="h-4 w-4 text-[#853535]" />
                              ) : (
                                <UserCheck className="h-4 w-4 text-[#39563E]" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Permanently delete client"
                              aria-label={`Permanently delete ${client.full_name}`}
                              onClick={() => {
                                setDeleteConfirmInput("");
                                setDeleteTarget(client);
                              }}
                            >
                              <Trash2 className="h-4 w-4 text-[#B85C5C]" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Create & Edit Dialogs */}
      <CreateClientDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        batches={batches}
        todayIso={todayIso}
        studioName={studioName}
        onCreated={(creds) => {
          setIssuedCredentials(creds);
          loadClients();
        }}
      />

      <EditClientDialog
        client={editingClient}
        open={!!editingClient}
        onOpenChange={(open) => !open && setEditingClient(null)}
        batches={batches}
        onUpdated={loadClients}
      />

      <CredentialsDialog
        credentials={issuedCredentials}
        onClose={() => setIssuedCredentials(null)}
      />

      {/* Deactivate / Reactivate Confirm */}
      <ConfirmDialog
        open={!!statusTarget}
        onOpenChange={(open) => !open && setStatusTarget(null)}
        title={
          statusTarget?.is_active
            ? `Deactivate ${statusTarget.full_name}?`
            : `Reactivate ${statusTarget?.full_name}?`
        }
        description={
          statusTarget?.is_active
            ? "Deactivating preserves all historical attendance records, blocks account login immediately, and excludes this member from future attendance sheets. You can reactivate them anytime."
            : "Reactivating restores login access and opens a new active membership period starting today."
        }
        confirmLabel={statusTarget?.is_active ? "Deactivate Member" : "Reactivate Member"}
        destructive={!!statusTarget?.is_active}
        isLoading={actionBusy}
        onConfirm={handleToggleActiveStatus}
      />

      {/* Reset Password Confirm */}
      <ConfirmDialog
        open={!!resetTarget}
        onOpenChange={(open) => !open && setResetTarget(null)}
        title={`Reset Password for ${resetTarget?.full_name}?`}
        description="This will generate a new temporary password, sign out any active sessions for this client, and require them to choose a personal password on next login."
        confirmLabel="Generate Temporary Password"
        isLoading={actionBusy}
        onConfirm={handleResetPassword}
      />

      {/* Permanent Delete Warning Dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteConfirmInput("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-[#853535]">
              Permanently Delete {deleteTarget?.full_name}?
            </DialogTitle>
            <DialogDescription>
              Permanent deletion removes the client&apos;s login account, profile, and historical attendance records permanently. If you only want to stop tracking this member while keeping past reports accurate, use <strong>Deactivate</strong> instead.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="confirm-delete-id">
              Type <span className="font-mono font-bold">{deleteTarget?.membership_id}</span> to confirm permanent deletion:
            </Label>
            <Input
              id="confirm-delete-id"
              value={deleteConfirmInput}
              onChange={(e) => setDeleteConfirmInput(e.target.value)}
              placeholder={deleteTarget?.membership_id ?? ""}
            />
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={actionBusy}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={
                actionBusy ||
                !deleteTarget?.membership_id ||
                deleteConfirmInput.trim().toUpperCase() !==
                  deleteTarget.membership_id.toUpperCase()
              }
              onClick={handlePermanentDelete}
            >
              {actionBusy ? "Deleting..." : "Permanently Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AdminClientsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientsPageContent />
    </Suspense>
  );
}
