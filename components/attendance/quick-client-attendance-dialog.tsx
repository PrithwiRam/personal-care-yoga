"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Clock, ExternalLink, Loader2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  computeEndTimeHHMM,
  formatDisplayDate,
  formatDurationHoursLabel,
  formatTimeDisplay,
  getCurrentTimeHHMMInTimezone,
  getDefaultSessionNameForTime,
  getSessionPeriodFromTime,
} from "@/lib/utils/date";
import { toHumanErrorMessage } from "@/lib/utils/errors";
import { cn } from "@/lib/utils/cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import type { ClientAttendanceSummary, Profile, YogaSession } from "@/types/database";

const DURATION_PRESETS = [0.5, 1, 1.5, 2];

export interface DashboardClientRow extends Profile {
  batchName: string | null;
  monthlySummary: ClientAttendanceSummary;
  cycleStartDate: string;
  cycleEndDate: string;
  totalClasses: number;
  todayStatus: "present" | "absent" | "unmarked" | "none";
  todaySessionId: string | null;
}

export function QuickClientAttendanceDialog({
  client,
  open,
  onOpenChange,
  todayIso,
  timezone,
  existingDateSessions,
  onSaved,
}: {
  client: DashboardClientRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  todayIso: string;
  timezone: string;
  existingDateSessions: YogaSession[];
  onSaved: () => void;
}) {
  const initialTime = getCurrentTimeHHMMInTimezone(timezone);
  const [sessionDate, setSessionDate] = useState(todayIso);
  const [startTime, setStartTime] = useState(initialTime);
  const [sessionType, setSessionType] = useState<"Morning Session" | "Evening Session">(
    () => getDefaultSessionNameForTime(initialTime),
  );
  const [durationHours, setDurationHours] = useState<number>(1);
  const [status, setStatus] = useState<"present" | "absent">("present");
  const [notes, setNotes] = useState("");
  const [markCompleted, setMarkCompleted] = useState(true);
  const [saving, setSaving] = useState(false);

  if (!client) return null;

  const periodAmPm = getSessionPeriodFromTime(startTime);
  const endTimeHHMM = computeEndTimeHHMM(startTime, durationHours);
  const durationLabel = formatDurationHoursLabel(durationHours);
  const isFuture = sessionDate > todayIso;

  function handleTimeChange(nextTime: string) {
    setStartTime(nextTime);
    if (nextTime) {
      setSessionType(getDefaultSessionNameForTime(nextTime));
    }
  }

  function selectPeriodPreset(target: "Morning Session" | "Evening Session") {
    setSessionType(target);
    const currentPeriod = getSessionPeriodFromTime(startTime);
    if (target === "Morning Session" && currentPeriod !== "AM") {
      setStartTime("07:00");
    } else if (target === "Evening Session" && currentPeriod !== "PM") {
      setStartTime("18:00");
    }
  }

  async function handleSave() {
    if (!client || saving || isFuture || !client.is_active) return;
    if (durationHours <= 0 || durationHours > 12) {
      toast.error("Please enter session hours between 0.25 and 12.");
      return;
    }

    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const startTimeSql = `${startTime}:00`;
      const endTimeSql = `${endTimeHHMM}:00`;

      // Reuse an existing non-cancelled session on that date matching Morning/Evening Session (general)
      let targetSession = existingDateSessions.find(
        (s) =>
          s.session_date === sessionDate &&
          s.status !== "cancelled" &&
          s.batch_id === null &&
          s.session_name.trim().toLowerCase() === sessionType.toLowerCase(),
      );

      if (!targetSession) {
        const { data: queryMatch } = await supabase
          .from("sessions")
          .select("*")
          .eq("session_date", sessionDate)
          .neq("status", "cancelled")
          .is("batch_id", null)
          .ilike("session_name", sessionType)
          .maybeSingle();
        if (queryMatch) {
          targetSession = queryMatch as YogaSession;
        }
      }

      if (!targetSession) {
        const { data: created, error: createErr } = await supabase.rpc(
          "create_session_with_participants",
          {
            p_session_date: sessionDate,
            p_session_name: sessionType,
            p_batch_id: null,
            p_start_time: startTimeSql,
            p_end_time: endTimeSql,
          },
        );
        if (createErr) throw createErr;
        targetSession = created as YogaSession;
      } else {
        await supabase
          .from("sessions")
          .update({
            start_time: startTimeSql,
            end_time: endTimeSql,
          })
          .eq("id", targetSession.id);
      }

      // Ensure client is included in session_participants (e.g. if created earlier today)
      await supabase.rpc("refresh_session_participants", {
        p_session_id: targetSession.id,
      });

      const { error: saveErr } = await supabase.rpc("save_session_attendance", {
        p_session_id: targetSession.id,
        p_entries: [
          {
            client_id: client.id,
            status,
            notes: notes.trim() || null,
          },
        ],
        p_finalize: markCompleted,
      });

      if (saveErr) throw saveErr;

      toast.success(
        `Marked ${client.full_name} ${status.toUpperCase()} for ${sessionType} (${formatTimeDisplay(startTimeSql)}, ${durationLabel}).`,
      );
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to save client attendance."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTodayAttendance() {
    if (!client || !client.todaySessionId || saving) return;
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: delErr } = await supabase.rpc("save_session_attendance", {
        p_session_id: client.todaySessionId,
        p_entries: [
          {
            client_id: client.id,
            status: "unmarked",
            notes: null,
          },
        ],
        p_finalize: false,
      });
      if (delErr) throw delErr;
      toast.success(`Removed today's attendance entry for ${client.full_name}.`);
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast.error(toHumanErrorMessage(err, "Unable to delete attendance entry."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{client.full_name}</DialogTitle>
            <span className="rounded-md bg-[#DFD3BA] px-2 py-0.5 font-mono text-xs font-semibold text-[#39563E]">
              {client.membership_id}
            </span>
            <Badge variant={client.is_active ? "active" : "inactive"}>
              {client.is_active ? "Active" : "Inactive"}
            </Badge>
          </div>
          <DialogDescription>
            Member short details and quick session attendance marking
          </DialogDescription>
        </DialogHeader>

        {/* Client Short Details */}
        <div className="rounded-xl border border-[#C4B397] bg-[#F4ECE0] p-3.5 text-xs space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="text-[#4C5B4E] block">Phone</span>
              <span className="font-medium text-[#263328]">{client.phone ?? "—"}</span>
            </div>
            <div>
              <span className="text-[#4C5B4E] block">Session Timing</span>
              <span className="font-medium text-[#263328]">
                {client.batchName ?? "General"}
              </span>
            </div>
            <div>
              <span className="text-[#4C5B4E] block">Start – End Date</span>
              <span className="font-medium text-[#263328]">
                {formatDisplayDate(client.cycleStartDate)} – {formatDisplayDate(client.cycleEndDate)}
              </span>
            </div>
            <div>
              <span className="text-[#4C5B4E] block">Total Classes</span>
              <span className="font-semibold text-[#39563E]">
                {client.monthlySummary.presentCount} / {client.totalClasses}
              </span>
            </div>
            <div>
              <span className="text-[#4C5B4E] block">Monthly Fee</span>
              <span className="font-medium text-[#263328]">
                {client.monthly_fee !== null && client.monthly_fee !== undefined
                  ? `₹${client.monthly_fee}`
                  : "—"}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-[#D2C3A8] pt-2">
            <span className="text-[#4C5B4E] truncate">{client.email}</span>
            <Link
              href={`/admin/clients/detail?id=${client.id}`}
              className="inline-flex items-center gap-1 font-medium text-[#39563E] hover:underline shrink-0"
            >
              Full Profile
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {!client.is_active ? (
          <div className="rounded-xl border border-[#DFC1BD] bg-[#F7E8E6] p-3 text-sm text-[#853535]">
            This member is inactive. Reactivate them in the Clients page before recording new attendance.
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Session Period Toggle (Morning AM / Evening PM) */}
            <div className="space-y-1.5">
              <Label>Session Period (Auto-detected from AM / PM)</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => selectPeriodPreset("Morning Session")}
                  className={cn(
                    "min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors cursor-pointer",
                    sessionType === "Morning Session"
                      ? "border-[#39563E] bg-[#39563E] text-white"
                      : "border-[#C8B89C] bg-[#F4ECE0] text-[#39563E] hover:bg-[#D1E0CE]",
                  )}
                >
                  Morning Session (AM)
                </button>
                <button
                  type="button"
                  onClick={() => selectPeriodPreset("Evening Session")}
                  className={cn(
                    "min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors cursor-pointer",
                    sessionType === "Evening Session"
                      ? "border-[#39563E] bg-[#39563E] text-white"
                      : "border-[#C8B89C] bg-[#F4ECE0] text-[#39563E] hover:bg-[#D1E0CE]",
                  )}
                >
                  Evening Session (PM)
                </button>
              </div>
            </div>

            {/* Date, Start Time, Hours Taken */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="quick-date">Date</Label>
                <Input
                  id="quick-date"
                  type="date"
                  max={todayIso}
                  value={sessionDate}
                  onChange={(e) => setSessionDate(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label htmlFor="quick-time">Session Time</Label>
                  <span className="rounded bg-[#D1E0CE] px-1.5 py-0.5 text-[10px] font-semibold text-[#39563E]">
                    {periodAmPm} → {sessionType === "Morning Session" ? "Morning" : "Evening"}
                  </span>
                </div>
                <Input
                  id="quick-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => handleTimeChange(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="quick-hours">Hours Taken (Duration)</Label>
                <span className="inline-flex items-center gap-1 text-xs text-[#4C5B4E]">
                  <Clock className="h-3 w-3" />
                  {formatTimeDisplay(`${startTime}:00`)} –{" "}
                  {formatTimeDisplay(`${endTimeHHMM}:00`)} ({durationLabel})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {DURATION_PRESETS.map((hr) => (
                  <button
                    key={hr}
                    type="button"
                    onClick={() => setDurationHours(hr)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer",
                      durationHours === hr
                        ? "border-[#39563E] bg-[#D1E0CE] text-[#39563E]"
                        : "border-[#C8B89C] bg-[#F4ECE0] text-[#4C5B4E] hover:bg-[#E6DAC4]",
                    )}
                  >
                    {formatDurationHoursLabel(hr)}
                  </button>
                ))}
                <Input
                  id="quick-hours"
                  type="number"
                  step="0.25"
                  min="0.25"
                  max="12"
                  value={durationHours}
                  onChange={(e) => setDurationHours(Number(e.target.value) || 1)}
                  className="h-8 w-20 text-xs"
                  aria-label="Custom hours"
                />
              </div>
            </div>

            {/* Present / Absent */}
            <div className="space-y-1.5">
              <Label>Mark Attendance</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStatus("present")}
                  aria-pressed={status === "present"}
                  className={cn(
                    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-all cursor-pointer",
                    status === "present"
                      ? "border-[#39563E] bg-[#39563E] text-white"
                      : "border-[#B5CBB4] bg-[#F4ECE0] text-[#39563E] hover:bg-[#D1E0CE]",
                  )}
                >
                  <Check className="h-4 w-4" />
                  Present
                </button>
                <button
                  type="button"
                  onClick={() => setStatus("absent")}
                  aria-pressed={status === "absent"}
                  className={cn(
                    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-all cursor-pointer",
                    status === "absent"
                      ? "border-[#B85C5C] bg-[#B85C5C] text-white"
                      : "border-[#DFC1BD] bg-[#F4ECE0] text-[#853535] hover:bg-[#F7E8E6]",
                  )}
                >
                  <X className="h-4 w-4" />
                  Absent
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="quick-notes">Instructor Remarks (optional)</Label>
              <Input
                id="quick-notes"
                placeholder="e.g., Attended 1 hour Hatha session or absence reason"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#4C5B4E] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={markCompleted}
                onChange={(e) => setMarkCompleted(e.target.checked)}
                className="h-4 w-4 accent-[#39563E]"
              />
              <span>Mark session as completed</span>
            </label>

            {isFuture && (
              <p className="text-xs text-[#853535]">
                Attendance cannot be recorded for a future date.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {client.todaySessionId &&
          (client.todayStatus === "present" || client.todayStatus === "absent") ? (
            <Button
              type="button"
              variant="outline"
              onClick={handleDeleteTodayAttendance}
              disabled={saving}
              className="text-[#853535] border-[#DFC1BD] hover:bg-[#F7E8E6]"
            >
              <Trash2 className="h-4 w-4" />
              Delete Attendance
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Close
            </Button>
            {client.is_active && (
              <Button onClick={handleSave} disabled={saving || isFuture}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  "Save Attendance"
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
