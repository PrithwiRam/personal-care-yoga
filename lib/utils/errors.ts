export function toHumanErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  if (!error) return fallback;

  if (typeof error === "string") {
    return sanitizeErrorText(error, fallback);
  }

  if (typeof error === "object") {
    const errObj = error as { message?: unknown; error?: unknown };
    if (typeof errObj.error === "string" && errObj.error.trim().length > 0) {
      return sanitizeErrorText(errObj.error, fallback);
    }
    if (typeof errObj.message === "string" && errObj.message.trim().length > 0) {
      return sanitizeErrorText(errObj.message, fallback);
    }
  }

  return fallback;
}

function sanitizeErrorText(raw: string, fallback: string): string {
  const lower = raw.toLowerCase();

  if (lower.includes("invalid login credentials")) {
    return "Invalid email address or password.";
  }
  if (lower.includes("user is banned") || lower.includes("inactive")) {
    return "Your account is currently inactive. Please contact the yoga studio administrator.";
  }
  if (lower.includes("email not confirmed")) {
    return "Email confirmation is pending. Please contact the studio administrator.";
  }
  if (lower.includes("already exists") || lower.includes("duplicate key")) {
    if (lower.includes("sessions")) {
      return "A session with this name and batch already exists for the selected date.";
    }
    if (lower.includes("email")) {
      return "An account with this email address already exists.";
    }
    if (lower.includes("batches")) {
      return "A batch with this name already exists.";
    }
    return "A duplicate record already exists.";
  }
  if (lower.includes("future session")) {
    return "Attendance cannot be recorded for a future session.";
  }
  if (lower.includes("cancelled session")) {
    return "Attendance cannot be recorded or modified for a cancelled session.";
  }
  if (lower.includes("overlap")) {
    return "Membership periods cannot overlap for the same client.";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "Unable to reach the server. Please check your internet connection and try again.";
  }
  if (
    lower.includes("violates row-level security") ||
    lower.includes("permission denied") ||
    lower.includes("42501")
  ) {
    return "You do not have permission to perform this action.";
  }
  if (lower.includes("postgres") || lower.includes("relation ") || lower.includes("syntax error")) {
    return fallback;
  }

  return raw.length > 220 ? fallback : raw;
}
