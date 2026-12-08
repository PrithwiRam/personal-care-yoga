-- 0001_initial_schema.sql
-- Yoga Studio Attendance Management System - Core PostgreSQL Schema
-- Idempotent migration for tables, constraints, indexes, and helper triggers.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Sequence for human-friendly unique client membership IDs (YS001, YS002, ...)
CREATE SEQUENCE IF NOT EXISTS public.membership_id_seq START WITH 1 INCREMENT BY 1;

-- Studio settings (single-row configuration table)
CREATE TABLE IF NOT EXISTS public.studio_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton_key = true),
  studio_name text NOT NULL DEFAULT 'Personal Care Yoga',
  studio_logo text,
  contact_number text,
  address text,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  default_session_name text NOT NULL DEFAULT 'Morning Yoga',
  default_session_time time DEFAULT '07:00:00',
  theme_preference text NOT NULL DEFAULT 'sage',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.studio_settings (
  singleton_key,
  studio_name,
  timezone,
  default_session_name,
  default_session_time,
  theme_preference
)
VALUES (
  true,
  'Personal Care Yoga',
  'Asia/Kolkata',
  'Morning Yoga',
  '07:00:00',
  'sage'
)
ON CONFLICT (singleton_key) DO NOTHING;

-- User profiles linked 1:1 with Supabase Auth users
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  membership_id text UNIQUE,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email text NOT NULL UNIQUE,
  phone text,
  role text NOT NULL CHECK (role IN ('admin', 'client')),
  joining_date date NOT NULL DEFAULT CURRENT_DATE,
  is_active boolean NOT NULL DEFAULT true,
  deactivated_at timestamptz,
  must_change_password boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_role_membership_id_chk CHECK (
    (role = 'admin' AND membership_id IS NULL) OR
    (role = 'client' AND membership_id IS NOT NULL AND char_length(trim(membership_id)) >= 3)
  ),
  CONSTRAINT profiles_deactivated_consistency_chk CHECK (
    (is_active = true) OR (is_active = false AND deactivated_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);
CREATE INDEX IF NOT EXISTS idx_profiles_is_active ON public.profiles (is_active);
CREATE INDEX IF NOT EXISTS idx_profiles_membership_id ON public.profiles (membership_id) WHERE membership_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));

-- Admin-only confidential notes for clients
CREATE TABLE IF NOT EXISTS public.client_private_details (
  client_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  administrator_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Optional class batches (e.g., Morning Batch, Evening Batch)
CREATE TABLE IF NOT EXISTS public.batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(trim(name)) >= 2),
  description text,
  start_time time,
  end_time time,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batches_time_order_chk CHECK (
    start_time IS NULL OR end_time IS NULL OR end_time > start_time
  )
);

CREATE INDEX IF NOT EXISTS idx_batches_is_active ON public.batches (is_active);

-- Historical membership periods for joining, deactivation, reactivation, and batch assignment
CREATE TABLE IF NOT EXISTS public.membership_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  batch_id uuid REFERENCES public.batches(id) ON DELETE SET NULL,
  start_date date NOT NULL,
  end_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT membership_periods_date_order_chk CHECK (
    end_date IS NULL OR end_date >= start_date
  )
);

CREATE INDEX IF NOT EXISTS idx_membership_periods_client_id ON public.membership_periods (client_id);
CREATE INDEX IF NOT EXISTS idx_membership_periods_batch_id ON public.membership_periods (batch_id);
CREATE INDEX IF NOT EXISTS idx_membership_periods_dates ON public.membership_periods (client_id, start_date, end_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_membership_periods_one_open_per_client
  ON public.membership_periods (client_id)
  WHERE end_date IS NULL;

-- Yoga sessions
CREATE TABLE IF NOT EXISTS public.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_date date NOT NULL,
  session_name text NOT NULL CHECK (char_length(trim(session_name)) >= 2),
  batch_id uuid REFERENCES public.batches(id) ON DELETE SET NULL,
  start_time time,
  end_time time,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_time_order_chk CHECK (
    start_time IS NULL OR end_time IS NULL OR end_time > start_time
  )
);

