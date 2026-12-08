# Yoga Studio Attendance Management System

A production-ready, mobile-first, zero-recurring-cost **Yoga Studio Attendance & Membership Management System** designed for small yoga studios (20–30 members) and a single instructor/administrator.

Built with **Next.js (App Router, Static Export)**, **TypeScript**, **Tailwind CSS**, **Supabase (PostgreSQL, Auth, RLS, Storage, Edge Functions)**, and deployed on **Cloudflare Pages** as an installable **Progressive Web App (PWA)**.

---

## Features

- **Role-Based Access (ADMIN & CLIENT)**:
  - **Administrator (Instructor)**: Full control over clients, batches, sessions, daily and historical attendance marking, reports, attendance register, CSV exports, and studio branding.
  - **Client (Member)**: Strictly read-only access to their own profile, personal attendance calendar, filtered attendance history, monthly/overall statistics, and self-service password change.
- **No Public Self-Signup**: Accounts are created solely by an active administrator via privileged Edge Functions.
- **Fast Mobile-First Attendance Marking**:
  - One-hand friendly Present / Absent buttons, live counters, instant search, bulk actions with confirmation, unsaved-change protection, and transaction-safe bulk saves.
  - Automatic today session creation so no pre-configuration is required.
- **Accurate Historical Eligibility & Attendance Rules**:
  - Uses `session_participants` snapshots and `membership_periods` so deactivations, reactivations, and batch changes never corrupt past reports.
  - Cancelled, future, scheduled, and pre-joining sessions are excluded from attendance percentages.
  - Unmarked sessions are tracked separately and never treated as absent; `N/A` is displayed instead of dividing by zero.
- **Reports & Backups**:
  - Daily session report, monthly summary report, traditional attendance register (`P / A / U / C / -`), print-friendly views, and formula-injection-safe CSV exports.
- **Installable PWA**:
  - Standalone mobile app experience on Android and iOS without app store publishing. Safe static asset caching only—private user data and auth responses are never cached.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router, `output: "export"`), React 19, TypeScript (strict), Tailwind CSS v4 |
| UI & Visualization | Radix UI primitives, Lucide React, Recharts, Sonner, React Hook Form, Zod, date-fns |
| Backend & Database | Supabase PostgreSQL, Supabase Auth, Row Level Security (RLS), Supabase Edge Functions (Deno), Supabase Storage |
| Hosting | Cloudflare Pages (free tier) + Supabase (free tier) |
| Testing | Vitest, React Testing Library, Playwright |

---

## Architecture Overview

- **Zero Next.js server runtime required**: Every route compiles to static HTML/JS/CSS in `out/` via `output: "export"`. Query parameters (`/admin/clients/detail?id=...`, `/admin/attendance?sessionId=...&date=...`) are used instead of runtime dynamic segments.
- **Database-enforced security**: Every table enforces Row Level Security (RLS) with non-recursive `SECURITY DEFINER` helpers (`is_active_admin()`, `is_active_client()`, `is_active_user()`). Inactive clients are immediately denied access at both Supabase Auth and PostgreSQL RLS layers.
- **Privileged Edge Functions**: Account creation (`create-client`), editing/deactivation/reactivation/deletion (`manage-client`), admin password resets (`reset-client-password`), and password updates (`change-password`) execute server-side in Supabase Edge Functions using the `SUPABASE_SERVICE_ROLE_KEY` secret (never exposed to the frontend).

---

## Project Structure

```text
├── app/
│   ├── page.tsx                  # Root role-aware redirect
│   ├── layout.tsx                # Global providers, metadata, PWA shell
│   ├── globals.css               # Wellness color palette & print styles
│   ├── manifest.ts               # Web app manifest (force-static)
│   ├── not-found.tsx             # Static 404 page
│   ├── login/                    # Unified login screen
│   ├── forgot-password/          # Password recovery request
│   ├── reset-password/           # Recovery password completion
│   ├── change-password/          # Mandatory first-login & password update
│   ├── admin/                    # Protected instructor portal
│   │   ├── page.tsx              # Studio dashboard & charts
│   │   ├── attendance/           # Daily & historical attendance sheet
│   │   ├── clients/              # Client list & detail (?id=)
│   │   ├── sessions/             # Class session scheduling & lifecycle
│   │   ├── batches/              # Optional class batches
│   │   ├── reports/              # Daily, monthly, register, CSV & print
│   │   └── settings/             # Studio branding, timezone & audit log
│   └── client/                   # Protected read-only member portal
│       ├── page.tsx              # Welcome, stats & attendance calendar
│       ├── attendance/           # Interactive calendar & filterable history
│       └── profile/              # Read-only membership & password change
├── components/                   # UI primitives, shells, charts & dialogs
├── lib/                          # Supabase client, auth context, calculations, CSV & Zod
├── public/                       # Icons, logo.svg, sw.js, offline.html, _headers
├── supabase/
│   ├── config.toml
│   ├── migrations/               # 0001..0004 SQL migrations
│   └── functions/                # Deno Edge Functions + shared helpers
├── tests/                        # Vitest unit/security, Playwright E2E, SQL tests
└── docs/                         # Admin, Client, Deployment, Database & Security guides
```

---

## Quick Local Setup

### Prerequisites

- Node.js 22+ and npm
- A free [Supabase](https://supabase.com) project
- (Optional) [Supabase CLI](https://supabase.com/docs/guides/cli) for deploying migrations & Edge Functions

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your Supabase project values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-or-anon-key
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> Never put `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` or any `NEXT_PUBLIC_` variable.

### 3. Apply Database Migrations

Run the SQL files in `supabase/migrations/` in order (`0001` through `0004`) via the Supabase SQL Editor or Supabase CLI (`supabase db push`). See [docs/DATABASE.md](docs/DATABASE.md).

### 4. Deploy Edge Functions & Secrets

```bash
supabase secrets set ALLOWED_ORIGINS=http://localhost:3000,https://your-site.pages.dev
supabase functions deploy create-client
supabase functions deploy manage-client
supabase functions deploy reset-client-password
supabase functions deploy change-password
```

### 5. Create the Initial Administrator Account

1. In your Supabase Dashboard → **Authentication → Users**, click **Add User** (enable **Auto Confirm User**).
2. Copy the created user's UUID.
3. In the Supabase **SQL Editor**, insert their administrator profile:

```sql
INSERT INTO public.profiles (id, membership_id, full_name, email, role, is_active, must_change_password)
VALUES (
  'PASTE-AUTH-USER-UUID-HERE',
  NULL,
  'Studio Instructor',
  'instructor@example.com',
  'admin',
  true,
  false
);
```

### 6. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000` and sign in as the administrator.

---

## Testing & Build Verification

```bash
npm run lint         # ESLint checks
npm run typecheck    # TypeScript strict mode check
npm test             # Vitest unit, security & component tests
npm run build        # Static export into ./out
npm run test:e2e     # Playwright tests against static ./out server
```

For full details on setup, production deployment to Cloudflare Pages, PWA installation, backups, and troubleshooting, read the guides in `docs/`:

- [Administrator Guide](docs/ADMIN_GUIDE.md) (written for non-technical instructors)
- [Client Member Guide](docs/CLIENT_GUIDE.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Database Architecture & Backup Guide](docs/DATABASE.md)
- [Security Architecture](docs/SECURITY.md)
