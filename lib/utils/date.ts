import { format, parseISO } from "date-fns";

export function getTodayIsoInTimezone(timezone = "Asia/Kolkata"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
}

export function formatDisplayDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  try {
    return format(parseISO(isoDate), "dd MMM yyyy");
  } catch {
    return isoDate;
  }
}

export function formatShortDate(isoDate: string): string {
  try {
    return format(parseISO(isoDate), "dd MMM");
  } catch {
    return isoDate;
  }
}

export function formatTimeDisplay(timeStr: string | null | undefined): string {
  if (!timeStr) return "";
  const [hoursRaw, minutesRaw] = timeStr.split(":");
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return timeStr;
  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHour}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function formatDateTimeDisplay(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return "—";
  try {
    return format(parseISO(isoTimestamp), "dd MMM yyyy, hh:mm a");
  } catch {
    return isoTimestamp;
  }
}

export function getMonthRange(year: number, monthIndex0: number): {
  start: string;
  end: string;
} {
  const start = new Date(Date.UTC(year, monthIndex0, 1));
  const end = new Date(Date.UTC(year, monthIndex0 + 1, 0));
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export function getCurrentTimeHHMMInTimezone(timezone = "Asia/Kolkata"): string {
  try {
    const formatted = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());
    const [h, m] = formatted.split(":");
    const hour = Number(h) === 24 ? 0 : Number(h);
    return `${String(hour).padStart(2, "0")}:${m}`;
  } catch {
    return "07:00";
  }
}

export function getSessionPeriodFromTime(timeStr?: string | null): "AM" | "PM" {
  if (!timeStr) return "AM";
  const [hoursRaw] = timeStr.split(":");
  const hours = Number(hoursRaw);
  if (Number.isNaN(hours)) return "AM";
  return hours >= 12 ? "PM" : "AM";
}

export function getDefaultSessionNameForTime(
  timeStr?: string | null,
): "Morning Session" | "Evening Session" {
  return getSessionPeriodFromTime(timeStr) === "PM"
    ? "Evening Session"
    : "Morning Session";
}

export function computeEndTimeHHMM(
  startTimeHHMM: string,
  durationHours: number,
): string {
  const [hRaw, mRaw] = startTimeHHMM.split(":");
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (Number.isNaN(h) || Number.isNaN(m) || durationHours <= 0) {
    return startTimeHHMM;
  }
  const startMinutes = h * 60 + m;
  const addedMinutes = Math.round(durationHours * 60);
  // Keep end_time on the same day so PostgreSQL constraint (end_time > start_time) holds
  const totalMinutes = Math.min(23 * 60 + 59, Math.max(startMinutes + 1, startMinutes + addedMinutes));
  const endH = Math.floor(totalMinutes / 60);
  const endM = totalMinutes % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

export function computeDurationHours(
  startTime?: string | null,
  endTime?: string | null,
): number | null {
  if (!startTime || !endTime) return null;
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return null;
  const diffMins = eh * 60 + em - (sh * 60 + sm);
  if (diffMins <= 0) return null;
  return Math.round((diffMins / 60) * 100) / 100;
}

export function formatDurationHoursLabel(hours: number | null): string {
  if (hours === null || Number.isNaN(hours) || hours <= 0) return "";
  if (hours < 1) {
    return `${Math.round(hours * 60)} mins`;
  }
  const clean = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, "");
  return `${clean} ${hours === 1 ? "hr" : "hrs"}`;
}