CREATE INDEX IF NOT EXISTS idx_sessions_session_date ON public.sessions (session_date);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON public.sessions (status);
CREATE INDEX IF NOT EXISTS idx_sessions_batch_id ON public.sessions (batch_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_date_name_batch
  ON public.sessions (
    session_date,
    lower(trim(session_name)),
    COALESCE(batch_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- Historical eligibility snapshot for each session
CREATE TABLE IF NOT EXISTS public.session_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_session_participants_session_client UNIQUE (session_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_session_participants_session_id ON public.session_participants (session_id);
CREATE INDEX IF NOT EXISTS idx_session_participants_client_id ON public.session_participants (client_id);

-- Attendance records (unmarked attendance is represented by absence of a row)
CREATE TABLE IF NOT EXISTS public.attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('present', 'absent')),
  notes text,
  marked_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  marked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_attendance_session_client UNIQUE (session_id, client_id),
  CONSTRAINT fk_attendance_eligible_participant
    FOREIGN KEY (session_id, client_id)
    REFERENCES public.session_participants (session_id, client_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_attendance_session_id ON public.attendance (session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_client_id ON public.attendance (client_id);
CREATE INDEX IF NOT EXISTS idx_attendance_status ON public.attendance (status);

-- Immutable audit trail populated by database triggers and trusted backend functions
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  previous_values jsonb,
  new_values jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);

-- Helper: updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_studio_settings_updated_at ON public.studio_settings;
CREATE TRIGGER trg_studio_settings_updated_at
  BEFORE UPDATE ON public.studio_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_client_private_details_updated_at ON public.client_private_details;
CREATE TRIGGER trg_client_private_details_updated_at
  BEFORE UPDATE ON public.client_private_details
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_batches_updated_at ON public.batches;
CREATE TRIGGER trg_batches_updated_at
  BEFORE UPDATE ON public.batches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_membership_periods_updated_at ON public.membership_periods;
CREATE TRIGGER trg_membership_periods_updated_at
  BEFORE UPDATE ON public.membership_periods
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_sessions_updated_at ON public.sessions;
CREATE TRIGGER trg_sessions_updated_at
  BEFORE UPDATE ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_attendance_updated_at ON public.attendance;
CREATE TRIGGER trg_attendance_updated_at
  BEFORE UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper: generate unique membership ID (YS001, YS002, ...)
CREATE OR REPLACE FUNCTION public.generate_membership_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seq bigint;
BEGIN
  v_seq := nextval('public.membership_id_seq');
  IF v_seq < 1000 THEN
    RETURN 'YS' || lpad(v_seq::text, 3, '0');
  END IF;
  RETURN 'YS' || v_seq::text;
END;
$$;

-- Trigger: auto-assign membership ID for clients and normalize admin deactivation timestamp
CREATE OR REPLACE FUNCTION public.profiles_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.email := lower(trim(NEW.email));
  NEW.full_name := trim(NEW.full_name);

  IF NEW.role = 'client' AND (NEW.membership_id IS NULL OR trim(NEW.membership_id) = '') THEN
    NEW.membership_id := public.generate_membership_id();
  ELSIF NEW.role = 'admin' THEN
    NEW.membership_id := NULL;
  END IF;

  IF NEW.is_active = false AND NEW.deactivated_at IS NULL THEN
    NEW.deactivated_at := now();
  ELSIF NEW.is_active = true THEN
    NEW.deactivated_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_before_write ON public.profiles;
CREATE TRIGGER trg_profiles_before_write
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_before_write();

-- Trigger: validate non-overlapping membership periods and client role
CREATE OR REPLACE FUNCTION public.validate_membership_period()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = NEW.client_id;
  IF v_role IS DISTINCT FROM 'client' THEN
    RAISE EXCEPTION 'Membership periods can only belong to client profiles';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.membership_periods mp
    WHERE mp.client_id = NEW.client_id
      AND mp.id IS DISTINCT FROM NEW.id
      AND daterange(mp.start_date, COALESCE(mp.end_date, 'infinity'::date), '[]')
          && daterange(NEW.start_date, COALESCE(NEW.end_date, 'infinity'::date), '[]')
  ) THEN
    RAISE EXCEPTION 'Membership periods for a client cannot overlap';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_membership_period ON public.membership_periods;
CREATE TRIGGER trg_validate_membership_period
  BEFORE INSERT OR UPDATE ON public.membership_periods
  FOR EACH ROW EXECUTE FUNCTION public.validate_membership_period();

-- Helper: get configured studio timezone
CREATE OR REPLACE FUNCTION public.get_studio_timezone()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT timezone FROM public.studio_settings WHERE singleton_key = true LIMIT 1),
    'Asia/Kolkata'
  );
$$;

-- Trigger: validate session participants belong to client profiles
CREATE OR REPLACE FUNCTION public.validate_session_participant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = NEW.client_id;
  IF v_role IS DISTINCT FROM 'client' THEN
    RAISE EXCEPTION 'Only client profiles can be session participants';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_session_participant ON public.session_participants;
CREATE TRIGGER trg_validate_session_participant
  BEFORE INSERT ON public.session_participants
  FOR EACH ROW EXECUTE FUNCTION public.validate_session_participant();

-- Trigger: validate attendance cannot be written for cancelled or future sessions
CREATE OR REPLACE FUNCTION public.validate_attendance_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session_id uuid;
  v_session_date date;
  v_session_status text;
  v_tz text;
  v_today date;
BEGIN
  v_session_id := COALESCE(NEW.session_id, OLD.session_id);
  SELECT session_date, status
  INTO v_session_date, v_session_status
  FROM public.sessions
  WHERE id = v_session_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  IF v_session_status = 'cancelled' THEN
    RAISE EXCEPTION 'Attendance cannot be recorded or modified for a cancelled session';
  END IF;

  v_tz := public.get_studio_timezone();
  v_today := (now() AT TIME ZONE v_tz)::date;

  IF v_session_date > v_today THEN
    RAISE EXCEPTION 'Attendance cannot be recorded for a future session';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_attendance_write ON public.attendance;
CREATE TRIGGER trg_validate_attendance_write
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.validate_attendance_write();
