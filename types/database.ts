export type UserRole = "admin" | "client";
export type SessionStatus = "scheduled" | "completed" | "cancelled";
export type AttendanceMarkStatus = "present" | "absent";
export type AttendanceDisplayStatus = "present" | "absent" | "unmarked" | "cancelled" | "ineligible";

export interface Profile {
  id: string;
  membership_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  joining_date: string;
  cycle_start_date: string | null;
  cycle_end_date: string | null;
  monthly_fee: number | null;
  is_active: boolean;
  deactivated_at: string | null;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClientPrivateDetails {
  client_id: string;
  administrator_notes: string;
  created_at: string;
  updated_at: string;
}

export interface Batch {
  id: string;
  name: string;
  description: string | null;
  start_time: string | null;
  end_time: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MembershipPeriod {
  id: string;
  client_id: string;
  batch_id: string | null;
  start_date: string;
  end_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface YogaSession {
  id: string;
  session_date: string;
  session_name: string;
  batch_id: string | null;
  start_time: string | null;
  end_time: string | null;
  status: SessionStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface SessionParticipant {
  id: string;
  session_id: string;
  client_id: string;
  created_at: string;
}

export interface AttendanceRecord {
  id: string;
  session_id: string;
  client_id: string;
  status: AttendanceMarkStatus;
  notes: string | null;
  marked_by: string;
  marked_at: string;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
}

export interface StudioSettings {
  id: string;
  singleton_key: boolean;
  studio_name: string;
  studio_logo: string | null;
  contact_number: string | null;
  address: string | null;
  timezone: string;
  default_session_name: string;
  default_session_time: string | null;
  theme_preference: string;
  updated_at: string;
}

export interface PublicStudioInfo {
  studio_name: string;
  studio_logo: string | null;
  timezone: string;
  theme_preference: string;
}

export interface ClientAttendanceSummary {
  eligibleCompletedSessions: number;
  presentCount: number;
  absentCount: number;
  markedCount: number;
  unmarkedCount: number;
  attendancePercentage: number | null;
  markingCompleteness: number | null;
}

export interface ClientWithDetails extends Profile {
  currentBatchId: string | null;
  currentBatchName: string | null;
  notes: string;
  membershipPeriods: MembershipPeriod[];
}

export const MONTHLY_CLASSES_PER_CLIENT = 12;
