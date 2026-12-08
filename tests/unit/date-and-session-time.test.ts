import { describe, expect, it } from "vitest";
import {
  computeDurationHours,
  computeEndTimeHHMM,
  formatDurationHoursLabel,
  getDefaultSessionNameForTime,
  getSessionPeriodFromTime,
} from "@/lib/utils/date";

describe("Session AM/PM period & duration hours helpers", () => {
  it("classifies AM times as Morning Session and PM times as Evening Session", () => {
    expect(getSessionPeriodFromTime("06:30")).toBe("AM");
    expect(getDefaultSessionNameForTime("06:30")).toBe("Morning Session");
    expect(getDefaultSessionNameForTime("11:59")).toBe("Morning Session");

    expect(getSessionPeriodFromTime("12:00")).toBe("PM");
    expect(getDefaultSessionNameForTime("12:00")).toBe("Evening Session");
    expect(getDefaultSessionNameForTime("18:30")).toBe("Evening Session");
  });

  it("computes end time and duration hours cleanly without crossing midnight", () => {
    expect(computeEndTimeHHMM("07:00", 1)).toBe("08:00");
    expect(computeEndTimeHHMM("18:00", 1.5)).toBe("19:30");
    expect(computeEndTimeHHMM("23:30", 2)).toBe("23:59");

    expect(computeDurationHours("07:00:00", "08:30:00")).toBe(1.5);
    expect(formatDurationHoursLabel(1)).toBe("1 hr");
    expect(formatDurationHoursLabel(1.5)).toBe("1.5 hrs");
    expect(formatDurationHoursLabel(0.5)).toBe("30 mins");
  });
});
