import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import {
  createServiceClient,
  getStudioToday,
  requireActiveAdmin,
  subtractDaysIso,
} from "../_shared/auth.ts";
import {
  addOneMonthIso,
  isIsoDate,
  isUuid,
  normalizeEmail,
} from "../_shared/validation.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

async function syncClientIntoFutureScheduledSessions(
  supabaseAdmin: SupabaseClient,
  clientId: string,
  minDate: string,
  batchId: string | null,
) {
  let query = supabaseAdmin
    .from("sessions")
    .select("id")
    .eq("status", "scheduled")
    .gte("session_date", minDate);

  if (batchId) {
    query = query.or(`batch_id.is.null,batch_id.eq.${batchId}`);
  } else {
    query = query.is("batch_id", null);
  }

  const { data: sessions } = await query;
  if (sessions && sessions.length > 0) {
    await supabaseAdmin.from("session_participants").upsert(
      sessions.map((s: { id: string }) => ({ session_id: s.id, client_id: clientId })),
      { onConflict: "session_id,client_id", ignoreDuplicates: true },
    );
  }
}

async function removeClientFromFutureUnmarkedSessions(
  supabaseAdmin: SupabaseClient,
  clientId: string,
  fromDate: string,
) {
  const { data: futureSessions } = await supabaseAdmin
    .from("sessions")
    .select("id, session_date, status")
    .eq("status", "scheduled")
    .gte("session_date", fromDate);

  if (!futureSessions || futureSessions.length === 0) return;

  for (const session of futureSessions) {
    const { data: existingAtt } = await supabaseAdmin
      .from("attendance")
      .select("id")
      .eq("session_id", session.id)
      .eq("client_id", clientId)
      .maybeSingle();

    if (!existingAtt) {
      await supabaseAdmin
        .from("session_participants")
        .delete()
        .eq("session_id", session.id)
        .eq("client_id", clientId);
    }
  }
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, 405, { error: "Method not allowed" });
  }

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

    const action = typeof body.action === "string" ? body.action : "update";
    const clientId = body.clientId;
    if (!isUuid(clientId)) {
      return jsonResponse(req, 400, { error: "Invalid client identifier" });
    }

    if (clientId === actor.id) {
      return jsonResponse(req, 400, {
        error: "Administrators cannot use client management actions on their own account",
      });
    }

    const { data: target, error: targetError } = await supabaseAdmin
      .from("profiles")
      .select(
        "id, membership_id, full_name, email, phone, role, joining_date, cycle_start_date, cycle_end_date, monthly_fee, is_active, deactivated_at",
      )
      .eq("id", clientId)
      .maybeSingle();

    if (targetError || !target) {
      return jsonResponse(req, 404, { error: "Client account not found" });
    }

    if (target.role !== "client") {
      return jsonResponse(req, 400, { error: "Target user is not a client account" });
    }

    const studioToday = await getStudioToday(supabaseAdmin);

    if (action === "delete") {
      if (body.confirmPermanentDelete !== true) {
        return jsonResponse(req, 400, {
          error: "Explicit confirmation is required before permanently deleting a client",
        });
      }

      await supabaseAdmin.from("audit_logs").insert({
        actor_id: actor.id,
        action: "client_permanently_deleted",
        entity_type: "profiles",
        entity_id: target.id,
        previous_values: {
          membership_id: target.membership_id,
          full_name: target.full_name,
          email: target.email,
          joining_date: target.joining_date,
        },
        new_values: null,
      });

      const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(clientId);
      if (deleteErr) {
        return jsonResponse(req, 500, { error: "Failed to delete client account" });
      }

      return jsonResponse(req, 200, { deleted: true, clientId });
    }

    if (action === "deactivate") {
      const deactivationDate =
        typeof body.effectiveDate === "string" && isIsoDate(body.effectiveDate)
          ? body.effectiveDate
          : studioToday;

      const { data: openPeriod } = await supabaseAdmin
        .from("membership_periods")
        .select("id, start_date")
        .eq("client_id", clientId)
        .is("end_date", null)
        .maybeSingle();

      if (openPeriod) {
        const endDate =
          deactivationDate < openPeriod.start_date
            ? openPeriod.start_date
            : deactivationDate;
        await supabaseAdmin
          .from("membership_periods")
          .update({ end_date: endDate })
          .eq("id", openPeriod.id);
      }

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from("profiles")
        .update({
          is_active: false,
          deactivated_at: new Date().toISOString(),
        })
        .eq("id", clientId)
        .select("*")
        .single();

      if (updateErr) {
        return jsonResponse(req, 500, { error: "Failed to deactivate client profile" });
      }

      await supabaseAdmin.auth.admin.updateUserById(clientId, {
        ban_duration: "876000h",
      });
      await supabaseAdmin.auth.admin.signOut(clientId, "global").catch(() => null);
      await removeClientFromFutureUnmarkedSessions(supabaseAdmin, clientId, deactivationDate);

      await supabaseAdmin.from("audit_logs").insert({
        actor_id: actor.id,
        action: "client_deactivated",
        entity_type: "profiles",
        entity_id: clientId,
        previous_values: { is_active: target.is_active },
        new_values: { is_active: false, effective_date: deactivationDate },
      });

      return jsonResponse(req, 200, { client: updated });
    }

    if (action === "reactivate") {
      const reactivationDate =
        typeof body.effectiveDate === "string" && isIsoDate(body.effectiveDate)
          ? body.effectiveDate
          : studioToday;

      let batchId: string | null | undefined = undefined;
      if (body.batchId !== undefined) {
        if (body.batchId === null || body.batchId === "") {
          batchId = null;
        } else if (isUuid(body.batchId)) {
          batchId = body.batchId;
        } else {
          return jsonResponse(req, 400, { error: "Invalid batch identifier" });
        }
      }

      const { data: latestPeriod } = await supabaseAdmin
        .from("membership_periods")
        .select("id, start_date, end_date, batch_id")
        .eq("client_id", clientId)
        .order("start_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      const resolvedBatchId =
        batchId !== undefined ? batchId : (latestPeriod?.batch_id ?? null);

      if (latestPeriod && latestPeriod.end_date === null) {
        await supabaseAdmin
          .from("membership_periods")
          .update({ batch_id: resolvedBatchId })
          .eq("id", latestPeriod.id);
      } else if (
        latestPeriod &&
        latestPeriod.end_date !== null &&
        latestPeriod.end_date >= reactivationDate
      ) {
        await supabaseAdmin
          .from("membership_periods")
          .update({ end_date: null, batch_id: resolvedBatchId })
          .eq("id", latestPeriod.id);
      } else {
        const { error: insertPeriodErr } = await supabaseAdmin
          .from("membership_periods")
          .insert({
            client_id: clientId,
            batch_id: resolvedBatchId,
            start_date: reactivationDate,
            end_date: null,
          });
        if (insertPeriodErr) {
          return jsonResponse(req, 400, {
            error: "Unable to create reactivated membership period",
          });
        }
      }

      await supabaseAdmin.auth.admin.updateUserById(clientId, {
        ban_duration: "none",
      });

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from("profiles")
        .update({
          is_active: true,
          deactivated_at: null,
        })
        .eq("id", clientId)
        .select("*")
        .single();

      if (updateErr) {
        return jsonResponse(req, 500, { error: "Failed to reactivate client profile" });
      }

      const minSyncDate =
        reactivationDate > studioToday ? reactivationDate : studioToday;
      await syncClientIntoFutureScheduledSessions(
        supabaseAdmin,
        clientId,
        minSyncDate,
        resolvedBatchId,
      );

      await supabaseAdmin.from("audit_logs").insert({
        actor_id: actor.id,
        action: "client_reactivated",
        entity_type: "profiles",
        entity_id: clientId,
        previous_values: { is_active: target.is_active },
        new_values: {
          is_active: true,
          effective_date: reactivationDate,
          batch_id: resolvedBatchId,
        },
      });

      return jsonResponse(req, 200, { client: updated, batchId: resolvedBatchId });
    }

    if (action === "update") {
      const fullName =
        typeof body.fullName === "string" ? body.fullName.trim() : target.full_name;
      if (fullName.length < 2 || fullName.length > 120) {
        return jsonResponse(req, 400, {
          error: "Full name must be between 2 and 120 characters",
        });
      }

      const email =
        body.email !== undefined ? normalizeEmail(body.email) : target.email;
      if (!email) {
        return jsonResponse(req, 400, { error: "Please enter a valid email address" });
      }

      const phone =
        body.phone !== undefined
          ? typeof body.phone === "string" && body.phone.trim().length > 0
            ? body.phone.trim().slice(0, 30)
            : null
          : target.phone;

      const joiningDate =
        body.joiningDate !== undefined ? body.joiningDate : target.joining_date;
      if (!isIsoDate(joiningDate)) {
        return jsonResponse(req, 400, { error: "Invalid joining date" });
      }

      const cycleStartDate =
        typeof body.cycleStartDate === "string" && isIsoDate(body.cycleStartDate)
          ? body.cycleStartDate
          : (target.cycle_start_date ?? joiningDate);

      const cycleEndDate =
        typeof body.cycleEndDate === "string" && isIsoDate(body.cycleEndDate)
          ? body.cycleEndDate
          : (target.cycle_end_date ?? addOneMonthIso(cycleStartDate));

      if (cycleEndDate < cycleStartDate) {
        return jsonResponse(req, 400, {
          error: "End date must be on or after the start date",
        });
      }

      let monthlyFee: number | null = target.monthly_fee ?? null;
      if (body.monthlyFee !== undefined) {
        if (body.monthlyFee === null || body.monthlyFee === "") {
          monthlyFee = null;
        } else {
          const parsedFee = Number(body.monthlyFee);
          if (Number.isNaN(parsedFee) || parsedFee < 0) {
            return jsonResponse(req, 400, { error: "Fee must be a non-negative number" });
          }
          monthlyFee = Math.round(parsedFee * 100) / 100;
        }
      }

      let batchId: string | null | undefined = undefined;
      if (body.batchId !== undefined) {
        if (body.batchId === null || body.batchId === "") {
          batchId = null;
        } else if (isUuid(body.batchId)) {
          batchId = body.batchId;
        } else {
          return jsonResponse(req, 400, { error: "Invalid batch identifier" });
        }
      }

      if (email !== target.email) {
        const { data: duplicate } = await supabaseAdmin
          .from("profiles")
          .select("id")
          .ilike("email", email)
          .neq("id", clientId)
          .maybeSingle();

        if (duplicate) {
          return jsonResponse(req, 409, {
            error: "Another account is already using this email address",
          });
        }

        const { error: authUpdateErr } =
          await supabaseAdmin.auth.admin.updateUserById(clientId, {
            email,
            email_confirm: true,
            user_metadata: { full_name: fullName },
          });

        if (authUpdateErr) {
          return jsonResponse(req, 409, {
            error: "Unable to update authentication email address",
          });
        }
      } else if (fullName !== target.full_name) {
        await supabaseAdmin.auth.admin.updateUserById(clientId, {
          user_metadata: { full_name: fullName },
        });
      }

      const nextIsActive =
        typeof body.isActive === "boolean" ? body.isActive : target.is_active;

      const { data: updatedProfile, error: profileErr } = await supabaseAdmin
        .from("profiles")
        .update({
          full_name: fullName,
          email,
          phone,
          joining_date: joiningDate,
          cycle_start_date: cycleStartDate,
          cycle_end_date: cycleEndDate,
          monthly_fee: monthlyFee,
          is_active: nextIsActive,
          deactivated_at: nextIsActive
            ? null
            : (target.deactivated_at ?? new Date().toISOString()),
        })
        .eq("id", clientId)
        .select("*")
        .single();

      if (profileErr) {
        return jsonResponse(req, 500, { error: "Failed to update client profile" });
      }

      if (typeof body.notes === "string") {
        await supabaseAdmin.from("client_private_details").upsert(
          {
            client_id: clientId,
            administrator_notes: body.notes.trim().slice(0, 2000),
          },
          { onConflict: "client_id" },
        );
      }

      // Maintain historical membership periods cleanly
      const { data: openPeriod } = await supabaseAdmin
        .from("membership_periods")
        .select("id, start_date, batch_id")
        .eq("client_id", clientId)
        .is("end_date", null)
        .maybeSingle();

      if (!nextIsActive && target.is_active) {
        if (openPeriod) {
          const endDate = studioToday < openPeriod.start_date ? openPeriod.start_date : studioToday;
          await supabaseAdmin
            .from("membership_periods")
            .update({ end_date: endDate })
            .eq("id", openPeriod.id);
        }
        await supabaseAdmin.auth.admin.updateUserById(clientId, { ban_duration: "876000h" });
        await supabaseAdmin.auth.admin.signOut(clientId, "global").catch(() => null);
        await removeClientFromFutureUnmarkedSessions(supabaseAdmin, clientId, studioToday);
      } else if (nextIsActive && !target.is_active) {
        await supabaseAdmin.auth.admin.updateUserById(clientId, { ban_duration: "none" });
        if (!openPeriod) {
          await supabaseAdmin.from("membership_periods").insert({
            client_id: clientId,
            batch_id: batchId ?? null,
            start_date: studioToday,
            end_date: null,
          });
        }
        await syncClientIntoFutureScheduledSessions(
          supabaseAdmin,
          clientId,
          studioToday,
          batchId ?? null,
        );
      } else if (nextIsActive && batchId !== undefined && openPeriod) {
        if (openPeriod.batch_id !== batchId) {
          if (openPeriod.start_date < studioToday) {
            const yesterday = subtractDaysIso(studioToday, 1);
            await supabaseAdmin
              .from("membership_periods")
              .update({
                end_date: yesterday >= openPeriod.start_date ? yesterday : openPeriod.start_date,
              })
              .eq("id", openPeriod.id);

            await supabaseAdmin.from("membership_periods").insert({
              client_id: clientId,
              batch_id: batchId,
              start_date: studioToday,
              end_date: null,
            });
          } else {
            await supabaseAdmin
              .from("membership_periods")
              .update({ batch_id: batchId })
              .eq("id", openPeriod.id);
          }

          await syncClientIntoFutureScheduledSessions(
            supabaseAdmin,
            clientId,
            studioToday,
            batchId,
          );
        }
      }

      return jsonResponse(req, 200, { client: updatedProfile });
    }

    return jsonResponse(req, 400, { error: "Unsupported management action" });
  } catch (err) {
    console.error("manage-client error:", err instanceof Error ? err.message : "unknown");
    return jsonResponse(req, 500, {
      error: "An unexpected error occurred while updating the client",
    });
  }
});
