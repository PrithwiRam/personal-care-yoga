import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import { createServiceClient, requireActiveAdmin } from "../_shared/auth.ts";
import {
  generateTemporaryPassword,
  isUuid,
  validatePassword,
} from "../_shared/validation.ts";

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

    const clientId = body.clientId;
    if (!isUuid(clientId)) {
      return jsonResponse(req, 400, { error: "Invalid client identifier" });
    }

    const { data: target, error: targetErr } = await supabaseAdmin
      .from("profiles")
      .select("id, email, full_name, membership_id, role, is_active")
      .eq("id", clientId)
      .maybeSingle();

    if (targetErr || !target) {
      return jsonResponse(req, 404, { error: "Client account not found" });
    }

    if (target.role !== "client") {
      return jsonResponse(req, 400, { error: "Password reset endpoint applies only to clients" });
    }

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

    const { error: updateAuthErr } = await supabaseAdmin.auth.admin.updateUserById(
      clientId,
      { password: temporaryPassword },
    );

    if (updateAuthErr) {
      return jsonResponse(req, 500, { error: "Failed to reset client password" });
    }

    // Revoke active sessions where supported so old sessions cannot bypass password rotation
    await supabaseAdmin.auth.admin.signOut(clientId, "global").catch(() => null);

    const { error: flagErr } = await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", clientId);

    if (flagErr) {
      return jsonResponse(req, 500, {
        error: "Password updated, but failed to enforce first-login change requirement",
      });
    }

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: actor.id,
      action: "client_password_reset",
      entity_type: "profiles",
      entity_id: clientId,
      previous_values: null,
      new_values: {
        membership_id: target.membership_id,
        must_change_password: true,
      },
    });

    return jsonResponse(req, 200, {
      clientId: target.id,
      email: target.email,
      fullName: target.full_name,
      temporaryPassword,
    });
  } catch (err) {
    console.error("reset-client-password error:", err instanceof Error ? err.message : "unknown");
    return jsonResponse(req, 500, {
      error: "An unexpected error occurred while resetting the password",
    });
  }
});
