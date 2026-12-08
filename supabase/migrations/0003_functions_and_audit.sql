-- 0003_functions_and_audit.sql
-- Session eligibility snapshot functions, transaction-safe bulk attendance,
-- consistent attendance calculation functions, and trusted audit triggers.

-- Populate eligible participants when a session is created or refreshed
CREATE OR REPLACE FUNCTION public.populate_session_participants(p_session_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session public.sessions%ROWTYPE;
  v_tz text;
  v_today date;
  v_inserted integer := 0;
BEGIN
  SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  IF v_session.status = 'cancelled' THEN
    RETURN 0;
  END IF;

  v_tz := public.get_studio_timezone();
  v_today := (now() AT TIME ZONE v_tz)::date;

  WITH eligible AS (
    SELECT DISTINCT p.id AS client_id
    FROM public.profiles p
    INNER JOIN public.membership_periods mp ON mp.client_id = p.id
    WHERE p.role = 'client'
      AND p.joining_date <= v_session.session_date
      AND mp.start_date <= v_session.session_date
      AND (mp.end_date IS NULL OR mp.end_date >= v_session.session_date)
      AND (v_session.batch_id IS NULL OR mp.batch_id = v_session.batch_id)
      AND (
        -- For today or future sessions, require active profile status
        (v_session.session_date >= v_today AND p.is_active = true)
        OR
        -- For past sessions, rely on historical membership period & deactivation date
        (
          v_session.session_date < v_today
          AND (
            p.deactivated_at IS NULL
            OR (p.deactivated_at AT TIME ZONE v_tz)::date > v_session.session_date
          )
        )
      )
  )
  INSERT INTO public.session_participants (session_id, client_id)
  SELECT p_session_id, e.client_id
  FROM eligible e
  ON CONFLICT (session_id, client_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

-- Trigger: snapshot eligible participants immediately on session creation
CREATE OR REPLACE FUNCTION public.sessions_after_insert_populate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.populate_session_participants(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sessions_after_insert_populate ON public.sessions;
CREATE TRIGGER trg_sessions_after_insert_populate
  AFTER INSERT ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.sessions_after_insert_populate();

-- Admin RPC: create session and snapshot eligible participants atomically
CREATE OR REPLACE FUNCTION public.create_session_with_participants(
  p_session_date date,
  p_session_name text,
  p_batch_id uuid DEFAULT NULL,
  p_start_time time DEFAULT NULL,
  p_end_time time DEFAULT NULL
)
RETURNS public.sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session public.sessions%ROWTYPE;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only active administrators can create sessions' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.sessions (
    session_date,
    session_name,
    batch_id,
    start_time,
    end_time,
    status,
    created_by
  )
  VALUES (
    p_session_date,
    trim(p_session_name),
    p_batch_id,
    p_start_time,
    p_end_time,
    'scheduled',
    auth.uid()
  )
  RETURNING * INTO v_session;

  RETURN v_session;
END;
$$;

-- Admin RPC: refresh participants for a scheduled session (adds newly joined/eligible clients)
CREATE OR REPLACE FUNCTION public.refresh_session_participants(p_session_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only active administrators can refresh session participants' USING ERRCODE = '42501';
  END IF;

  SELECT status INTO v_status FROM public.sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  IF v_status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot refresh participants of a cancelled session';
  END IF;

  RETURN public.populate_session_participants(p_session_id);
END;
$$;

-- Admin RPC: transaction-safe bulk attendance save and optional session finalization
CREATE OR REPLACE FUNCTION public.save_session_attendance(
  p_session_id uuid,
  p_entries jsonb,
  p_finalize boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session public.sessions%ROWTYPE;
  v_tz text;
  v_today date;
  v_entry jsonb;
  v_client_id uuid;
  v_status text;
  v_notes text;
  v_eligible_count integer;
  v_present_count integer;
  v_absent_count integer;
  v_unmarked_count integer;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only active administrators can save attendance' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Attendance entries must be a JSON array';
  END IF;

  SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  IF v_session.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot save attendance for a cancelled session';
  END IF;

  v_tz := public.get_studio_timezone();
  v_today := (now() AT TIME ZONE v_tz)::date;

  IF v_session.session_date > v_today THEN
    RAISE EXCEPTION 'Cannot record attendance for a future session';
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    v_client_id := (v_entry->>'client_id')::uuid;
    v_status := lower(trim(COALESCE(v_entry->>'status', '')));
    v_notes := NULLIF(trim(COALESCE(v_entry->>'notes', '')), '');

    IF NOT EXISTS (
      SELECT 1 FROM public.session_participants sp
      WHERE sp.session_id = p_session_id AND sp.client_id = v_client_id
    ) THEN
      RAISE EXCEPTION 'Client % is not an eligible participant in this session', v_client_id;
    END IF;

    IF v_status IN ('present', 'absent') THEN
      INSERT INTO public.attendance (
        session_id,
        client_id,
        status,
        notes,
        marked_by,
        marked_at
      )
      VALUES (
        p_session_id,
        v_client_id,
        v_status,
        v_notes,
        auth.uid(),
        now()
      )
      ON CONFLICT (session_id, client_id) DO UPDATE
      SET
        status = EXCLUDED.status,
        notes = EXCLUDED.notes,
        marked_by = auth.uid(),
        updated_at = now();
    ELSIF v_status = 'unmarked' THEN
      DELETE FROM public.attendance
      WHERE session_id = p_session_id
        AND client_id = v_client_id;
    ELSE
      RAISE EXCEPTION 'Invalid attendance status: %', v_status;
    END IF;
  END LOOP;

  IF p_finalize AND v_session.status <> 'completed' THEN
    UPDATE public.sessions
    SET status = 'completed', updated_at = now()
    WHERE id = p_session_id;
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE a.status = 'present')::integer,
    count(*) FILTER (WHERE a.status = 'absent')::integer,
    count(*) FILTER (WHERE a.status IS NULL)::integer
  INTO v_eligible_count, v_present_count, v_absent_count, v_unmarked_count
  FROM public.session_participants sp
  LEFT JOIN public.attendance a
    ON a.session_id = sp.session_id AND a.client_id = sp.client_id
  WHERE sp.session_id = p_session_id;

  RETURN jsonb_build_object(
    'session_id', p_session_id,
    'eligible_count', v_eligible_count,
    'present_count', v_present_count,
    'absent_count', v_absent_count,
    'unmarked_count', v_unmarked_count,
    'finalized', (p_finalize OR v_session.status = 'completed')
  );
END;
$$;

-- Shared attendance calculation function (consistent across admin reports & client dashboard)
CREATE OR REPLACE FUNCTION public.get_client_attendance_summary(
  p_client_id uuid,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL
)
RETURNS TABLE (
  client_id uuid,
  eligible_completed_sessions integer,
  present_count integer,
  absent_count integer,
  marked_count integer,
  unmarked_count integer,
  attendance_percentage numeric(5,2),
  marking_completeness numeric(5,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tz text;
  v_today date;
BEGIN
  IF NOT (
    public.is_active_admin()
    OR (auth.uid() = p_client_id AND public.is_active_client())
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  v_tz := public.get_studio_timezone();
  v_today := (now() AT TIME ZONE v_tz)::date;

  RETURN QUERY
  WITH stats AS (
    SELECT
      count(sp.session_id)::integer AS total_eligible,
      count(*) FILTER (WHERE a.status = 'present')::integer AS present_cnt,
      count(*) FILTER (WHERE a.status = 'absent')::integer AS absent_cnt,
      count(*) FILTER (WHERE a.status IN ('present', 'absent'))::integer AS marked_cnt,
      count(*) FILTER (WHERE a.status IS NULL)::integer AS unmarked_cnt
    FROM public.session_participants sp
    INNER JOIN public.sessions s ON s.id = sp.session_id
    INNER JOIN public.profiles p ON p.id = sp.client_id
    LEFT JOIN public.attendance a
      ON a.session_id = sp.session_id AND a.client_id = sp.client_id
    WHERE sp.client_id = p_client_id
      AND s.status = 'completed'
      AND s.session_date <= v_today
      AND s.session_date >= p.joining_date
      AND (p_start_date IS NULL OR s.session_date >= p_start_date)
      AND (p_end_date IS NULL OR s.session_date <= p_end_date)
  )
  SELECT
    p_client_id,
    stats.total_eligible,
    stats.present_cnt,
    stats.absent_cnt,
    stats.marked_cnt,
    stats.unmarked_cnt,
    CASE
      WHEN stats.marked_cnt = 0 THEN NULL
      ELSE round((stats.present_cnt::numeric / stats.marked_cnt::numeric) * 100.0, 2)
    END AS attendance_percentage,
    CASE
      WHEN stats.total_eligible = 0 THEN NULL
      ELSE round((stats.marked_cnt::numeric / stats.total_eligible::numeric) * 100.0, 2)
    END AS marking_completeness
  FROM stats;
END;
$$;

REVOKE ALL ON FUNCTION public.populate_session_participants(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_session_with_participants(date, text, uuid, time, time) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refresh_session_participants(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_session_attendance(uuid, jsonb, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_client_attendance_summary(uuid, date, date) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_session_with_participants(date, text, uuid, time, time) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_session_participants(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_session_attendance(uuid, jsonb, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_attendance_summary(uuid, date, date) TO authenticated;

-- Trusted Audit Logging Triggers (never stores secrets/passwords/tokens)
CREATE OR REPLACE FUNCTION public.audit_profiles_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prev jsonb;
  v_next jsonb;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_prev := jsonb_build_object(
      'membership_id', OLD.membership_id,
      'full_name', OLD.full_name,
      'email', OLD.email,
      'phone', OLD.phone,
      'role', OLD.role,
      'joining_date', OLD.joining_date,
      'is_active', OLD.is_active,
      'deactivated_at', OLD.deactivated_at,
      'must_change_password', OLD.must_change_password
    );
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_next := jsonb_build_object(
      'membership_id', NEW.membership_id,
      'full_name', NEW.full_name,
      'email', NEW.email,
      'phone', NEW.phone,
      'role', NEW.role,
      'joining_date', NEW.joining_date,
      'is_active', NEW.is_active,
      'deactivated_at', NEW.deactivated_at,
      'must_change_password', NEW.must_change_password
    );
  END IF;

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    previous_values,
    new_values
  )
  VALUES (
    auth.uid(),
    'profile_' || lower(TG_OP),
    'profiles',
    COALESCE(NEW.id, OLD.id),
    v_prev,
    v_next
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_profiles_changes ON public.profiles;
CREATE TRIGGER trg_audit_profiles_changes
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_profiles_changes();

CREATE OR REPLACE FUNCTION public.audit_attendance_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    previous_values,
    new_values
  )
  VALUES (
    COALESCE(auth.uid(), NEW.marked_by, OLD.marked_by),
    'attendance_' || lower(TG_OP),
    'attendance',
    COALESCE(NEW.id, OLD.id),
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN jsonb_build_object(
      'session_id', OLD.session_id,
      'client_id', OLD.client_id,
      'status', OLD.status,
      'notes', OLD.notes,
      'marked_by', OLD.marked_by
    ) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN jsonb_build_object(
      'session_id', NEW.session_id,
      'client_id', NEW.client_id,
      'status', NEW.status,
      'notes', NEW.notes,
      'marked_by', NEW.marked_by
    ) ELSE NULL END
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_attendance_changes ON public.attendance;
CREATE TRIGGER trg_audit_attendance_changes
  AFTER INSERT OR UPDATE OR DELETE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.audit_attendance_changes();

CREATE OR REPLACE FUNCTION public.audit_sessions_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    previous_values,
    new_values
  )
  VALUES (
    COALESCE(auth.uid(), NEW.created_by, OLD.created_by),
    'session_' || lower(TG_OP),
    'sessions',
    COALESCE(NEW.id, OLD.id),
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_sessions_changes ON public.sessions;
CREATE TRIGGER trg_audit_sessions_changes
  AFTER INSERT OR UPDATE OR DELETE ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.audit_sessions_changes();

CREATE OR REPLACE FUNCTION public.audit_studio_settings_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    previous_values,
    new_values
  )
  VALUES (
    auth.uid(),
    'studio_settings_' || lower(TG_OP),
    'studio_settings',
    COALESCE(NEW.id, OLD.id),
    to_jsonb(OLD),
    to_jsonb(NEW)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_studio_settings_changes ON public.studio_settings;
CREATE TRIGGER trg_audit_studio_settings_changes
  AFTER UPDATE ON public.studio_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_studio_settings_changes();
