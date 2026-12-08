# Deployment & Production Setup Guide (Zero-Cost Stack)

This application is architected to run with **$0/month recurring hosting cost** on free tiers of **GitHub**, **Supabase**, and **Cloudflare Pages**.

---

## Step 1: Create a GitHub Repository

1. Create a new **private** or **public** GitHub repository (never commit `.env.local` or secrets—`.gitignore` already excludes `.env*`).
2. Push your local codebase:

```bash
git init
git add .
git commit -m "Initial Yoga Studio Attendance System"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Step 2: Create a Free Supabase Project

1. Sign in at [supabase.com](https://supabase.com) and create a **New Project** (Free Plan).
2. Choose a region close to your studio (for India, **Mumbai (`ap-south-1`)**).
3. Save your database password in a password manager.
4. Once provisioned, open **Project Settings → API** (or **Connect** / **API Keys**) and note:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **Publishable / Anon Key** (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)
   - **Service Role / Secret Key** (keep strictly private for Supabase CLI / Edge Functions—never put in frontend env vars).

---

## Step 3: Run Database Migrations

Run the four SQL files in `supabase/migrations/` in exact numeric order:

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_and_security.sql`
3. `supabase/migrations/0003_functions_and_audit.sql`
4. `supabase/migrations/0004_storage.sql`

### Option A: Using Supabase Dashboard (No CLI needed)
Open **SQL Editor → New Query**, paste the contents of each migration file one by one, and click **Run**.

### Option B: Using Supabase CLI
```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>
supabase db push
```

---

## Step 4: Configure Supabase Authentication

In **Supabase Dashboard → Authentication**:

1. **Sign In / Providers → Email**:
   - Keep **Email** enabled.
   - Disable **Allow new users to sign up** (public registration is disabled so only administrators can create client accounts via `create-client`).
2. **URL Configuration**:
   - **Site URL**: `https://<your-project>.pages.dev`
   - **Redirect URLs**: Add:
     - `https://<your-project>.pages.dev/reset-password`
     - `https://<your-project>.pages.dev/login`
     - `http://localhost:3000/reset-password` (for local testing)
     - `http://localhost:3000/login`

---

## Step 5: Create the Initial Administrator Account

1. In **Authentication → Users**, click **Add User → Create new user**.
2. Enter the instructor's email and a strong initial password, and check **Auto Confirm User**.
3. Copy the new user's **User UID**.
4. In **SQL Editor**, run:

```sql
INSERT INTO public.profiles (
  id,
  membership_id,
  full_name,
  email,
  role,
  joining_date,
  is_active,
  must_change_password
)
VALUES (
  'PASTE-USER-UID-HERE',
  NULL,
  'Studio Instructor',
  'instructor@example.com',
  'admin',
  CURRENT_DATE,
  true,
  false
);
```

Never hardcode admin credentials in source code or commit them to GitHub.

---

## Step 6: Deploy Supabase Edge Functions & Secrets

1. Set the allowed origins secret for CORS:

```bash
supabase secrets set ALLOWED_ORIGINS=https://<your-project>.pages.dev,http://localhost:3000
```

2. Deploy all four Edge Functions:

```bash
supabase functions deploy create-client --no-verify-jwt
supabase functions deploy manage-client --no-verify-jwt
supabase functions deploy reset-client-password --no-verify-jwt
supabase functions deploy change-password --no-verify-jwt
```

> Note: Each function explicitly verifies the incoming JWT via `supabaseAdmin.auth.getUser(token)` and checks `profiles.role` and `profiles.is_active` against the database.

---

## Step 7: Deploy Frontend to Cloudflare Pages

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Connect to Git**.
2. Select your GitHub repository.
3. Configure build settings:
   - **Production branch**: `main`
   - **Framework preset**: `Next.js (Static HTML Export)` (or `None`)
   - **Build command**: `npm run build`
   - **Build output directory**: `out`
4. Add **Environment Variables** (Production & Preview):
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<your-project-ref>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = `<your-supabase-publishable-or-anon-key>`
   - `NEXT_PUBLIC_APP_URL` = `https://<your-project>.pages.dev`
   - `NODE_VERSION` = `22`
5. Click **Save and Deploy**. Cloudflare automatically provisions HTTPS and a `*.pages.dev` subdomain at no cost.

---

## Step 8: Post-Deployment Verification Checklist

1. Open `https://<your-project>.pages.dev/login`.
2. Verify direct navigation and browser refresh on `/admin`, `/admin/clients`, `/admin/attendance`, `/client`.
3. Sign in as the administrator, customize Studio Name & Timezone under **Settings**.
4. Create a test client account, copy temporary credentials, sign in as that client in an Incognito window, verify forced password change on first login, and confirm `/admin` redirects back to `/client`.
5. Mark test attendance, refresh the browser, and confirm persistence.
6. Install the PWA on Android Chrome and iOS Safari and verify `/offline.html` behavior when offline.

---

## Free-Tier Limitations & Operational Notes

External free-tier providers do not guarantee permanent pricing or uptime SLAs. Be aware of:

- **Supabase Free Tier**:
  - Projects with **zero database/API activity for 7 consecutive days** may be paused automatically (and can be restored from the Supabase dashboard in a few minutes).
  - Database storage limit (500 MB), Storage limit (1 GB), Monthly active users (50,000 MAU), and Edge Function invocation quotas are well above what a 20–30 client studio uses (~2–10 MB total/year).
  - Built-in Supabase Auth emails have strict hourly rate limits (~2 emails/hour on default free SMTP). That is why **Administrator-Assisted Temporary Password Reset** works with zero external email dependency.
- **Cloudflare Pages Free Tier**:
  - Unlimited static bandwidth, 500 builds/month, and free HTTPS on `*.pages.dev`.
- **Backups**: Free-tier Supabase projects do not include automated daily PITR backups. Follow the monthly CSV + `pg_dump` backup workflow in [DATABASE.md](DATABASE.md).
