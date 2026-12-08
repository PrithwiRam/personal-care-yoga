import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "320px", width: 320, height: 640 },
  { name: "375px", width: 375, height: 812 },
  { name: "390px", width: 390, height: 844 },
  { name: "768px", width: 768, height: 1024 },
  { name: "1024px", width: 1024, height: 768 },
  { name: "1440px", width: 1440, height: 900 },
];

test.describe("Static build, PWA, and responsiveness checks", () => {
  test("serves PWA manifest, service worker, offline page, and icons", async ({
    request,
  }) => {
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((i: { sizes: string }) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i: { sizes: string }) => i.sizes === "512x512")).toBe(true);

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    const swText = await swRes.text();
    expect(swText).toContain("offline.html");

    const offlineRes = await request.get("/offline.html");
    expect(offlineRes.status()).toBe(200);

    const icon192 = await request.get("/icons/icon-192x192.png");
    expect(icon192.status()).toBe(200);
    const icon512 = await request.get("/icons/icon-512x512.png");
    expect(icon512.status()).toBe(200);
  });

  test("renders login page cleanly across all target mobile and desktop viewports", async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/login");

      // Wait until hydration settles (either Login form or Config view if env not injected at build time)
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > window.innerWidth;
      });
      expect(overflow, `Horizontal overflow detected at ${vp.name}`).toBe(false);
    }
  });
});

