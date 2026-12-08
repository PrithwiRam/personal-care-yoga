import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function collectFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, acc);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe("Database, RLS, Edge Function, and Bundle Security Verification", () => {
  it("enables Row Level Security on every application table", () => {
    const rlsSql = readWorkspaceFile("supabase/migrations/0002_rls_and_security.sql");
    const tables = [
      "studio_settings",
      "profiles",
      "client_private_details",
      "batches",
      "membership_periods",
      "sessions",
      "session_participants",
      "attendance",
      "audit_logs",
    ];

    for (const table of tables) {
      expect(rlsSql).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
    }
  });

  it("uses non-recursive SECURITY DEFINER helpers with locked search_path", () => {
    const rlsSql = readWorkspaceFile("supabase/migrations/0002_rls_and_security.sql");
    expect(rlsSql).toContain("CREATE OR REPLACE FUNCTION public.is_active_admin()");
    expect(rlsSql).toContain("SET search_path = ''");
    expect(rlsSql).toContain("USING (id = auth.uid() AND is_active = true)");
    // audit_logs must only allow admin SELECT, no INSERT/UPDATE/DELETE policies
    const auditSection = rlsSql.slice(rlsSql.indexOf("-- audit_logs policies"));
    expect(auditSection).toContain("CREATE POLICY audit_logs_admin_select");
    expect(auditSection).not.toContain("FOR INSERT");
    expect(auditSection).not.toContain("FOR UPDATE");
    expect(auditSection).not.toContain("FOR DELETE");
    expect(auditSection).not.toContain("FOR ALL");
  });

  it("enforces eligibility foreign key and prevents future/cancelled attendance in SQL", () => {
    const schemaSql = readWorkspaceFile("supabase/migrations/0001_initial_schema.sql");
    expect(schemaSql).toContain("CONSTRAINT fk_attendance_eligible_participant");
    expect(schemaSql).toContain("REFERENCES public.session_participants (session_id, client_id)");
    expect(schemaSql).toContain("Attendance cannot be recorded or modified for a cancelled session");
    expect(schemaSql).toContain("Attendance cannot be recorded for a future session");
    expect(schemaSql).toContain("CREATE SEQUENCE IF NOT EXISTS public.membership_id_seq");
  });

  it("verifies Edge Functions authenticate JWTs and enforce active admin status", () => {
    const fnFiles = [
      "supabase/functions/create-client/index.ts",
      "supabase/functions/manage-client/index.ts",
      "supabase/functions/reset-client-password/index.ts",
    ];
    for (const f of fnFiles) {
      const code = readWorkspaceFile(f);
      expect(code).toContain("requireActiveAdmin");
    }

    const changePw = readWorkspaceFile("supabase/functions/change-password/index.ts");
    expect(changePw).toContain("requireActiveUser");
    expect(changePw).toContain("must_change_password: false");
  });

  it("never references SUPABASE_SERVICE_ROLE_KEY in frontend code", () => {
    const frontendDirs = ["app", "components", "lib", "types"];
    for (const d of frontendDirs) {
      const files = collectFiles(path.join(ROOT, d));
      for (const file of files) {
        const content = fs.readFileSync(file, "utf8");
        expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
        expect(content).not.toContain("service_role");
      }
    }
  });
});
