import { describe, expect, it } from "vitest";
import { buildCsvContent, sanitizeCsvCell } from "@/lib/reports/csv";
import { generateClientTemporaryPassword } from "@/lib/utils/password";
import {
  batchSchema,
  createClientSchema,
  sessionSchema,
  strongPasswordSchema,
} from "@/lib/validation/schemas";

describe("CSV export sanitization & formula injection protection", () => {
  it("neutralizes dangerous spreadsheet formula prefixes", () => {
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeCsvCell("+1+1")).toBe("'+1+1");
    expect(sanitizeCsvCell("-10")).toBe("'-10");
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell("\t=1+1")).toBe("'\t=1+1");
    expect(sanitizeCsvCell("\r=1+1")).toBe(`"'\r=1+1"`);
  });

  it("escapes quotes, commas, and newlines cleanly", () => {
    const csv = buildCsvContent(
      ["Name", "Notes"],
      [[`Sharma, "Ananya"`, "Line 1\nLine 2"]],
    );
    expect(csv).toBe(`Name,Notes\r\n"Sharma, ""Ananya""","Line 1\nLine 2"`);
  });
});

describe("Validation schemas and temporary password generator", () => {
  it("generates strong temporary passwords passing strongPasswordSchema", () => {
    for (let i = 0; i < 15; i++) {
      const pw = generateClientTemporaryPassword(12);
      expect(pw.length).toBe(12);
      expect(strongPasswordSchema.safeParse(pw).success).toBe(true);
    }
  });

  it("rejects end times earlier than start times for batches and sessions", () => {
    const badBatch = batchSchema.safeParse({
      name: "Morning",
      startTime: "08:00",
      endTime: "07:00",
      isActive: true,
    });
    expect(badBatch.success).toBe(false);

    const badSession = sessionSchema.safeParse({
      sessionDate: "2026-12-07",
      sessionName: "Evening Flow",
      startTime: "19:00",
      endTime: "18:00",
    });
    expect(badSession.success).toBe(false);
  });

  it("validates client creation schema", () => {
    const valid = createClientSchema.safeParse({
      fullName: "Meera Nair",
      email: "meera@example.com",
      phone: "+91 9876543210",
      joiningDate: "2026-06-01",
      cycleEndDate: "2026-07-01",
      monthlyFee: "1500",
      batchId: "",
      temporaryPassword: "YogaPass123!",
      notes: "Beginner",
      isActive: true,
    });
    expect(valid.success).toBe(true);

    const badCycle = createClientSchema.safeParse({
      fullName: "Meera Nair",
      email: "meera@example.com",
      phone: "+91 9876543210",
      joiningDate: "2026-06-15",
      cycleEndDate: "2026-06-01",
      monthlyFee: "1500",
      batchId: "",
      temporaryPassword: "YogaPass123!",
      notes: "Beginner",
      isActive: true,
    });
    expect(badCycle.success).toBe(false);

    const missingCustom = createClientSchema.safeParse({
      fullName: "Meera Nair",
      email: "meera@example.com",
      phone: "+91 9876543210",
      joiningDate: "2026-06-01",
      cycleEndDate: "2026-07-01",
      monthlyFee: "1500",
      batchId: "__custom__",
      customTiming: "",
      temporaryPassword: "YogaPass123!",
      notes: "",
      isActive: true,
    });
    expect(missingCustom.success).toBe(false);

    const validCustom = createClientSchema.safeParse({
      fullName: "Meera Nair",
      email: "meera@example.com",
      phone: "+91 9876543210",
      joiningDate: "2026-06-01",
      cycleEndDate: "2026-07-01",
      monthlyFee: "1500",
      batchId: "__custom__",
      customTiming: "6:30 AM - 7:30 AM",
      temporaryPassword: "YogaPass123!",
      notes: "",
      isActive: true,
    });
    expect(validCustom.success).toBe(true);
  });
});
