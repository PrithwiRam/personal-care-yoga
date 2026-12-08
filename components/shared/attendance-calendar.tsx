"use client";

import { useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  parseISO,
  startOfMonth,
  subMonths,
} from "date-fns";
import {
  Ban,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatDisplayDate, formatTimeDisplay } from "@/lib/utils/date";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AttendanceDisplayStatus, YogaSession } from "@/types/database";

export interface CalendarSessionItem {
  session: YogaSession;
  status: AttendanceDisplayStatus;
  notes?: string | null;
}

interface AttendanceCalendarProps {
  items: CalendarSessionItem[];
  initialMonthIso?: string;
  title?: string;
  description?: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function statusDotClass(status: AttendanceDisplayStatus): string {
  switch (status) {
    case "present":
      return "bg-[#5E8064] text-white";
    case "absent":
      return "bg-[#B85C5C] text-white";
    case "cancelled":
      return "bg-[#CFC2AA] text-[#685E4E]";
    default:
      return "bg-transparent";
  }
}

function cellBackgroundClass(statuses: AttendanceDisplayStatus[]): string {
  if (statuses.length === 0) return "bg-[#F4ECE0] hover:bg-[#E6DAC4]";
  if (statuses.every((s) => s === "cancelled")) {
    return "bg-[#EAE0CE] border-[#CFC2AA]";
  }
  if (statuses.includes("present") && !statuses.includes("absent")) {
    return "bg-[#D1E0CE] border-[#A8C2A7]";
  }
  if (statuses.includes("absent") && !statuses.includes("present")) {
    return "bg-[#F7E8E6] border-[#DFC1BD]";
  }
  return "bg-[#F2E9D7] border-[#CBBBA0]";
}

export function AttendanceCalendar({
  items,
  initialMonthIso,
  title = "Attendance Calendar",
  description = "Select any highlighted date to inspect session details",
}: AttendanceCalendarProps) {
  const [currentMonth, setCurrentMonth] = useState<Date>(() =>
    initialMonthIso ? startOfMonth(parseISO(initialMonthIso)) : startOfMonth(new Date()),
  );
  const [selectedDateIso, setSelectedDateIso] = useState<string | null>(null);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarSessionItem[]>();
    for (const item of items) {
      if (item.status === "ineligible" || item.status === "unmarked") continue;
      const list = map.get(item.session.session_date) ?? [];
      list.push(item);
      map.set(item.session.session_date, list);
    }
    return map;
  }, [items]);

  const monthDays = useMemo(() => {
    return eachDayOfInterval({
      start: startOfMonth(currentMonth),
      end: endOfMonth(currentMonth),
    });
  }, [currentMonth]);

  const leadingEmptyDays = getDay(startOfMonth(currentMonth));
  const selectedSessions = selectedDateIso ? itemsByDate.get(selectedDateIso) ?? [] : [];

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            aria-label="Previous month"
            onClick={() => setCurrentMonth((m) => subMonths(m, 1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[128px] text-center text-sm font-semibold text-[#39563E]">
            {format(currentMonth, "MMMM yyyy")}
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-label="Next month"
            onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            variant="sage"
            size="sm"
            onClick={() => {
              const today = new Date();
              setCurrentMonth(startOfMonth(today));
              setSelectedDateIso(format(today, "yyyy-MM-dd"));
            }}
          >
            Today
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Legend */}
        <div className="flex flex-wrap gap-3 text-xs text-[#4C5B4E]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#5E8064] text-white">
              <Check className="h-2.5 w-2.5" />
            </span>
            Present
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#B85C5C] text-white">
              <X className="h-2.5 w-2.5" />
            </span>
            Absent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#CFC2AA] text-[#685E4E]">
              <Ban className="h-2.5 w-2.5" />
            </span>
            Cancelled
          </span>
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#4C5B4E]"
            >
              {day}
            </div>
          ))}

          {Array.from({ length: leadingEmptyDays }).map((_, idx) => (
            <div key={`empty-${idx}`} className="h-14 sm:h-16 rounded-xl" />
          ))}

          {monthDays.map((day) => {
            const iso = format(day, "yyyy-MM-dd");
            const dayItems = itemsByDate.get(iso) ?? [];
            const statuses = dayItems.map((i) => i.status);
            const isSelected = selectedDateIso === iso;

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDateIso(iso)}
                aria-label={`${format(day, "dd MMMM yyyy")}: ${
                  dayItems.length > 0
                    ? dayItems.map((i) => `${i.session.session_name} ${i.status}`).join(", ")
                    : "No scheduled classes"
                }`}
                className={cn(
                  "flex h-14 sm:h-16 flex-col items-center justify-between rounded-xl border p-1.5 text-xs transition-all cursor-pointer",
                  cellBackgroundClass(statuses),
                  isSelected && "ring-2 ring-[#39563E] ring-offset-1",
                )}
              >
                <span className="self-start font-medium text-[#263328]">
                  {format(day, "d")}
                </span>
                {dayItems.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-0.5">
                    {dayItems.map((item) => (
                      <span
                        key={item.session.id}
                        className={cn(
                          "inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold",
                          statusDotClass(item.status),
                        )}
                      >
                        {item.status === "present"
                          ? "P"
                          : item.status === "absent"
                            ? "A"
                            : "C"}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Date Details */}
        {selectedDateIso && (
          <div className="rounded-xl border border-[#C4B397] bg-[#E6DAC4] p-3.5">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#39563E]">
              <CalendarIcon className="h-4 w-4 text-[#739476]" />
              <span>{formatDisplayDate(selectedDateIso)}</span>
            </div>
            {selectedSessions.length === 0 ? (
              <p className="text-xs text-[#4C5B4E]">No classes scheduled on this date.</p>
            ) : (
              <div className="space-y-2">
                {selectedSessions.map(({ session, status, notes }) => (
                  <div
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C8B89D] bg-[#F4ECE0] px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#39563E]">
                        {session.session_name}
                      </p>
                      {session.start_time && (
                        <p className="flex items-center gap-1 text-xs text-[#4C5B4E]">
                          <Clock className="h-3 w-3" />
                          {formatTimeDisplay(session.start_time)}
                          {session.end_time
                            ? ` - ${formatTimeDisplay(session.end_time)}`
                            : ""}
                        </p>
                      )}
                      {notes && (
                        <p className="mt-0.5 text-xs text-[#4C5B4E]">Note: {notes}</p>
                      )}
                    </div>
                    <Badge
                      variant={
                        status === "present"
                          ? "present"
                          : status === "absent"
                            ? "absent"
                            : "cancelled"
                      }
                    >
                      {status.toUpperCase()}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
