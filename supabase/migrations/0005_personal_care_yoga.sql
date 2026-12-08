-- 0005_personal_care_yoga.sql
-- Personal Care Yoga customizations:
-- 1. Studio branding default ('Personal Care Yoga')
-- 2. Client monthly fee and 12-class monthly cycle start/end dates
-- 3. Secure RPC allowing active clients to submit reason/remarks on their own attendance records

ALTER TABLE public.studio_settings
  ALTER COLUMN studio_name SET DEFAULT 'Personal Care Yoga';

UPDATE public.studio_settings
SET studio_name = 'Personal Care Yoga'
WHERE studio_name = 'Serenity Yoga Studio';

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS monthly_fee numeric(10,2) CHECK (monthly_fee IS NULL OR monthly_fee >= 0),
  ADD COLUMN IF NOT EXISTS cycle_start_date date,
  ADD COLUMN IF NOT EXISTS cycle_end_date date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_cycle_dates_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_cycle_dates_chk CHECK (
        cycle_start_date IS NULL OR cycle_end_date IS NULL OR cycle_end_date >= cycle_start_date
      );
  END IF;
END $$;

-- Backfill existing client profiles with 1-month cycle dates from joining_date
UPDATE public.profiles
SET
  cycle_start_date = COALESCE(cycle_start_date, joining_date),
  cycle_end_date = COALESCE(cycle_end_date, (COALESCE(cycle_start_date, joining_date) + INTERVAL '1 month')::date)
WHERE role = 'client'
  AND (cycle_start_date IS NULL OR cycle_end_date IS NULL);

-- Allow active clients to add/edit their own absence reason/remark without altering attendance status
CREATE OR REPLACE FUNCTION public.update_my_attendance_remark(
  p_session_id uuid,
  p_notes text
)
RETURNS public.attendance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.attendance%ROWTYPE;
BEGIN
  IF NOT public.is_active_client() THEN
    RAISE EXCEPTION 'Only active members can submit attendance remarks' USING ERRCODE = '42501';
  END IF;

  UPDATE public.attendance
  SET
    notes = NULLIF(left(trim(COALESCE(p_notes, '')), 500), ''),
    updated_at = now()
  WHERE session_id = p_session_id
    AND client_id = auth.uid()
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found for this session';
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_attendance_remark(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_attendance_remark(uuid, text) TO authenticated;