test.describe("Interactive auth and role-guarded portal flows (with mocked Supabase API)", () => {
  const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const CLIENT_ID = "11111111-1111-4111-8111-111111111111";
  const SESSION_ID = "55555555-5555-4555-8555-555555555555";

  test.beforeEach(async ({ page }) => {
    // Only run mocked Supabase flow if the static build was compiled with a Supabase URL
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
  });

  test("shows login form or clear env configuration guidance when env vars are unset", async ({
    page,
  }) => {
    const hasConfigPrompt = await page
      .getByText("Supabase Configuration Required")
      .isVisible()
      .catch(() => false);

    if (hasConfigPrompt) {
      await expect(page.getByText("NEXT_PUBLIC_SUPABASE_URL")).toBeVisible();
      return;
    }

    // If built with Supabase URL, verify login validation & show/hide toggle
    await expect(page.getByLabel("Email Address")).toBeVisible();
    const pwInput = page.getByLabel("Password", { exact: true });
    await expect(pwInput).toBeVisible();
    await expect(pwInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(pwInput).toHaveAttribute("type", "text");

    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText("Please enter a valid email address")).toBeVisible();
  });

  test("mocked admin attendance flow & client isolation when configured", async ({
    page,
  }) => {
    const hasConfigPrompt = await page
      .getByText("Supabase Configuration Required")
      .isVisible()
      .catch(() => false);

    test.skip(
      hasConfigPrompt,
      "Skipped live-shape UI mock flow because static build did not receive NEXT_PUBLIC_SUPABASE_URL at build time.",
    );

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    let savedStatus: "present" | "absent" | null = null;
    let activeRole: "admin" | "client" = "admin";

    await page.route(/^https:\/\/[a-z0-9-]+\.supabase\.co\/.*/, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname;

      if (path.endsWith("/rest/v1/rpc/get_public_studio_info")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([
            {
              studio_name: "Personal Care Yoga",
              studio_logo: null,
              timezone: "Asia/Kolkata",
              theme_preference: "sage",
            },
          ]),
        });
      }

      if (path.endsWith("/auth/v1/token")) {
        const body = JSON.parse(req.postData() || "{}");
        activeRole = String(body.email || "").includes("client") ? "client" : "admin";
        const uid = activeRole === "admin" ? ADMIN_ID : CLIENT_ID;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            access_token: `mock-jwt-${activeRole}`,
            token_type: "bearer",
            expires_in: 3600,
            refresh_token: "mock-refresh",
            user: {
              id: uid,
              email: body.email,
              aud: "authenticated",
              role: "authenticated",
            },
          }),
        });
      }

      if (path.endsWith("/auth/v1/user")) {
        const uid = activeRole === "admin" ? ADMIN_ID : CLIENT_ID;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: uid,
            email: activeRole === "admin" ? "admin@studio.test" : "client@studio.test",
            aud: "authenticated",
            role: "authenticated",
          }),
        });
      }

      if (path.endsWith("/rest/v1/profiles")) {
        const accept = req.headers()["accept"] || "";
        const single = accept.includes("vnd.pgrst.object+json");
        const eqId = url.searchParams.get("id");
        const adminProfile = {
          id: ADMIN_ID,
          membership_id: null,
          full_name: "Guru Asha",
          email: "admin@studio.test",
          phone: null,
          role: "admin",
          joining_date: "2026-01-01",
          is_active: true,
          deactivated_at: null,
          must_change_password: false,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        };
        const clientProfile = {
          id: CLIENT_ID,
          membership_id: "YS001",
          full_name: "Ananya Rao",
          email: "client@studio.test",
          phone: "9876543210",
          role: "client",
          joining_date: "2026-10-01",
          cycle_start_date: "2026-10-01",
          cycle_end_date: "2026-11-01",
          monthly_fee: 1500,
          is_active: true,
          deactivated_at: null,
          must_change_password: false,
          created_at: "2026-10-01T00:00:00Z",
          updated_at: "2026-10-01T00:00:00Z",
        };

        if (single) {
          const item =
            eqId === `eq.${ADMIN_ID}` || (!eqId && activeRole === "admin")
              ? adminProfile
              : clientProfile;
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(item),
          });
        }
        if (eqId === `eq.${ADMIN_ID}`) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify([adminProfile]),
          });
        }
        if (eqId === `eq.${CLIENT_ID}`) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify([clientProfile]),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([clientProfile]),
        });
      }

      if (path.endsWith("/rest/v1/studio_settings")) {
        const accept = req.headers()["accept"] || "";
        const single = accept.includes("vnd.pgrst.object+json");
        const row = {
          id: "00000000-0000-4000-8000-000000000001",
          singleton_key: true,
          studio_name: "Personal Care Yoga",
          studio_logo: null,
          contact_number: null,
          address: null,
          timezone: "Asia/Kolkata",
          default_session_name: "Morning Yoga",
          default_session_time: "07:00:00",
          theme_preference: "sage",
          updated_at: "2026-01-01T00:00:00Z",
        };
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(single ? row : [row]),
        });
      }

      if (path.endsWith("/rest/v1/sessions")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([
            {
              id: SESSION_ID,
              session_date: today,
              session_name: "Morning Yoga",
              batch_id: null,
              start_time: "07:00:00",
              end_time: "08:00:00",
              status: "scheduled",
              created_by: ADMIN_ID,
              created_at: "2026-12-07T00:00:00Z",
              updated_at: "2026-12-07T00:00:00Z",
            },
          ]),
        });
      }

      if (path.endsWith("/rest/v1/session_participants")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([
            {
              id: "part-1",
              session_id: SESSION_ID,
              client_id: CLIENT_ID,
              created_at: "2026-12-07T00:00:00Z",
            },
          ]),
        });
      }

      if (path.endsWith("/rest/v1/attendance")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            savedStatus
              ? [
                  {
                    id: "att-1",
                    session_id: SESSION_ID,
                    client_id: CLIENT_ID,
                    status: savedStatus,
                    notes: null,
                    marked_by: ADMIN_ID,
                    marked_at: "2026-12-07T07:30:00Z",
                    updated_at: "2026-12-07T07:30:00Z",
                  },
                ]
              : [],
          ),
        });
      }

      if (path.endsWith("/rest/v1/rpc/save_session_attendance")) {
        const body = JSON.parse(req.postData() || "{}");
        const first = body.p_entries?.[0];
        if (first?.status === "present" || first?.status === "absent") {
          savedStatus = first.status;
        } else if (first?.status === "unmarked") {
          savedStatus = null;
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            session_id: SESSION_ID,
            eligible_count: 1,
            present_count: savedStatus === "present" ? 1 : 0,
            absent_count: savedStatus === "absent" ? 1 : 0,
            unmarked_count: savedStatus ? 0 : 1,
          }),
        });
      }

      if (path.endsWith("/rest/v1/rpc/update_my_attendance_remark")) {
        return route.fulfill({
          status: 204,
          body: "",
        });
      }

      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    });

    // 1. Admin login and mark attendance
    await page.getByLabel("Email Address").fill("admin@studio.test");
    await page.getByLabel("Password", { exact: true }).fill("AdminPass123!");
    await page.getByRole("button", { name: "Sign In" }).click();

    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByText("Personal Care Yoga").first()).toBeVisible();
    await expect(page.getByText("Studio Dashboard")).toBeVisible();
    await expect(page.getByText("Total Classes / Client")).toBeVisible();
    await expect(page.getByText("7-Day Attendance Trend")).toHaveCount(0);
    await expect(page.getByText("Unmarked")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Add Client/i })).toHaveCount(1);
    await expect(page.getByText("Add New Client")).toHaveCount(0);
    // Newly added client appears on dashboard; clicking opens short details & quick AM/PM attendance
    await expect(page.getByText("Ananya Rao")).toBeVisible();
    await page.getByRole("button", { name: "Add Attendance" }).first().click();
    await expect(page.getByText("Morning Session (AM)")).toBeVisible();
    await expect(page.getByText("Evening Session (PM)")).toBeVisible();
    await expect(page.getByText("Hours Taken (Duration)")).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    await page.goto("/admin/clients");
    const timingFilter = page.getByLabel("Filter by session timing");
    await expect(timingFilter).toBeVisible();
    await expect(timingFilter.locator('option[value="morning"]')).toHaveText("Morning Session");
    await expect(timingFilter.locator('option[value="evening"]')).toHaveText("Evening Session");
    await expect(page.getByText(/Flexible/i)).toHaveCount(0);

    await page.getByRole("button", { name: "Add Client" }).click();
    await expect(page.getByLabel("Write Session Time (custom)")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.goto("/admin/attendance");
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByText("Ananya Rao")).toBeVisible();
    await expect(page.getByText("Instructor Remarks").first()).toBeVisible();
    await expect(page.getByText("Unmarked")).toHaveCount(0);
    const adminAttOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(adminAttOverflow, "Mobile overflow on /admin/attendance").toBe(false);

    await page.getByRole("button", { name: "Present", exact: true }).click();
    await page.getByRole("button", { name: "Mark Attendance", exact: true }).click();
    await expect(page.getByText("Marked Ananya Rao as Present.")).toBeVisible();

    // Verify browser refresh keeps state
    await page.reload();
    await expect(page.getByText("PRESENT", { exact: true })).toBeVisible();

    // Verify /admin/reports on mobile 375px has no overflow
    await page.goto("/admin/reports");
    await expect(page.getByRole("heading", { name: /Monthly Session Report/ })).toBeVisible();
    const adminReportsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(adminReportsOverflow, "Mobile overflow on /admin/reports").toBe(false);

    // 2. Sign out, log in as Client, and verify role isolation & read-only portal
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "Logout" }).first().click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Email Address").fill("client@studio.test");
    await page.getByLabel("Password", { exact: true }).fill("ClientPass123!");
    await page.getByRole("button", { name: "Sign In" }).click();

    await expect(page).toHaveURL(/\/client/);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByText("Personal Care Yoga").first()).toBeVisible();
    await expect(page.getByText("Namaste, Ananya Rao")).toBeVisible();
    await expect(page.getByText("Total Classes")).toBeVisible();
    await expect(page.getByText("Unmarked")).toHaveCount(0);
    const clientOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(clientOverflow, "Mobile overflow on /client").toBe(false);

    // Verify /client/attendance mobile cards and zero overflow
    await page.goto("/client/attendance");
    await expect(page.getByText("My Attendance")).toBeVisible();
    const clientAttOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(clientAttOverflow, "Mobile overflow on /client/attendance").toBe(false);

    // Attempting to navigate to /admin as client must redirect back to /client
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/client/);
  });
});
