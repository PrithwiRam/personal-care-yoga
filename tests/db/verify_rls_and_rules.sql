-- tests/db/verify_rls_and_rules.sql
-- Non-destructive PostgreSQL verification script (runs inside a transaction and rolls back).
-- Run against a disposable/staging Supabase or PostgreSQL database containing auth.users:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/db/verify_rls_and_rules.sql

BEGIN;

DO $$
DECLARE
  v_admin_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_client1_id uuid := '11111111-1111-4111-8111-111111111111';
  v_client2_id uuid := '22222222-2222-4222-8222-222222222222';
  v_inactive_id uuid := '33333333-3333-4333-8333-333333333333';
  v_session_id uuid;
  v_future_session_id uuid;
  v_cancelled_session_id uuid;
  v_count integer;
  v_caught boolean;
BEGIN
  -- 1. Seed isolated auth.users rows
  INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
  VALUES
    (v_admin_id, 'test-admin@example.com', 'x', now(), '{}', '{}', 'authenticated', 'authenticated'),
    (v_client1_id, 'test-c1@example.com', 'x', now(), '{}', '{}', 'authenticated', 'authenticated'),
    (v_client2_id, 'test-c2@example.com', 'x', now(), '{}', '{}', 'authenticated', 'authenticated'),
    (v_inactive_id, 'test-inactive@example.com', 'x', now(), '{}', '{}', 'authenticated', 'authenticated');

  -- 2. Seed profiles
  INSERT INTO public.profiles (id, full_name, email, role, joining_date, is_active)
  VALUES
    (v_admin_id, 'Test Instructor', 'test-admin@example.com', 'admin', CURRENT_DATE - 30, true),
    (v_client1_id, 'Client One', 'test-c1@example.com', 'client', CURRENT_DATE - 15, true),
    (v_client2_id, 'Client Two', 'test-c2@example.com', 'client', CURRENT_DATE - 15, true),
    (v_inactive_id, 'Client Inactive', 'test-inactive@example.com', 'client', CURRENT_DATE - 15, false);

  INSERT INTO public.client_private_details (client_id, administrator_notes)
  VALUES (v_client1_id, 'Confidential note');

  INSERT INTO public.membership_periods (client_id, start_date, end_date)
  VALUES
    (v_client1_id, CURRENT_DATE - 15, NULL),
    (v_client2_id, CURRENT_DATE - 15, NULL),
    (v_inactive_id, CURRENT_DATE - 15, CURRENT_DATE - 5);

  -- 3. Verify unique membership ID auto-generation and duplicate membership_id rejection
  v_caught := false;
  BEGIN
    UPDATE public.profiles SET membership_id = (SELECT membership_id FROM public.profiles WHERE id = v_client1_id) WHERE id = v_client2_id;
  EXCEPTION WHEN unique_violation THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Expected duplicate membership_id rejection'; END IF;

  -- 4. Verify overlapping membership periods rejection
  v_caught := false;
  BEGIN
    INSERT INTO public.membership_periods (client_id, start_date, end_date)
    VALUES (v_client1_id, CURRENT_DATE - 5, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Expected overlapping membership period rejection'; END IF;

  -- 5. Create today session, future session, and cancelled session
  INSERT INTO public.sessions (session_date, session_name, status, created_by)
  VALUES (CURRENT_DATE, 'Test Today Session', 'scheduled', v_admin_id)
  RETURNING id INTO v_session_id;

  INSERT INTO public.sessions (session_date, session_name, status, created_by)
  VALUES (CURRENT_DATE + 2, 'Test Future Session', 'scheduled', v_admin_id)
  RETURNING id INTO v_future_session_id;

  INSERT INTO public.sessions (session_date, session_name, status, created_by)
  VALUES (CURRENT_DATE - 1, 'Test Cancelled Session', 'cancelled', v_admin_id)
  RETURNING id INTO v_cancelled_session_id;

  -- 6. Verify inactive client excluded from today session_participants
  SELECT count(*) INTO v_count
  FROM public.session_participants
  WHERE session_id = v_session_id AND client_id = v_inactive_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Inactive client should not be in today session_participants'; END IF;

  -- 7. Verify attendance cannot be inserted for non-eligible participant (FK enforcement)
  v_caught := false;
  BEGIN
    INSERT INTO public.attendance (session_id, client_id, status, marked_by)
    VALUES (v_session_id, v_inactive_id, 'present', v_admin_id);
  EXCEPTION WHEN foreign_key_violation THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Expected FK failure for non-eligible attendance'; END IF;

  -- 8. Verify duplicate attendance prevention
  INSERT INTO public.attendance (session_id, client_id, status, marked_by)
  VALUES (v_session_id, v_client1_id, 'present', v_admin_id);

  v_caught := false;
  BEGIN
    INSERT INTO public.attendance (session_id, client_id, status, marked_by)
    VALUES (v_session_id, v_client1_id, 'absent', v_admin_id);
  EXCEPTION WHEN unique_violation THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Expected duplicate attendance rejection'; END IF;

  -- 9. Verify future session attendance rejection
  v_caught := false;
  BEGIN
    INSERT INTO public.attendance (session_id, client_id, status, marked_by)
    VALUES (v_future_session_id, v_client1_id, 'present', v_admin_id);
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Expected future session attendance rejection'; END IF;

  -- 10. Verify cancelled session attendance rejection
  INSERT INTO public.session_participants (session_id, client_id) VALUES (v_cancelled_session_id, v_client1_id);
  v_caught := false;
  BEGIN
    INSERT INTO public.attendance (session_id, client_id, status, marked_by)
    VALUES (v_cancelled_session_id, v_client1_id, 'present', v_admin_id);
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Expected cancelled session attendance rejection'; END IF;

  -- 11. Simulate authenticated client_1 RLS isolation
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_client1_id::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Client 1 must only see own profile, saw %', v_count; END IF;

  SELECT count(*) INTO v_count FROM public.client_private_details;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Client 1 must never read client_private_details'; END IF;

  SELECT count(*) INTO v_count FROM public.audit_logs;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Client 1 must never read audit_logs'; END IF;

  v_caught := false;
  BEGIN
    UPDATE public.profiles SET role = 'admin' WHERE id = v_client1_id;
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;
  -- Note: RLS with no UPDATE policy yields 0 rows affected rather than exception in PostgreSQL UPDATE; check role unchanged
  RESET ROLE;
  PERFORM 1 FROM public.profiles WHERE id = v_client1_id AND role = 'admin';
  IF FOUND THEN RAISE EXCEPTION 'Privilege escalation detected!'; END IF;

  -- 12. Simulate inactive client RLS denial
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_inactive_id::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Inactive client must not read even own profile'; END IF;

  SELECT count(*) INTO v_count FROM public.attendance;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Inactive client must not read attendance'; END IF;

  RESET ROLE;
  RAISE NOTICE 'ALL DATABASE & RLS VERIFICATION CHECKS PASSED';
END $$;

ROLLBACK;
