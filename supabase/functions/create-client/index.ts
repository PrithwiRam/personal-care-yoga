import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import {
  createServiceClient,
  getStudioToday,
  requireActiveAdmin,
} from "../_shared/auth.ts";
import {
  addOneMonthIso,
  generateTemporaryPassword,
  isIsoDate,
  isUuid,
  normalizeEmail,
  validatePassword,
} from "../_shared/validation.ts";

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, 405, { error: "Method not allowed" });
  }

  let createdAuthUserId: string | null = null;

  try {
    const supabaseAdmin = createServiceClient();
    const authResult = await requireActiveAdmin(req, supabaseAdmin);
    if ("status" in authResult) {
      return jsonResponse(req, authResult.status, { error: authResult.message });
    }
    const { actor } = authResult;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(req, 400, { error: "Invalid JSON request body" });
    }

    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    if (fullName.length < 2 || fullName.length > 120) {
      return jsonResponse(req, 400, { error: "Full name must be between 2 and 120 characters" });
    }

    const email = normalizeEmail(body.email);
    if (!email) {
      return jsonResponse(req, 400, { error: "Please enter a valid email address" });
    }

    const phone =
      typeof body.phone === "string" && body.phone.trim().length > 0
        ? body.phone.trim().slice(0, 30)
        : null;

    const studioToday = await getStudioToday(supabaseAdmin);
    const joiningDate =
      body.joiningDate === undefined || body.joiningDate === ""
        ? studioToday
        : body.joiningDate;
    if (!isIsoDate(joiningDate)) {
      return jsonResponse(req, 400, { error: "Joining date must be a valid YYYY-MM-DD date" });
    }

    const cycleStartDate =
      typeof body.cycleStartDate === "string" && isIsoDate(body.cycleStartDate)
        ? body.cycleStartDate
        : joiningDate;

    const cycleEndDate =
      typeof body.cycleEndDate === "string" && isIsoDate(body.cycleEndDate)
        ? body.cycleEndDate
        : addOneMonthIso(cycleStartDate);

    if (cycleEndDate < cycleStartDate) {
      return jsonResponse(req, 400, {
        error: "End date must be on or after the start date",
      });
    }

    let monthlyFee: number | null = null;
    if (body.monthlyFee !== undefined && body.monthlyFee !== null && body.monthlyFee !== "") {
      const parsedFee = Number(body.monthlyFee);
      if (Number.isNaN(parsedFee) || parsedFee < 0) {
        return jsonResponse(req, 400, { error: "Fee must be a non-negative number" });
      }
      monthlyFee = Math.round(parsedFee * 100) / 100;
    }

    let batchId: string | null = null;
    if (body.batchId !== undefined && body.batchId !== null && body.batchId !== "") {
      if (!isUuid(body.batchId)) {
        return jsonResponse(req, 400, { error: "Invalid batch identifier" });
      }
      const { data: batchExists } = await supabaseAdmin
        .from("batches")
        .select("id")
        .eq("id", body.batchId)
        .maybeSingle();
      if (!batchExists) {
        return jsonResponse(req, 400, { error: "Selected batch was not found" });
      }
      batchId = body.batchId;
    }

    const isActive = typeof body.isActive === "boolean" ? body.isActive : true;
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "";

    let temporaryPassword: string;
    if (
      typeof body.temporaryPassword === "string" &&
      body.temporaryPassword.trim().length > 0
    ) {
      temporaryPassword = body.temporaryPassword;
      const pwError = validatePassword(temporaryPassword);
      if (pwError) {
        return jsonResponse(req, 400, { error: pwError });
      }
    } else {
      temporaryPassword = generateTemporaryPassword(12);
    }

    // Check email uniqueness in profiles before creating auth user
    const { data: existingProfile } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();

    if (existingProfile) {
      return jsonResponse(req, 409, {
        error: "A client or administrator with this email address already exists",
      });
    }

    const { data: authCreateData, error: authCreateError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName },
        ...(isActive ? {} : { ban_duration: "876000h" }),
      });

    if (authCreateError || !authCreateData.user) {
      const msg = authCreateError?.message?.toLowerCase() ?? "";
      if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
        return jsonResponse(req, 409, {
          error: "An account with this email address already exists",
        });
      }
      return jsonResponse(req, 400, {
        error: "Unable to create authentication account. Please verify the details.",
      });
    }

    createdAuthUserId = authCreateData.user.id;

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .insert({
        id: createdAuthUserId,
        full_name: fullName,
        email,
        phone,
        role: "client",
        joining_date: joiningDate,
        cycle_start_date: cycleStartDate,
        cycle_end_date: cycleEndDate,
        monthly_fee: monthlyFee,
        is_active: isActive,
        deactivated_at: isActive ? null : new Date().toISOString(),
        must_change_password: true,
      })
      .select(
        "id, membership_id, full_name, email, phone, role, joining_date, cycle_start_date, cycle_end_date, monthly_fee, is_active, must_change_password, created_at",
      )
      .single();

    if (profileError || !profile) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      createdAuthUserId = null;
      return jsonResponse(req, 500, {
        error: "Failed to create client profile. Account creation was rolled back.",
      });
    }

    const { error: detailsError } = await supabaseAdmin
      .from("client_private_details")
      .insert({
        client_id: createdAuthUserId,
        administrator_notes: notes,
      });

    if (detailsError) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      createdAuthUserId = null;
      return jsonResponse(req, 500, {
        error: "Failed to store client details. Account creation was rolled back.",
      });
    }

    const { error: periodError } = await supabaseAdmin
      .from("membership_periods")
      .insert({
        client_id: createdAuthUserId,
        batch_id: batchId,
        start_date: joiningDate,
        end_date: isActive ? null : joiningDate,
      });

    if (periodError) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      createdAuthUserId = null;
      return jsonResponse(req, 500, {
        error: "Failed to initialize membership period. Account creation was rolled back.",
      });
    }

    // Add newly active client to today's/future scheduled sessions matching their batch
    if (isActive) {
      const minDate = joiningDate > studioToday ? joiningDate : studioToday;
      let sessionsQuery = supabaseAdmin
        .from("sessions")
        .select("id, batch_id")
        .eq("status", "scheduled")
        .gte("session_date", minDate);

      if (batchId) {
        sessionsQuery = sessionsQuery.or(`batch_id.is.null,batch_id.eq.${batchId}`);
      } else {
        sessionsQuery = sessionsQuery.is("batch_id", null);
      }

      const { data: matchingSessions } = await sessionsQuery;
      if (matchingSessions && matchingSessions.length > 0) {
        await supabaseAdmin.from("session_participants").upsert(
          matchingSessions.map((s: { id: string }) => ({
            session_id: s.id,
            client_id: createdAuthUserId!,
          })),
          { onConflict: "session_id,client_id", ignoreDuplicates: true },
        );
      }
    }

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: actor.id,
      action: "client_created",
      entity_type: "profiles",
      entity_id: profile.id,
      previous_values: null,
      new_values: {
        membership_id: profile.membership_id,
        full_name: profile.full_name,
        email: profile.email,
        joining_date: profile.joining_date,
        batch_id: batchId,
        is_active: profile.is_active,
      },
    });

    return jsonResponse(req, 201, {
      client: profile,
      batchId,
      temporaryPassword,
    });
  } catch (err) {
    console.error("create-client error:", err instanceof Error ? err.message : "unknown");
    if (createdAuthUserId) {
      try {
        const supabaseAdmin = createServiceClient();
        await supabaseAdmin.auth.admin.deleteUser(createdAuthUserId);
      } catch {
        // Best effort cleanup
      }
    }
    return jsonResponse(req, 500, {
      error: "An unexpected error occurred while creating the client account",
    });
  }
});
