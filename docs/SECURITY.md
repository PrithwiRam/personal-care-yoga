# Security Architecture

## Defense-in-Depth Controls

1. **Row Level Security (RLS) on Every Table**:
   - Enabled on `profiles`, `client_private_details`, `batches`, `membership_periods`, `sessions`, `session_participants`, `attendance`, `audit_logs`, and `studio_settings`.
   - Non-recursive `SECURITY DEFINER` predicate functions (`is_active_admin()`, `is_active_client()`, `is_active_user()`) with locked `SET search_path = ''`.
   - **Inactive user lockout**: Policies check `is_active = true` directly in SQL so even a previously issued valid JWT token is rejected immediately after deactivation, alongside `ban_duration` and global `signOut` in Supabase Auth.

2. **Privilege Isolation**:
   - Clients have **zero** `INSERT`, `UPDATE`, or `DELETE` policies on any table.
   - Clients cannot read `client_private_details` (instructor notes), `audit_logs`, or any other client's `profiles`, `membership_periods`, `session_participants`, or `attendance`.
   - `SUPABASE_SERVICE_ROLE_KEY` exists exclusively inside Supabase Edge Functions secrets and is verified absent from frontend bundles.

3. **Edge Function Hardening**:
   - `create-client`, `manage-client`, and `reset-client-password` cryptographically validate the Bearer JWT via `supabaseAdmin.auth.getUser(token)` and confirm `role === 'admin' && is_active === true` from `public.profiles`.
   - `change-password` verifies `currentPassword` against Supabase Auth before changing the password or clearing `must_change_password = false` (preventing unauthorized flag clearance).
   - CORS origins are restricted via `ALLOWED_ORIGINS`.

4. **Database Integrity Constraints**:
   - `attendance` enforces a composite foreign key `FOREIGN KEY (session_id, client_id) REFERENCES session_participants (session_id, client_id)` so attendance can never be written for an ineligible participant.
   - Database triggers reject attendance writes on future or cancelled sessions.
   - `membership_periods` prevents overlapping date ranges and multiple open periods per client.

5. **Frontend, CSV & PWA Security**:
   - Exported CSV cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are neutralized with a leading `'` to prevent spreadsheet formula injection.
   - The PWA service worker (`public/sw.js`) caches **only** public static shell assets and never caches Supabase requests, auth tokens, or private client/admin pages.
   - `_headers` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cache-Control: no-store` on `/admin*` and `/client*` routes.
