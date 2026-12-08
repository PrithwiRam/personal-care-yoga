import {
  MONTHLY_CLASSES_PER_CLIENT,
  type AttendanceDisplayStatus,
  type AttendanceRecord,
  type ClientAttendanceSummary,
  type MembershipPeriod,
  type SessionParticipant,
  type YogaSession,
} from "@/types/database";

export function addOneMonthIso(dateIso: string): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  if ([y, m, d].some((n) => Number.isNaN(n))) return dateIso;
  const targetYear = m === 12 ? y + 1 : y;
  const targetMonth = m === 12 ? 1 : m + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDay);
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function getClientMonthlyCycle(params: {
  joiningDate: string;
  cycleStartDate?: string | null;
  cycleEndDate?: string | null;
}): {
  startDate: string;
  endDate: string;
  totalClasses: number;
} {
  const startDate = params.cycleStartDate || params.joiningDate;
  const endDate = params.cycleEndDate || addOneMonthIso(startDate);
  return {
    startDate,
    endDate,
    totalClasses: MONTHLY_CLASSES_PER_CLIENT,
  };
}

export interface AttendanceCalculationInput {
  clientId: string;
  joiningDate: string;
  todayIso: string;
  sessions: YogaSession[];
  participants: SessionParticipant[];
  attendance: AttendanceRecord[];
  membershipPeriods?: MembershipPeriod[];
  startDate?: string;
  endDate?: string;
}

export function isDateWithinMembershipPeriods(
  dateIso: string,
  periods: MembershipPeriod[],
): boolean {
  return periods.some(
    (period) =>
      period.start_date <= dateIso &&
      (period.end_date === null || period.end_date >= dateIso),
  );
}

export function formatAttendancePercentage(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "N/A";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function calculateClientAttendanceSummary(
  input: AttendanceCalculationInput,
): ClientAttendanceSummary {
  const participantSessionIds = new Set(
    input.participants
      .filter((p) => p.client_id === input.clientId)
      .map((p) => p.session_id),
  );

  const attendanceBySession = new Map<string, AttendanceRecord>();
  for (const record of input.attendance) {
    if (record.client_id === input.clientId) {
      attendanceBySession.set(record.session_id, record);
    }
  }

  let eligibleCompletedSessions = 0;
  let presentCount = 0;
  let absentCount = 0;
  let unmarkedCount = 0;

  for (const session of input.sessions) {
    // Rule 1 & 3: Count only completed sessions (never scheduled or cancelled)
    if (session.status !== "completed") continue;
    // Rule 2: Do not count future sessions
    if (session.session_date > input.todayIso) continue;
    // Rule 4: Do not count sessions before joining date
    if (session.session_date < input.joiningDate) continue;
    // Optional report range filter
    if (input.startDate && session.session_date < input.startDate) continue;
    if (input.endDate && session.session_date > input.endDate) continue;
    // Eligibility snapshot check
    if (!participantSessionIds.has(session.id)) continue;
    // Rule 5 & 6: Respect active membership periods if provided
    if (
      input.membershipPeriods &&
      input.membershipPeriods.length > 0 &&
      !isDateWithinMembershipPeriods(session.session_date, input.membershipPeriods)
    ) {
      continue;
    }

    eligibleCompletedSessions += 1;
    const record = attendanceBySession.get(session.id);
    if (!record) {
      // Rule 7 & 8: Unmarked must never automatically be treated as absent
      unmarkedCount += 1;
    } else if (record.status === "present") {
      presentCount += 1;
    } else if (record.status === "absent") {
      absentCount += 1;
    }
  }

  const markedCount = presentCount + absentCount;

  // Rule 9 & 10: Never divide by zero; return null (rendered as N/A) when unmarked
  const attendancePercentage =
    markedCount === 0
      ? null
      : Math.round((presentCount / markedCount) * 10000) / 100;

  const markingCompleteness =
    eligibleCompletedSessions === 0
      ? null
      : Math.round((markedCount / eligibleCompletedSessions) * 10000) / 100;

  return {
    eligibleCompletedSessions,
    presentCount,
    absentCount,
    markedCount,
    unmarkedCount,
    attendancePercentage,
    markingCompleteness,
  };
}

export function resolveSessionDisplayStatus(params: {
  session: YogaSession;
  isEligible: boolean;
  record?: AttendanceRecord;
}): AttendanceDisplayStatus {
  if (params.session.status === "cancelled") {
    return "cancelled";
  }
  if (!params.isEligible) {
    return "ineligible";
  }
  if (params.record?.status === "present") return "present";
  if (params.record?.status === "absent") return "absent";
  return "unmarked";
}

export function toRegisterSymbol(status: AttendanceDisplayStatus): string {
  switch (status) {
    case "present":
      return "P";
    case "absent":
      return "A";
    case "unmarked":
      return "U";
    case "cancelled":
      return "C";
    case "ineligible":
      return "-";
  }
}
