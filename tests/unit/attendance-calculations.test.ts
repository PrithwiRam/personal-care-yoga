import { describe, expect, it } from "vitest";
import {
  addOneMonthIso,
  calculateClientAttendanceSummary,
  formatAttendancePercentage,
  getClientMonthlyCycle,
  resolveSessionDisplayStatus,
  toRegisterSymbol,
} from "@/lib/attendance/calculations";
import type {
  AttendanceRecord,
  MembershipPeriod,
  SessionParticipant,
  YogaSession,
} from "@/types/database";

const CLIENT_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "99999999-9999-4999-8999-999999999999";

function makeSession(overrides: Partial<YogaSession>): YogaSession {
  return {
    id: overrides.id ?? "s1",
    session_date: overrides.session_date ?? "2026-12-01",
    session_name: overrides.session_name ?? "Morning Yoga",
    batch_id: overrides.batch_id ?? null,
    start_time: overrides.start_time ?? "07:00:00",
    end_time: overrides.end_time ?? "08:00:00",
    status: overrides.status ?? "completed",
    created_by: ADMIN_ID,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

function makeParticipant(sessionId: string): SessionParticipant {
  return {
    id: `part-${sessionId}`,
    session_id: sessionId,
    client_id: CLIENT_ID,
    created_at: "2026-12-01T00:00:00Z",
  };
}

function makeAttendance(
  sessionId: string,
  status: "present" | "absent",
): AttendanceRecord {
  return {
    id: `att-${sessionId}`,
    session_id: sessionId,
    client_id: CLIENT_ID,
    status,
    notes: null,
    marked_by: ADMIN_ID,
    marked_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
  };
}

describe("Attendance calculation rules", () => {
  it("calculates attendance percentage from completed eligible marked sessions only", () => {
    const sessions = [
      makeSession({ id: "s1", session_date: "2026-12-01", status: "completed" }),
      makeSession({ id: "s2", session_date: "2026-12-02", status: "completed" }),
      makeSession({ id: "s3", session_date: "2026-12-03", status: "completed" }),
      makeSession({ id: "s4", session_date: "2026-12-04", status: "cancelled" }),
      makeSession({ id: "s5", session_date: "2026-12-05", status: "scheduled" }),
      makeSession({ id: "s6", session_date: "2026-12-10", status: "completed" }), // future
    ];
    const participants = sessions.map((s) => makeParticipant(s.id));
    const attendance = [
      makeAttendance("s1", "present"),
      makeAttendance("s2", "present"),
      makeAttendance("s3", "absent"),
      makeAttendance("s4", "absent"), // cancelled session must be ignored
    ];

    const summary = calculateClientAttendanceSummary({
      clientId: CLIENT_ID,
      joiningDate: "2026-12-01",
      todayIso: "2026-12-07",
      sessions,
      participants,
      attendance,
    });

    expect(summary.eligibleCompletedSessions).toBe(3);
    expect(summary.presentCount).toBe(2);
    expect(summary.absentCount).toBe(1);
    expect(summary.markedCount).toBe(3);
    expect(summary.unmarkedCount).toBe(0);
    expect(summary.attendancePercentage).toBeCloseTo(66.67, 2);
    expect(summary.markingCompleteness).toBe(100);
  });

  it("never treats unmarked sessions as absent and returns null percentage when unmarked", () => {
    const sessions = [
      makeSession({ id: "s1", session_date: "2026-12-01", status: "completed" }),
      makeSession({ id: "s2", session_date: "2026-12-02", status: "completed" }),
    ];
    const participants = sessions.map((s) => makeParticipant(s.id));

    const summary = calculateClientAttendanceSummary({
      clientId: CLIENT_ID,
      joiningDate: "2026-12-01",
      todayIso: "2026-12-07",
      sessions,
      participants,
      attendance: [],
    });

    expect(summary.eligibleCompletedSessions).toBe(2);
    expect(summary.presentCount).toBe(0);
    expect(summary.absentCount).toBe(0);
    expect(summary.unmarkedCount).toBe(2);
    expect(summary.attendancePercentage).toBeNull();
    expect(summary.markingCompleteness).toBe(0);
    expect(formatAttendancePercentage(summary.attendancePercentage)).toBe("N/A");
  });

  it("excludes sessions before joining date and outside membership periods", () => {
    const sessions = [
      makeSession({ id: "before-join", session_date: "2026-11-20", status: "completed" }),
      makeSession({ id: "active-1", session_date: "2026-12-02", status: "completed" }),
      makeSession({ id: "inactive-gap", session_date: "2026-12-04", status: "completed" }),
      makeSession({ id: "reactivated", session_date: "2026-12-06", status: "completed" }),
    ];
    const participants = sessions.map((s) => makeParticipant(s.id));
    const attendance = [
      makeAttendance("before-join", "absent"),
      makeAttendance("active-1", "present"),
      makeAttendance("inactive-gap", "absent"),
      makeAttendance("reactivated", "present"),
    ];
    const membershipPeriods: MembershipPeriod[] = [
      {
        id: "mp1",
        client_id: CLIENT_ID,
        batch_id: null,
        start_date: "2026-12-01",
        end_date: "2026-12-03",
        created_at: "",
        updated_at: "",
      },
      {
        id: "mp2",
        client_id: CLIENT_ID,
        batch_id: null,
        start_date: "2026-12-06",
        end_date: null,
        created_at: "",
        updated_at: "",
      },
    ];

    const summary = calculateClientAttendanceSummary({
      clientId: CLIENT_ID,
      joiningDate: "2026-12-01",
      todayIso: "2026-12-07",
      sessions,
      participants,
      attendance,
      membershipPeriods,
    });

    expect(summary.eligibleCompletedSessions).toBe(2);
    expect(summary.presentCount).toBe(2);
    expect(summary.absentCount).toBe(0);
    expect(summary.attendancePercentage).toBe(100);
  });

  it("resolves register symbols accurately", () => {
    expect(
      toRegisterSymbol(
        resolveSessionDisplayStatus({
          session: makeSession({ status: "completed" }),
          isEligible: true,
          record: makeAttendance("s1", "present"),
        }),
      ),
    ).toBe("P");

    expect(
      toRegisterSymbol(
        resolveSessionDisplayStatus({
          session: makeSession({ status: "completed" }),
          isEligible: true,
          record: makeAttendance("s1", "absent"),
        }),
      ),
    ).toBe("A");

    expect(
      toRegisterSymbol(
        resolveSessionDisplayStatus({
          session: makeSession({ status: "completed" }),
          isEligible: true,
        }),
      ),
    ).toBe("U");

    expect(
      toRegisterSymbol(
        resolveSessionDisplayStatus({
          session: makeSession({ status: "cancelled" }),
          isEligible: true,
        }),
      ),
    ).toBe("C");

    expect(
      toRegisterSymbol(
        resolveSessionDisplayStatus({
          session: makeSession({ status: "completed" }),
          isEligible: false,
        }),
      ),
    ).toBe("-");
  });

  it("computes client 1-month cycle dates (e.g., June 1 to July 1) with 12 classes limit", () => {
    expect(addOneMonthIso("2026-06-01")).toBe("2026-07-01");
    expect(addOneMonthIso("2026-01-31")).toBe("2026-02-28");

    const juneCycle = getClientMonthlyCycle({ joiningDate: "2026-06-01" });
    expect(juneCycle).toEqual({
      startDate: "2026-06-01",
      endDate: "2026-07-01",
      totalClasses: 12,
    });

    const explicitCycle = getClientMonthlyCycle({
      joiningDate: "2026-05-01",
      cycleStartDate: "2026-06-15",
      cycleEndDate: "2026-07-15",
    });
    expect(explicitCycle).toEqual({
      startDate: "2026-06-15",
      endDate: "2026-07-15",
      totalClasses: 12,
    });
  });
});
