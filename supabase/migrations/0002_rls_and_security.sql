-- 0002_rls_and_security.sql
-- Row Level Security policies, non-recursive role helpers, and privilege hardening.

-- Trusted non-recursive role/status checks
CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_client()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'client'
      AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_client() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_studio_timezone() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.generate_membership_id() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_client() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_studio_timezone() TO authenticated;

-- Public branding RPC for login/reset screens (exposes only non-sensitive branding)
CREATE OR REPLACE FUNCTION public.get_public_studio_info()
RETURNS TABLE (
  studio_name text,
  studio_logo text,
  timezone text,
  theme_preference text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    studio_name,
    studio_logo,
    timezone,
    theme_preference
  FROM public.studio_settings
  WHERE singleton_key = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_studio_info() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_studio_info() TO anon, authenticated;

-- Enable RLS on all application tables
ALTER TABLE public.studio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_private_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- studio_settings policies
DROP POLICY IF EXISTS studio_settings_select_active ON public.studio_settings;
CREATE POLICY studio_settings_select_active
  ON public.studio_settings
  FOR SELECT
  TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS studio_settings_update_admin ON public.studio_settings;
CREATE POLICY studio_settings_update_admin
  ON public.studio_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- profiles policies (inactive users cannot read even their own profile)
DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS profiles_select_own_active ON public.profiles;
CREATE POLICY profiles_select_own_active
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() AND is_active = true);

DROP POLICY IF EXISTS profiles_insert_admin ON public.profiles;
CREATE POLICY profiles_insert_admin
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
CREATE POLICY profiles_update_admin
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS profiles_delete_admin ON public.profiles;
CREATE POLICY profiles_delete_admin
  ON public.profiles
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- client_private_details policies (strictly admin-only)
DROP POLICY IF EXISTS client_private_details_admin_all ON public.client_private_details;
CREATE POLICY client_private_details_admin_all
  ON public.client_private_details
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

-- batches policies
DROP POLICY IF EXISTS batches_select_active_user ON public.batches;
CREATE POLICY batches_select_active_user
  ON public.batches
  FOR SELECT
  TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS batches_admin_insert ON public.batches;
CREATE POLICY batches_admin_insert
  ON public.batches
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS batches_admin_update ON public.batches;
CREATE POLICY batches_admin_update
  ON public.batches
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS batches_admin_delete ON public.batches;
CREATE POLICY batches_admin_delete
  ON public.batches
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- membership_periods policies
DROP POLICY IF EXISTS membership_periods_admin_all ON public.membership_periods;
CREATE POLICY membership_periods_admin_all
  ON public.membership_periods
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS membership_periods_client_select_own ON public.membership_periods;
CREATE POLICY membership_periods_client_select_own
  ON public.membership_periods
  FOR SELECT
  TO authenticated
  USING (client_id = auth.uid() AND public.is_active_client());

-- sessions policies
DROP POLICY IF EXISTS sessions_admin_all ON public.sessions;
CREATE POLICY sessions_admin_all
  ON public.sessions
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS sessions_client_select_eligible ON public.sessions;
CREATE POLICY sessions_client_select_eligible
  ON public.sessions
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_client()
    AND EXISTS (
      SELECT 1
      FROM public.session_participants sp
      WHERE sp.session_id = sessions.id
        AND sp.client_id = auth.uid()
    )
  );

-- session_participants policies
DROP POLICY IF EXISTS session_participants_admin_all ON public.session_participants;
CREATE POLICY session_participants_admin_all
  ON public.session_participants
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS session_participants_client_select_own ON public.session_participants;
CREATE POLICY session_participants_client_select_own
  ON public.session_participants
  FOR SELECT
  TO authenticated
  USING (client_id = auth.uid() AND public.is_active_client());

-- attendance policies
DROP POLICY IF EXISTS attendance_admin_all ON public.attendance;
CREATE POLICY attendance_admin_all
  ON public.attendance
  FOR ALL
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS attendance_client_select_own ON public.attendance;
CREATE POLICY attendance_client_select_own
  ON public.attendance
  FOR SELECT
  TO authenticated
  USING (client_id = auth.uid() AND public.is_active_client());

-- audit_logs policies (admin read-only via PostgREST; writes occur only in trusted triggers/service role)
DROP POLICY IF EXISTS audit_logs_admin_select ON public.audit_logs;
CREATE POLICY audit_logs_admin_select
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());
