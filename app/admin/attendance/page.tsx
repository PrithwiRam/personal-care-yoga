"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eraser,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getClientMonthlyCycle } from "@/lib/attendance/calculations";
import {
  computeDurationHours,
  computeEndTimeHHMM,
  formatDateTimeDisplay,
  formatDisplayDate,
  formatDurationHoursLabel,
  formatShortDate,
  formatTimeDisplay,
  getCurrentTimeHHMMInTimezone,
  getDefaultSessionNameForTime,
  getSessionPeriodFromTime,
  getTodayIsoInTimezone,
} from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { cn } from "@/lib/utils/cn";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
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
  type AuditLog,
  type Batch,
  type Profile,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";

type LocalStatus = "present" | "absent" | "unmarked";

interface DraftEntry {
  status: LocalStatus;
  notes: string;
}

type BulkActionType = "present" | "absent" | "clear" | null;

function AttendancePageContent() {
  const searchParams = useSearchParams();
  const initialDateParam = searchParams.get("date");
  const initialSessionParam = searchParams.get("sessionId");

  const { studioSettings, publicStudio } = useAuth();
  const timezone = studioSettings?.timezone || publicStudio.timezone || "Asia/Kolkata";
  const todayIso = getTodayIsoInTimezone(timezone);
  const initialStudioTime = getCurrentTimeHHMMInTimezone(timezone);

  const [selectedDate, setSelectedDate] = useState<string>(
    initialDateParam && /^\d{4}-\d{2}-\d{2}$/.test(initialDateParam)
      ? initialDateParam
      : todayIso,
  );
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchFilter, setSelectedBatchFilter] = useState<string>("all");
  const [dateSessions, setDateSessions] = useState<YogaSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    initialSessionParam ?? "",
  );

  const [eligibleClients, setEligibleClients] = useState<Profile[]>([]);
  const [clientBatchNames, setClientBatchNames] = useState<Map<string, string>>(new Map());
  const [clientCyclePresentCounts, setClientCyclePresentCounts] = useState<Map<string, number>>(
    new Map(),
  );
  const [expandedDetailIds, setExpandedDetailIds] = useState<Set<string>>(new Set());
  const [savedEntries, setSavedEntries] = useState<Map<string, DraftEntry>>(new Map());
  const [draftEntries, setDraftEntries] = useState<Map<string, DraftEntry>>(new Map());
  const [deletingClientId, setDeletingClientId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [search, setSearch] = useState("");
  const [clientStatusFilter, setClientStatusFilter] = useState<
    "all" | "pending" | "present" | "absent"
  >("all");
  const [loading, setLoading] = useState(true);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [creatingToday, setCreatingToday] = useState(false);

  // Quick Morning/Evening session creator & editor state
  const [showNewSessionBox, setShowNewSessionBox] = useState(false);
  const [newStartTime, setNewStartTime] = useState(initialStudioTime);
  const [newSessionLabel, setNewSessionLabel] = useState<string>(() =>
    getDefaultSessionNameForTime(initialStudioTime),
  );
  const [newDurationHours, setNewDurationHours] = useState<number>(1);
  const [editingTimeOpen, setEditingTimeOpen] = useState(false);
  const [editStartTime, setEditStartTime] = useState("07:00");
  const [editDurationHours, setEditDurationHours] = useState<number>(1);
  const [savingSessionMeta, setSavingSessionMeta] = useState(false);

  const [bulkConfirm, setBulkConfirm] = useState<BulkActionType>(null);
  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);
  const [pendingDateChange, setPendingDateChange] = useState<string | null>(null);
  const [showAuditHistory, setShowAuditHistory] = useState(false);
  const [preferredSessionId, setPreferredSessionId] = useState<string | undefined>(
    initialSessionParam ?? undefined,
  );
  const [sessionsRefreshTick, setSessionsRefreshTick] = useState(0);
  const [sheetRefreshTick, setSheetRefreshTick] = useState(0);

  const loadSessionsForDate = useCallback((dateIso: string, preferredId?: string) => {
    setLoading(true);
    setError(null);
    setSelectedDate(dateIso);
    setPreferredSessionId(preferredId);
    setSessionsRefreshTick((n) => n + 1);
  }, []);

  const loadAttendanceSheet = useCallback(() => {
    setSheetLoading(true);
    setError(null);
    setSaveFailed(false);
    setSheetRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchBatches() {
      const supabase = getSupabaseBrowserClient();
      const { data } = await supabase
        .from("batches")
        .select("*")
        .order("name", { ascending: true });
      if (active && data) setBatches(data as Batch[]);
    }
    fetchBatches();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchSessionsForDate() {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data, error: fetchErr } = await supabase
          .from("sessions")
          .select("*")
          .eq("session_date", selectedDate)
          .order("start_time", { ascending: true })
          .order("created_at", { ascending: true });

        if (fetchErr) throw fetchErr;
        if (!active) return;

        const list = (data ?? []) as YogaSession[];
        setDateSessions(list);

        if (list.length > 0) {
          const targetId =
            preferredSessionId && list.some((s) => s.id === preferredSessionId)
              ? preferredSessionId
              : list[0].id;
          setSelectedSessionId(targetId);
          setSheetLoading(true);
        } else {
          setSelectedSessionId("");
          setEligibleClients([]);
          setSavedEntries(new Map());
          setDraftEntries(new Map());
          setAuditLogs([]);
        }
      } catch (err) {
        if (!active) return;
        setError(toHumanErrorMessage(err, "Unable to load sessions for selected date."));
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchSessionsForDate();
    return () => {
      active = false;
    };
  }, [selectedDate, preferredSessionId, sessionsRefreshTick]);

  useEffect(() => {
    if (!selectedSessionId) return;
    let active = true;

    async function fetchSheet() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [partRes, attRes] = await Promise.all([
          supabase.from("session_participants").select("*").eq("session_id", selectedSessionId),
          supabase.from("attendance").select("*").eq("session_id", selectedSessionId),
        ]);

        if (partRes.error) throw partRes.error;
        if (attRes.error) throw attRes.error;

        const partRows = (partRes.data ?? []) as SessionParticipant[];
        const attRows = (attRes.data ?? []) as AttendanceRecord[];
        const clientIds = partRows.map((p) => p.client_id);

        let clientProfiles: Profile[] = [];
        const batchNameByClient = new Map<string, string>();
        const cycleCountsByClient = new Map<string, number>();
        if (clientIds.length > 0) {
          const [profRes, periodsRes, batchesRes, presentAttRes, validSessRes] =
            await Promise.all([
              supabase
                .from("profiles")
                .select("*")
                .in("id", clientIds)
                .order("full_name", { ascending: true }),
              supabase
                .from("membership_periods")
                .select("client_id, batch_id, end_date, start_date")
                .in("client_id", clientIds)
                .order("start_date", { ascending: false }),
              supabase.from("batches").select("id, name"),
              supabase
                .from("attendance")
                .select("client_id, session_id")
                .in("client_id", clientIds)
                .eq("status", "present"),
              supabase
                .from("sessions")
                .select("id, session_date, status")
                .neq("status", "cancelled"),
            ]);
          if (profRes.error) throw profRes.error;
          clientProfiles = (profRes.data ?? []) as Profile[];
          const bMap = new Map(
            ((batchesRes.data ?? []) as Array<{ id: string; name: string }>).map((b) => [
              b.id,
              b.name,
            ]),
          );
          const pRows = (periodsRes.data ?? []) as Array<{
            client_id: string;
            batch_id: string | null;
            end_date: string | null;
          }>;
          const sessDateMap = new Map(
            ((validSessRes.data ?? []) as Array<{ id: string; session_date: string }>).map(
              (s) => [s.id, s.session_date],
            ),
          );
          const presentAttRows = (presentAttRes.data ?? []) as Array<{
            client_id: string;
            session_id: string;
          }>;

          for (const client of clientProfiles) {
            const cid = client.id;
            const clientPeriods = pRows.filter((p) => p.client_id === cid);
            const activeP = clientPeriods.find((p) => p.end_date === null) ?? clientPeriods[0];
            if (activeP?.batch_id && bMap.has(activeP.batch_id)) {
              batchNameByClient.set(cid, bMap.get(activeP.batch_id)!);
            }
            const cycle = getClientMonthlyCycle({
              joiningDate: client.joining_date,
              cycleStartDate: client.cycle_start_date,
              cycleEndDate: client.cycle_end_date,
            });
            let count = 0;
            for (const pa of presentAttRows) {
              if (pa.client_id !== cid) continue;
              const sDate = sessDateMap.get(pa.session_id);
              if (sDate && sDate >= cycle.startDate && sDate <= cycle.endDate) {
                count += 1;
              }
            }
            cycleCountsByClient.set(cid, count);
          }
        }

        const attByClient = new Map(attRows.map((a) => [a.client_id, a]));
        const initialMap = new Map<string, DraftEntry>();
        for (const client of clientProfiles) {
          const rec = attByClient.get(client.id);
          initialMap.set(client.id, {
            status: rec ? rec.status : "unmarked",
            notes: rec?.notes ?? "",
          });
        }

        const attIds = attRows.map((a) => a.id);
        let logsList: AuditLog[] = [];
        if (attIds.length > 0) {
          const { data: logsData } = await supabase
            .from("audit_logs")
            .select("*")
            .eq("entity_type", "attendance")
            .in("entity_id", attIds)
            .order("created_at", { ascending: false })
            .limit(20);
          logsList = (logsData ?? []) as AuditLog[];
        }

        if (!active) return;
        setEligibleClients(clientProfiles);
        setClientBatchNames(batchNameByClient);
        setClientCyclePresentCounts(cycleCountsByClient);
        setSavedEntries(new Map(initialMap));
        setDraftEntries(new Map(initialMap));
        setAuditLogs(logsList);
        setSaveFailed(false);
      } catch (err) {
        if (!active) return;
        setError(toHumanErrorMessage(err, "Unable to load attendance sheet."));
      } finally {
        if (active) setSheetLoading(false);
      }
    }

    fetchSheet();
    return () => {
      active = false;
    };
  }, [selectedSessionId, sheetRefreshTick]);

  const filteredDateSessions = useMemo(() => {
    if (selectedBatchFilter === "all") return dateSessions;
    if (selectedBatchFilter === "morning" || selectedBatchFilter === "evening") {
      return dateSessions;
    }
    if (selectedBatchFilter === "none") {
      return dateSessions.filter((s) => s.batch_id === null);
    }
    const matching = dateSessions.filter((s) => s.batch_id === selectedBatchFilter);
    return matching.length > 0 ? matching : dateSessions;
  }, [dateSessions, selectedBatchFilter]);

  const activeSession = useMemo(
    () =>
      dateSessions.find((s) => s.id === selectedSessionId) ??
      filteredDateSessions[0] ??
      null,
    [dateSessions, filteredDateSessions, selectedSessionId],
  );

  const isFutureDate = selectedDate > todayIso;
  const isCancelledSession = activeSession?.status === "cancelled";
  const isReadOnly = isFutureDate || isCancelledSession || !activeSession;

  const hasUnsavedChanges = useMemo(() => {
    if (eligibleClients.length === 0) return false;
    for (const c of eligibleClients) {
      const saved = savedEntries.get(c.id) ?? { status: "unmarked", notes: "" };
      const draft = draftEntries.get(c.id) ?? { status: "unmarked", notes: "" };
      if (saved.status !== draft.status || saved.notes.trim() !== draft.notes.trim()) {
        return true;
      }
    }
    return false;
  }, [eligibleClients, savedEntries, draftEntries]);

  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const timingFilteredClients = useMemo(() => {
    if (selectedBatchFilter === "all") return eligibleClients;
    return eligibleClients.filter((client) => {
      const bName = (clientBatchNames.get(client.id) ?? "").toLowerCase();
      const matchedBatch = batches.find(
        (b) => b.name.toLowerCase() === bName,
      );
      if (selectedBatchFilter === "morning") {
        return (
          bName.includes("morning") ||
          /\bam\b/.test(bName) ||
          Boolean(matchedBatch?.start_time && matchedBatch.start_time < "12:00:00")
        );
      }
      if (selectedBatchFilter === "evening") {
        return (
          bName.includes("evening") ||
          /\bpm\b/.test(bName) ||
          Boolean(matchedBatch?.start_time && matchedBatch.start_time >= "12:00:00")
        );
      }
      if (selectedBatchFilter === "none") {
        return !clientBatchNames.has(client.id);
      }
      const targetBatch = batches.find((b) => b.id === selectedBatchFilter);
      return targetBatch ? bName === targetBatch.name.toLowerCase() : true;
    });
  }, [eligibleClients, selectedBatchFilter, clientBatchNames, batches]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return timingFilteredClients.filter((c) => {
      if (q) {
        const matchesQuery =
          c.full_name.toLowerCase().includes(q) ||
          (c.membership_id ?? "").toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }
      if (clientStatusFilter !== "all") {
        const st = draftEntries.get(c.id)?.status ?? "unmarked";
        if (clientStatusFilter === "pending" && st !== "unmarked") return false;
        if (clientStatusFilter === "present" && st !== "present") return false;
        if (clientStatusFilter === "absent" && st !== "absent") return false;
      }
      return true;
    });
  }, [timingFilteredClients, search, clientStatusFilter, draftEntries]);

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let unmarked = 0;
    for (const c of eligibleClients) {
      const status = draftEntries.get(c.id)?.status ?? "unmarked";
      if (status === "present") present += 1;
      else if (status === "absent") absent += 1;
      else unmarked += 1;
    }
    return {
      total: eligibleClients.length,
      present,
      absent,
      unmarked,
    };
  }, [eligibleClients, draftEntries]);

  function setClientStatus(clientId: string, nextStatus: LocalStatus) {
    if (isReadOnly) return;
    setDraftEntries((prev) => {
      const next = new Map(prev);
      const existing = next.get(clientId) ?? { status: "unmarked", notes: "" };
      next.set(clientId, {
        ...existing,
        status: existing.status === nextStatus ? "unmarked" : nextStatus,
      });
      return next;
    });
  }

  function setClientNotes(clientId: string, notes: string) {
    if (isReadOnly) return;
    setDraftEntries((prev) => {
      const next = new Map(prev);
      const existing = next.get(clientId) ?? { status: "unmarked", notes: "" };
      next.set(clientId, { ...existing, notes });
      return next;
    });
  }

  function handleBulkRequest(action: Exclude<BulkActionType, null>) {
    if (action === "present") {
      const hasExistingMarks = filteredClients.some((c) => {
        const st = draftEntries.get(c.id)?.status ?? "unmarked";
        return st === "absent";
      });
      if (!hasExistingMarks) {
        applyBulkAction("present");
        return;
      }
    }
    setBulkConfirm(action);
  }

  function applyBulkAction(action: Exclude<BulkActionType, null>) {
    const targets = filteredClients;
    setDraftEntries((prev) => {
      const next = new Map(prev);
      for (const client of targets) {
        const existing = next.get(client.id) ?? { status: "unmarked", notes: "" };
        next.set(client.id, {
          ...existing,
          status: action === "clear" ? "unmarked" : action,
        });
      }
      return next;
    });
    setBulkConfirm(null);
  }

  function handleNewStartTimeChange(nextTime: string) {
    setNewStartTime(nextTime);
    if (nextTime) {
      setNewSessionLabel(getDefaultSessionNameForTime(nextTime));
    }
  }

  function applySessionPeriodPreset(period: "Morning Session" | "Evening Session") {
    setNewSessionLabel(period);
    if (period === "Morning Session" && getSessionPeriodFromTime(newStartTime) !== "AM") {
      setNewStartTime("07:00");
    } else if (period === "Evening Session" && getSessionPeriodFromTime(newStartTime) !== "PM") {
      setNewStartTime("18:00");
    }
  }

  async function handleQuickCreateSessionForDate(customPreset?: "Morning Session" | "Evening Session") {
    if (newDurationHours <= 0 || newDurationHours > 12) {
      toast.error("Please select valid session hours (0.25 to 12).");
      return;
    }

    const chosenName = customPreset ?? (newSessionLabel.trim() || getDefaultSessionNameForTime(newStartTime));
    const chosenStart =
      customPreset === "Morning Session" && getSessionPeriodFromTime(newStartTime) !== "AM"
        ? "07:00"
        : customPreset === "Evening Session" && getSessionPeriodFromTime(newStartTime) !== "PM"
          ? "18:00"
          : newStartTime;
    const chosenEnd = computeEndTimeHHMM(chosenStart, newDurationHours);

    setCreatingToday(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const batchId =
        selectedBatchFilter !== "all" && selectedBatchFilter !== "none"
          ? selectedBatchFilter
          : null;
      const { data, error: rpcErr } = await supabase.rpc(
        "create_session_with_participants",
        {
          p_session_date: selectedDate,
          p_session_name: chosenName,
          p_batch_id: batchId,
          p_start_time: `${chosenStart}:00`,
          p_end_time: `${chosenEnd}:00`,
        },
      );
      if (rpcErr) throw rpcErr;
      const created = data as YogaSession;
      toast.success(
        `Created ${created.session_name} (${formatTimeDisplay(`${chosenStart}:00`)}, ${formatDurationHoursLabel(newDurationHours)}).`,
      );
      setShowNewSessionBox(false);
      await loadSessionsForDate(selectedDate, created.id);
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to create session."));
    } finally {
      setCreatingToday(false);
    }
  }

  async function handleUpdateSessionTimeAndHours() {
    if (!activeSession || editDurationHours <= 0 || editDurationHours > 12) return;
    setSavingSessionMeta(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const endHHMM = computeEndTimeHHMM(editStartTime, editDurationHours);
      const autoPeriodName = getDefaultSessionNameForTime(editStartTime);
      const shouldAutoRename =
        activeSession.session_name === "Morning Session" ||
        activeSession.session_name === "Evening Session";

      const { error: updErr } = await supabase
        .from("sessions")
        .update({
          start_time: `${editStartTime}:00`,
          end_time: `${endHHMM}:00`,
          ...(shouldAutoRename ? { session_name: autoPeriodName } : {}),
        })
        .eq("id", activeSession.id);

      if (updErr) throw updErr;
      toast.success("Session time and hours updated.");
      setEditingTimeOpen(false);
      loadSessionsForDate(selectedDate, activeSession.id);
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to update session timing."));
    } finally {
      setSavingSessionMeta(false);
    }
  }

  async function handleRefreshParticipants() {
    if (!activeSession) return;
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "refresh_session_participants",
        { p_session_id: activeSession.id },
      );
      if (rpcErr) throw rpcErr;
      toast.success(
        typeof data === "number" && data > 0
          ? `Added ${data} newly eligible member(s).`
          : "Eligible client list is already up to date.",
      );
      loadAttendanceSheet();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to refresh participants."));
    }
  }

  async function handleDeleteClientAttendance(client: Profile) {
    if (!activeSession || deletingClientId || saving || isReadOnly) return;
    const saved = savedEntries.get(client.id);

    // If not yet saved to DB, simply clear the local draft
    if (!saved || saved.status === "unmarked") {
      setDraftEntries((prev) => {
        const next = new Map(prev);
        next.set(client.id, { status: "unmarked", notes: "" });
        return next;
      });
      return;
    }

    setDeletingClientId(client.id);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("save_session_attendance", {
        p_session_id: activeSession.id,
        p_entries: [
          {
            client_id: client.id,
            status: "unmarked",
            notes: null,
          },
        ],
        p_finalize: false,
      });
      if (rpcErr) throw rpcErr;

      toast.success(`Deleted attendance entry for ${client.full_name}.`);
      loadAttendanceSheet();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to delete attendance entry."));
    } finally {
      setDeletingClientId(null);
    }
  }

  async function handleSaveAttendance(finalize: boolean) {
    if (!activeSession || saving || isReadOnly) return;
    setSaving(true);
    setSaveFailed(false);

    try {
      const supabase = getSupabaseBrowserClient();
      const entries = eligibleClients.map((client) => {
        const entry = draftEntries.get(client.id) ?? { status: "unmarked", notes: "" };
        return {
          client_id: client.id,
          status: entry.status,
          notes: entry.notes.trim() || null,
        };
      });

      const { error: rpcErr } = await supabase.rpc("save_session_attendance", {
        p_session_id: activeSession.id,
        p_entries: entries,
        p_finalize: finalize,
      });

      if (rpcErr) throw rpcErr;

      toast.success(
        finalize
          ? "Attendance saved and session finalized as completed."
          : "Attendance saved successfully.",
      );
      setFinalizeConfirmOpen(false);
      loadSessionsForDate(selectedDate, activeSession.id);
      loadAttendanceSheet();
    } catch (err) {
      setSaveFailed(true);
      toast.error(
        toHumanErrorMessage(
          err,
          "Failed to save attendance. Your changes are still preserved on screen — please retry.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  function requestDateChange(nextDate: string) {
    if (!nextDate) return;
    if (hasUnsavedChanges) {
      setPendingDateChange(nextDate);
      return;
    }
    setSelectedDate(nextDate);
  }

  const clientNameMap = useMemo(
    () => new Map(eligibleClients.map((c) => [c.id, c.full_name])),
    [eligibleClients],
  );

  if (loading) return <PageSkeleton />;
  if (error && !activeSession) return <ErrorState message={error} onRetry={() => loadSessionsForDate(selectedDate)} />;

  const isFiltered =
    search.trim().length > 0 ||
    clientStatusFilter !== "all" ||
    selectedBatchFilter !== "all";
  const bulkTargetCount = filteredClients.length;

  return (
    <div className="space-y-4 pb-32 lg:pb-24">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#39563E]">
            Attendance
          </h1>
          <p className="text-xs sm:text-sm text-[#4C5B4E]">
            Quick client marking for Morning (AM) / Evening (PM) sessions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedDate !== todayIso && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => requestDateChange(todayIso)}
            >
              Jump to Today
            </Button>
          )}
          {!isFutureDate && (
            <Button
              variant="sage"
              size="sm"
              onClick={() => setShowNewSessionBox((prev) => !prev)}
            >
              <Plus className="h-4 w-4" />
              {showNewSessionBox ? "Close New Session" : "Add AM / PM Session"}
            </Button>
          )}
        </div>
      </div>

      {/* Inline Morning (AM) / Evening (PM) Session Creator */}
      {(showNewSessionBox || (!activeSession && !isFutureDate)) && (
        <Card className="border-[#B5CBB4] bg-[#ECF3EB]/60">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#39563E]">
                Start Session for {formatDisplayDate(selectedDate)}
              </p>
              <span className="rounded-md bg-[#D1E0CE] px-2 py-0.5 text-[11px] font-semibold text-[#39563E]">
                {getSessionPeriodFromTime(newStartTime)} →{" "}
                {getDefaultSessionNameForTime(newStartTime)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-[#E6DDD0]/90 p-1">
              <button
                type="button"
                onClick={() => applySessionPeriodPreset("Morning Session")}
                className={cn(
                  "min-h-9 rounded-[11px] px-3 text-xs sm:text-sm font-semibold transition-all duration-150 cursor-pointer",
                  newSessionLabel === "Morning Session"
                    ? "bg-[#557659] text-[#F4ECE0] shadow-xs"
                    : "text-[#46634D] hover:bg-[#F4ECE0]/60",
                )}
              >
                Morning Session (AM)
              </button>
              <button
                type="button"
                onClick={() => applySessionPeriodPreset("Evening Session")}
                className={cn(
                  "min-h-9 rounded-[11px] px-3 text-xs sm:text-sm font-semibold transition-all duration-150 cursor-pointer",
                  newSessionLabel === "Evening Session"
                    ? "bg-[#557659] text-[#F4ECE0] shadow-xs"
                    : "text-[#46634D] hover:bg-[#F4ECE0]/60",
                )}
              >
                Evening Session (PM)
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="new-att-name" className="text-xs">
                  Session Name
                </Label>
                <Input
                  id="new-att-name"
                  value={newSessionLabel}
                  onChange={(e) => setNewSessionLabel(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-att-time" className="text-xs">
                  Time ({getSessionPeriodFromTime(newStartTime)})
                </Label>
                <Input
                  id="new-att-time"
                  type="time"
                  value={newStartTime}
                  onChange={(e) => handleNewStartTimeChange(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-att-hours" className="text-xs">
                  Hours Taken ({formatDurationHoursLabel(newDurationHours)})
                </Label>
                <div className="flex items-center gap-1.5">
                  {[0.5, 1, 1.5, 2].map((hr) => (
                    <button
                      key={hr}
                      type="button"
                      onClick={() => setNewDurationHours(hr)}
                      className={cn(
                        "h-11 flex-1 rounded-xl border text-xs font-medium cursor-pointer",
                        newDurationHours === hr
                          ? "border-[#39563E] bg-[#D1E0CE] text-[#39563E]"
                          : "border-[#C8B89C] bg-[#F4ECE0] text-[#4C5B4E]",
                      )}
                    >
                      {hr}h
                    </button>
                  ))}
                  <Input
                    id="new-att-hours"
                    type="number"
                    step="0.25"
                    min="0.25"
                    max="12"
                    value={newDurationHours}
                    onChange={(e) => setNewDurationHours(Number(e.target.value) || 1)}
                    className="w-16 text-xs"
                    aria-label="Custom hours taken"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-[#4C5B4E]">
                Ends at{" "}
                <strong>
                  {formatTimeDisplay(`${computeEndTimeHHMM(newStartTime, newDurationHours)}:00`)}
                </strong>
              </p>
              <Button
                size="touch"
                disabled={creatingToday}
                onClick={() => handleQuickCreateSessionForDate()}
              >
                {creatingToday ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    Create {newSessionLabel || "Session"} & Mark
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Unified Compact Date, Timing Filter & Session Controls */}
      <Card>
        <CardContent className="p-3 sm:p-4 space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="att-date" className="text-xs">
                Date
              </Label>
              <Input
                id="att-date"
                type="date"
                value={selectedDate}
                onChange={(e) => requestDateChange(e.target.value)}
                className="h-10"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="att-batch" className="text-xs">
                Filter Clients by Timing
              </Label>
              <Select
                id="att-batch"
                value={selectedBatchFilter}
                onChange={(e) => setSelectedBatchFilter(e.target.value)}
                className="h-10"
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
            </div>

            <div className="space-y-1">
              <Label htmlFor="att-session" className="text-xs">
                Session
              </Label>
              <Select
                id="att-session"
                value={activeSession?.id ?? ""}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                disabled={filteredDateSessions.length === 0}
                className="h-10"
              >
                {filteredDateSessions.length === 0 ? (
                  <option value="">No sessions on {formatDisplayDate(selectedDate)}</option>
                ) : (
                  filteredDateSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.session_name}
                      {s.start_time ? ` (${formatTimeDisplay(s.start_time)})` : ""} —{" "}
                      {s.status.toUpperCase()}
                    </option>
                  ))
                )}
              </Select>
            </div>
          </div>

          {activeSession && !sheetLoading && (
            <div className="border-t border-[#D2C3A8] pt-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#4C5B4E]">
                  {activeSession.start_time && (
                    <span className="inline-flex items-center gap-1 font-medium text-[#39563E]">
                      <Clock className="h-3.5 w-3.5 text-[#739476]" />
                      {getSessionPeriodFromTime(activeSession.start_time)} ·{" "}
                      {formatTimeDisplay(activeSession.start_time)}
                      {activeSession.end_time
                        ? ` – ${formatTimeDisplay(activeSession.end_time)}`
                        : ""}
                      {(() => {
                        const dur = computeDurationHours(
                          activeSession.start_time,
                          activeSession.end_time,
                        );
                        return dur ? ` (${formatDurationHoursLabel(dur)})` : "";
                      })()}
                    </span>
                  )}
                  <span>
                    Eligible: <strong className="text-[#263328]">{counts.total}</strong>
                  </span>
                  <span>
                    Present: <strong className="text-[#3E5B44]">{counts.present}</strong>
                  </span>
                  <span>
                    Classes / Client: <strong className="text-[#39563E]">{MONTHLY_CLASSES_PER_CLIENT}</strong>
                  </span>
                  {hasUnsavedChanges && (
                    <Badge variant="scheduled">Unsaved Changes</Badge>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {!isReadOnly && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const st = activeSession.start_time
                          ? activeSession.start_time.slice(0, 5)
                          : getCurrentTimeHHMMInTimezone(timezone);
                        const dur =
                          computeDurationHours(
                            activeSession.start_time,
                            activeSession.end_time,
                          ) ?? 1;
                        setEditStartTime(st);
                        setEditDurationHours(dur);
                        setEditingTimeOpen((prev) => !prev);
                      }}
                      className="h-8 px-2 text-xs"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {editingTimeOpen ? "Close" : "Edit Time"}
                    </Button>
                  )}
                  {activeSession.status === "scheduled" && !isFutureDate && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleRefreshParticipants}
                      title="Sync newly added or reactivated clients"
                      className="h-8 px-2 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Sync
                    </Button>
                  )}
                </div>
              </div>

              {editingTimeOpen && !isReadOnly && (
                <div className="grid grid-cols-1 gap-2.5 border-t border-[#D2C3A8] pt-2.5 sm:grid-cols-3 sm:items-end">
                  <div className="space-y-1">
                    <Label htmlFor="edit-sess-time" className="text-xs">
                      Start Time ({getSessionPeriodFromTime(editStartTime)})
                    </Label>
                    <Input
                      id="edit-sess-time"
                      type="time"
                      value={editStartTime}
                      onChange={(e) => setEditStartTime(e.target.value)}
                      className="h-9"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="edit-sess-hrs" className="text-xs">
                      Hours Taken
                    </Label>
                    <Input
                      id="edit-sess-hrs"
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="12"
                      value={editDurationHours}
                      onChange={(e) => setEditDurationHours(Number(e.target.value) || 1)}
                      className="h-9"
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={handleUpdateSessionTimeAndHours}
                    disabled={savingSessionMeta}
                    className="h-9"
                  >
                    {savingSessionMeta ? "Updating..." : "Update Time & Hours"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {!activeSession ? (
        <EmptyState
          icon={<CalendarPlus className="h-5 w-5" />}
          title={`No session found for ${formatDisplayDate(selectedDate)}`}
          description={
            isFutureDate
              ? "Schedule future sessions from the Sessions page. Attendance can only be marked on or after the class date."
              : "Use the Morning / Evening session box above to create today's class with exact time and hours taken."
          }
          action={
            !isFutureDate && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  size="touch"
                  variant="sage"
                  onClick={() => handleQuickCreateSessionForDate("Morning Session")}
                  disabled={creatingToday}
                >
                  + Morning Session (AM)
                </Button>
                <Button
                  size="touch"
                  variant="default"
                  onClick={() => handleQuickCreateSessionForDate("Evening Session")}
                  disabled={creatingToday}
                >
                  + Evening Session (PM)
                </Button>
              </div>
            )
          }
        />
      ) : sheetLoading ? (
        <PageSkeleton />
      ) : (
        <>
          {/* Alerts for Future / Cancelled / Unsaved / Failed Save */}
          {isFutureDate && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[#CBBBA0] bg-[#F2E9D7] p-3.5 text-sm text-[#685E4E]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                This session is scheduled for a future date ({formatDisplayDate(selectedDate)}). Attendance marking is locked until the class date arrives.
              </span>
            </div>
          )}

          {isCancelledSession && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] p-3.5 text-sm text-[#853535]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                This session was cancelled and cannot be edited. Cancelled sessions do not affect attendance percentages.
              </span>
            </div>
          )}

          {saveFailed && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] p-3.5 text-sm text-[#853535]"
            >
              <span>
                Attendance save did not succeed. Your local changes are still intact.
              </span>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => handleSaveAttendance(false)}
                disabled={saving}
              >
                Retry Save
              </Button>
            </div>
          )}

          {/* Fast Search, Status Filters, and Bulk Actions */}
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E887E]" />
                <Input
                  aria-label="Search eligible clients"
                  placeholder="Search client by name or ID..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-10 pl-9 text-sm"
                />
              </div>

              {!isReadOnly && hasUnsavedChanges && (
                <Button
                  size="sm"
                  onClick={() => handleSaveAttendance(false)}
                  disabled={saving}
                  className="h-10 shrink-0"
                >
                  <Save className="h-4 w-4" />
                  {saving ? "Saving..." : "Save Changes"}
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-[14px] bg-[#DFD2BA] p-1">
                {(
                  [
                    { key: "all", label: `All (${counts.total})` },
                    { key: "pending", label: `Pending (${counts.unmarked})` },
                    { key: "present", label: `Present (${counts.present})` },
                    { key: "absent", label: `Absent (${counts.absent})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setClientStatusFilter(tab.key)}
                    className={cn(
                      "rounded-[11px] px-2.5 py-1 text-xs font-semibold transition-all duration-150 cursor-pointer",
                      clientStatusFilter === tab.key
                        ? "bg-[#557659] text-[#F8F2E6] shadow-[0_1px_4px_rgba(38,51,40,0.15)]"
                        : "text-[#425244] hover:bg-[#F4ECE0]/60",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {!isReadOnly && eligibleClients.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="sage"
                    disabled={bulkTargetCount === 0}
                    onClick={() => handleBulkRequest("present")}
                    className="h-8 px-2.5 text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Mark All Present ({bulkTargetCount})
                  </Button>
                  <Button
                    size="sm"
                    variant="destructiveOutline"
                    disabled={bulkTargetCount === 0}
                    onClick={() => handleBulkRequest("absent")}
                    className="h-8 px-2 text-xs"
                  >
                    All Absent
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={bulkTargetCount === 0}
                    onClick={() => handleBulkRequest("clear")}
                    className="h-8 px-2 text-xs"
                  >
                    <Eraser className="h-3 w-3" />
                    Clear
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* High-Density Client Attendance Sheet */}
          {filteredClients.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={
                eligibleClients.length === 0
                  ? "No eligible clients for this session"
                  : "No clients match your filters"
              }
              description={
                eligibleClients.length === 0
                  ? "Add active clients or click Sync in the bar above."
                  : "Clear search or switch status filter to see clients."
              }
            />
          ) : (
            <div className="overflow-hidden rounded-[22px] border border-[#B5C6B2] bg-[#F4ECE0]/94 shadow-[0_6px_24px_-6px_rgba(38,51,40,0.12)] backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-[#B7C8B4] bg-[#D1E0CE]/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#35503A] sm:grid sm:grid-cols-[1fr_auto_220px] sm:gap-3 sm:px-4">
                <span>Client ({filteredClients.length})</span>
                <span className="hidden sm:block">Attendance</span>
                <span>Instructor Remarks</span>
              </div>

              <div className="divide-y divide-[#D2C3A8]">
                {filteredClients.map((client) => {
                  const entry = draftEntries.get(client.id) ?? {
                    status: "unmarked",
                    notes: "",
                  };
                  const cycle = getClientMonthlyCycle({
                    joiningDate: client.joining_date,
                    cycleStartDate: client.cycle_start_date,
                    cycleEndDate: client.cycle_end_date,
                  });
                  const cyclePresent = clientCyclePresentCounts.get(client.id) ?? 0;

                  return (
                    <div
                      key={client.id}
                      className={cn(
                        "px-3 py-2.5 sm:px-4 transition-colors",
                        entry.status === "present" && "bg-[#ECF3EB]/75",
                        entry.status === "absent" && "bg-[#F9F0EE]/75",
                      )}
                    >
                      <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[1fr_auto_220px] sm:items-center sm:gap-3">
                        {/* Cell 1: Client Name + ID + Cycle Meta */}
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDetailIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(client.id)) next.delete(client.id);
                                  else next.add(client.id);
                                  return next;
                                })
                              }
                              className="flex flex-wrap items-center gap-1.5 min-w-0 text-left cursor-pointer"
                              title="Tap for details"
                            >
                              <span className="font-semibold text-sm text-[#39563E] truncate">
                                {client.full_name}
                              </span>
                              <span className="rounded bg-[#DFD3BA]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#39563E]">
                                {client.membership_id}
                              </span>
                              <span className="inline-flex items-center text-[10px] text-[#4C5B4E]">
                                {expandedDetailIds.has(client.id) ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </span>
                            </button>

                            {entry.status !== "unmarked" && (
                              <Badge
                                variant={entry.status === "present" ? "present" : "absent"}
                                className="sm:hidden shrink-0 text-[10px] px-2 py-0"
                              >
                                {entry.status.toUpperCase()}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#4C5B4E] truncate">
                            {cyclePresent}/{MONTHLY_CLASSES_PER_CLIENT} classes ·{" "}
                            {formatShortDate(cycle.startDate)}–{formatShortDate(cycle.endDate)}
                            {clientBatchNames.get(client.id)
                              ? ` · ${clientBatchNames.get(client.id)}`
                              : ""}
                          </p>
                        </div>

                        {/* Cell 2: Present / Absent / Delete Buttons */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => setClientStatus(client.id, "present")}
                            aria-pressed={entry.status === "present"}
                            className={cn(
                              "flex-1 sm:flex-none inline-flex min-h-11 sm:min-h-9 sm:h-9 min-w-[82px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50",
                              entry.status === "present"
                                ? "border-[#39563E] bg-[#39563E] text-[#F4ECE0] shadow-xs"
                                : "border-[#B5CBB4] bg-[#F4ECE0] text-[#39563E] hover:bg-[#D1E0CE]",
                            )}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Present
                          </button>

                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => setClientStatus(client.id, "absent")}
                            aria-pressed={entry.status === "absent"}
                            className={cn(
                              "flex-1 sm:flex-none inline-flex min-h-11 sm:min-h-9 sm:h-9 min-w-[82px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50",
                              entry.status === "absent"
                                ? "border-[#B85C5C] bg-[#B85C5C] text-white shadow-xs"
                                : "border-[#DFC1BD] bg-[#F4ECE0] text-[#853535] hover:bg-[#F7E8E6]",
                            )}
                          >
                            <X className="h-3.5 w-3.5" />
                            Absent
                          </button>

                          {!isReadOnly && entry.status !== "unmarked" && (
                            <button
                              type="button"
                              disabled={deletingClientId === client.id}
                              title="Delete attendance"
                              aria-label={`Delete attendance for ${client.full_name}`}
                              onClick={() => handleDeleteClientAttendance(client)}
                              className="inline-flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-[#DFC1BD] bg-[#F4ECE0] text-[#853535] hover:bg-[#F7E8E6] cursor-pointer disabled:opacity-50"
                            >
                              {deletingClientId === client.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                        </div>

                        {/* Cell 3: Inline Instructor Remarks */}
                        <div>
                          <Input
                            id={`remarks-${client.id}`}
                            disabled={isReadOnly}
                            value={entry.notes}
                            onChange={(e) => setClientNotes(client.id, e.target.value)}
                            placeholder="Instructor remarks..."
                            aria-label={`Instructor remarks for ${client.full_name}`}
                            className="h-10 text-base sm:h-9 sm:text-xs"
                          />
                        </div>
                      </div>

                      {expandedDetailIds.has(client.id) && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C8B89D] bg-[#E6DAC4] px-3 py-1.5 text-xs text-[#4C5B4E]">
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            <span>
                              Phone: <strong className="text-[#263328]">{client.phone ?? "—"}</strong>
                            </span>
                            <span>
                              Start – End:{" "}
                              <strong className="text-[#263328]">
                                {formatDisplayDate(cycle.startDate)} – {formatDisplayDate(cycle.endDate)}
                              </strong>
                            </span>
                            <span>
                              Fee:{" "}
                              <strong className="text-[#263328]">
                                {client.monthly_fee !== null && client.monthly_fee !== undefined
                                  ? `₹${client.monthly_fee}`
                                  : "—"}
                              </strong>
                            </span>
                            <span className="truncate">{client.email}</span>
                          </div>
                          <Link
                            href={`/admin/clients/detail?id=${client.id}`}
                            className="font-medium text-[#39563E] hover:underline"
                          >
                            Full Profile →
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Collapsible Session Audit History */}
          {auditLogs.length > 0 && (
            <Card>
              <CardHeader className="py-3 px-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-[#739476]" />
                    <CardTitle className="text-sm">
                      Attendance Change History ({auditLogs.length})
                    </CardTitle>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAuditHistory((prev) => !prev)}
                  >
                    {showAuditHistory ? "Hide" : "Show"}
                  </Button>
                </div>
              </CardHeader>
              {showAuditHistory && (
                <CardContent className="space-y-2 pt-0">
                  {auditLogs.map((log) => {
                    const vals = log.new_values ?? log.previous_values ?? {};
                    const cid = typeof vals.client_id === "string" ? vals.client_id : "";
                    const statusLabel =
                      typeof log.new_values?.status === "string"
                        ? log.new_values.status.toUpperCase()
                        : "CLEARED";
                    return (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#E6DAC4] px-3 py-2 text-xs"
                      >
                        <span>
                          <strong>{clientNameMap.get(cid) ?? "Member"}</strong>:{" "}
                          {log.action.replace("attendance_", "").toUpperCase()} →{" "}
                          <strong>{statusLabel}</strong>
                        </span>
                        <span className="text-[#4C5B4E]">
                          {formatDateTimeDisplay(log.created_at)}
                        </span>
                      </div>
                    );
                  })}
                </CardContent>
              )}
            </Card>
          )}

          {/* Sticky Save Bar */}
          {!isReadOnly && eligibleClients.length > 0 && (
            <div className="no-print sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4 z-20 rounded-[20px] border border-[#9EB59D] bg-[#D5E2D1]/95 p-3 shadow-[0_12px_32px_-8px_rgba(38,51,40,0.22)] backdrop-blur-xl">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-[#4C5B4E]">
                  <strong>{counts.present}</strong> Present ·{" "}
                  <strong>{MONTHLY_CLASSES_PER_CLIENT}</strong> Total Classes / Client
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="touch"
                    variant="default"
                    disabled={saving}
                    onClick={() => handleSaveAttendance(false)}
                    className="flex-1 sm:flex-none"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4" />
                        Save Attendance
                      </>
                    )}
                  </Button>
                  {activeSession.status !== "completed" && (
                    <Button
                      size="touch"
                      variant="sage"
                      disabled={saving}
                      onClick={() => setFinalizeConfirmOpen(true)}
                      className="flex-1 sm:flex-none"
                    >
                      Finalize Session
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Bulk Action Confirmation */}
      <ConfirmDialog
        open={bulkConfirm !== null}
        onOpenChange={(open) => !open && setBulkConfirm(null)}
        title={
          bulkConfirm === "present"
            ? `Mark ${bulkTargetCount} ${isFiltered ? "filtered" : "eligible"} client(s) Present?`
            : bulkConfirm === "absent"
              ? `Mark ${bulkTargetCount} ${isFiltered ? "filtered" : "eligible"} client(s) Absent?`
              : `Clear marks for ${bulkTargetCount} ${isFiltered ? "filtered" : "eligible"} client(s)?`
        }
        description={`This updates ${
          isFiltered ? "only the currently filtered clients" : "all eligible clients in this session"
        } on screen. Click Save Attendance afterward to persist changes to the database.`}
        confirmLabel="Apply Bulk Change"
        destructive={bulkConfirm === "clear" || bulkConfirm === "absent"}
        onConfirm={() => {
          if (bulkConfirm) applyBulkAction(bulkConfirm);
        }}
      />

      {/* Finalize Session Confirmation */}
      <ConfirmDialog
        open={finalizeConfirmOpen}
        onOpenChange={setFinalizeConfirmOpen}
        title={`Save & Finalize "${activeSession?.session_name}"?`}
        description="Finalizing will save attendance marks and mark this session as Completed."
        confirmLabel="Save & Finalize"
        isLoading={saving}
        onConfirm={() => handleSaveAttendance(true)}
      />

      {/* Unsaved Changes Guard for Date Switching */}
      <ConfirmDialog
        open={pendingDateChange !== null}
        onOpenChange={(open) => !open && setPendingDateChange(null)}
        title="Discard unsaved attendance changes?"
        description="You have unsaved attendance marks for the current session. Switching dates now will discard those edits."
        confirmLabel="Discard & Switch Date"
        destructive
        onConfirm={() => {
          if (pendingDateChange) {
            setSelectedDate(pendingDateChange);
            setPendingDateChange(null);
          }
        }}
      />
    </div>
  );
}

export default function AdminAttendancePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AttendancePageContent />
    </Suspense>
  );
}
