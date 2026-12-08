import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AttendanceCalendar } from "@/components/shared/attendance-calendar";
import { CredentialsDialog } from "@/components/clients/credentials-dialog";
import {
  ConfigRequiredView,
  EmptyState,
  ErrorState,
} from "@/components/shared/state-views";
import type { YogaSession } from "@/types/database";

describe("Reusable UI states and interactive components", () => {
  it("renders empty, error, and config states clearly", () => {
    const onRetry = vi.fn();
    render(
      <div>
        <EmptyState title="No members" description="Add your first client." />
        <ErrorState message="Connection interrupted" onRetry={onRetry} />
        <ConfigRequiredView missingVars={["NEXT_PUBLIC_SUPABASE_URL"]} />
      </div>,
    );

    expect(screen.getByText("No members")).toBeInTheDocument();
    expect(screen.getByText("Connection interrupted")).toBeInTheDocument();
    expect(screen.getByText("NEXT_PUBLIC_SUPABASE_URL")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("displays multiple same-day sessions distinctly in AttendanceCalendar", () => {
    const sessionMorning: YogaSession = {
      id: "s-am",
      session_date: "2026-12-07",
      session_name: "Morning Hatha",
      batch_id: null,
      start_time: "07:00:00",
      end_time: "08:00:00",
      status: "completed",
      created_by: "admin-1",
      created_at: "",
      updated_at: "",
    };
    const sessionEvening: YogaSession = {
      id: "s-pm",
      session_date: "2026-12-07",
      session_name: "Evening Yin",
      batch_id: null,
      start_time: "18:00:00",
      end_time: "19:00:00",
      status: "completed",
      created_by: "admin-1",
      created_at: "",
      updated_at: "",
    };

    render(
      <AttendanceCalendar
        initialMonthIso="2026-12-07"
        items={[
          { session: sessionMorning, status: "present" },
          { session: sessionEvening, status: "absent" },
        ]}
      />,
    );

    const dayBtn = screen.getByRole("button", {
      name: /07 December 2026: Morning Hatha present, Evening Yin absent/i,
    });
    fireEvent.click(dayBtn);

    expect(screen.getByText("Morning Hatha")).toBeInTheDocument();
    expect(screen.getByText("Evening Yin")).toBeInTheDocument();
    expect(screen.getByText("PRESENT")).toBeInTheDocument();
    expect(screen.getByText("ABSENT")).toBeInTheDocument();
  });

  it("renders one-time credentials dialog cleanly", () => {
    const onClose = vi.fn();
    render(
      <CredentialsDialog
        credentials={{
          fullName: "Rohan Verma",
          membershipId: "YS004",
          email: "rohan@example.com",
          temporaryPassword: "TempPass99!",
          studioName: "Personal Care Yoga",
        }}
        onClose={onClose}
      />,
    );

    expect(screen.getByText("YS004")).toBeInTheDocument();
    expect(screen.getByText("TempPass99!")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /copy message & password/i }),
    ).toBeInTheDocument();
  });
});
