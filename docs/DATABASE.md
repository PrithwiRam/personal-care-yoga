# Database Architecture, Calculations & Backup Guide

## Schema Overview

| Table | Purpose | Access |
| --- | --- | --- |
| `profiles` | 1:1 extension of `auth.users` with `role`, `membership_id` (`YS001`...), `joining_date`, `is_active`, `must_change_password` | Admin: full; Client: own active row SELECT only |
| `client_private_details` | Confidential instructor notes (`administrator_notes`) | Admin only (clients have zero access) |
| `batches` | Optional class groups (`Morning Batch`, etc.) | Active users SELECT; Admin write |
| `membership_periods` | Non-overlapping active date ranges and historical batch assignments | Admin full; Client own SELECT |
| `sessions` | Scheduled, completed, and cancelled yoga classes | Admin full; Client SELECT eligible sessions only |
| `session_participants` | Historical eligibility snapshot per session (`UNIQUE(session_id, client_id)`) | Admin full; Client own SELECT |
| `attendance` | Recorded `present` / `absent` marks (`UNIQUE(session_id, client_id)` + composite FK to `session_participants`) | Admin full; Client own SELECT |
| `audit_logs` | Immutable database-trigger and Edge-Function audit trail (no secrets/passwords) | Admin SELECT only |
| `studio_settings` | Singleton studio branding, timezone (`Asia/Kolkata`), default session settings | Active users SELECT; Admin UPDATE; `get_public_studio_info()` RPC for login screen |

---

## Attendance Calculation Rules

Implemented identically in SQL (`public.get_client_attendance_summary`) and TypeScript (`lib/attendance/calculations.ts`):

1. Only **completed** sessions (`status = 'completed'`) on or before today (in studio timezone) are eligible.
2. **Future**, **scheduled**, and **cancelled** sessions are excluded.
3. Sessions before `profiles.joining_date` or outside `membership_periods` are excluded.
4. `session_participants` preserves historical eligibility even when a client changes batches, deactivates, or reactivates later.
5. Unmarked attendance is represented by the **absence of a row** in `attendance` and is never counted as absent.
6. Formulas:
   - `Attendance Percentage = Present / (Present + Absent) * 100` (returns `NULL` / displays `N/A` if `Present + Absent = 0`)
   - `Marking Completeness = (Present + Absent) / Eligible Completed Sessions * 100`

---

## Backup & Recovery Strategy

> **Important:** CSV exports are convenient operational snapshots for spreadsheets, **not** a complete replacement for PostgreSQL + Auth backups (because CSV files do not contain UUID relationships, RLS policies, triggers, or Supabase Auth credentials).

### 1. Routine Studio CSV Backups (Weekly / Monthly)
In **Admin → Reports**:
- Click **All Clients CSV**
- Click **Complete Attendance CSV**
Store these files in an encrypted or access-restricted drive (they contain member emails and phone numbers).

### 2. Full PostgreSQL Database Backup (`pg_dump`)
Using your Supabase direct Postgres connection string (Database Settings → Connection String):

```bash
pg_dump "$SUPABASE_DB_URL" \
  --schema=public \
  --no-owner \
  --no-privileges \
  -F c \
  -f "yoga-studio-public-$(date +%Y-%m-%d).dump"
```

### 3. Restoring Database Schema & Data
On a fresh Supabase project:
1. Run `supabase/migrations/0001..0004`.
2. Restore data or re-create users in Supabase Auth first (because `profiles.id` references `auth.users.id`), or dump `auth` + `public` carefully when migrating between Supabase projects using `supabase db dump`:

```bash
supabase db dump --db-url "$SUPABASE_DB_URL" -f backup_roles_and_data.sql
```

### 4. Supabase Free-Tier Pausing Recovery
If the Supabase free-tier project pauses after 7+ days of inactivity:
1. Log into [supabase.com](https://supabase.com), open the paused project, and click **Restore Project**.
2. Wait 2–5 minutes for the database and API to resume. No data is lost.

### 5. Migration Management
Always add incremental numbered SQL files (`0005_*.sql`) under `supabase/migrations/` rather than editing already-applied production migrations.
