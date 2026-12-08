import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import {
  createAnonClient,
  createServiceClient,
  requireActiveUser,
} from "../_shared/auth.ts";
import { validatePassword } from "../_shared/validation.ts";

function isRecoveryJwt(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const claims = JSON.parse(atob(padded));
    if (!Array.isArray(claims.amr)) return false;
    return claims.amr.some(
      (entry: { method?: string }) => entry && entry.method === "recovery",
    );
  } catch {
    return false;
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
    const authResult = await requireActiveUser(req, supabaseAdmin);
    if ("status" in authResult) {
      return jsonResponse(req, authResult.status, { error: authResult.message });
    }
    const { actor } = authResult;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(req, 400, { error: "Invalid JSON request body" });
    }

    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

    const pwError = validatePassword(newPassword);
    if (pwError) {
      return jsonResponse(req, 400, { error: pwError });
    }

    const isRecovery = body.mode === "recovery" && isRecoveryJwt(actor.token);

    if (!isRecovery) {
      if (!currentPassword) {
        return jsonResponse(req, 400, { error: "Current password is required" });
      }
      if (currentPassword === newPassword) {
        return jsonResponse(req, 400, {
          error: "New password must be different from your current password",
        });
      }

      // Verify current password using an ephemeral anon client
      const anonClient = createAnonClient();
      const { error: verifyErr } = await anonClient.auth.signInWithPassword({
        email: actor.email,
        password: currentPassword,
      });

      if (verifyErr) {
        return jsonResponse(req, 401, {
          error: "Current password is incorrect",
        });
      }
    }

    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
      actor.id,
      { password: newPassword },
    );

    if (updateErr) {
      return jsonResponse(req, 500, { error: "Unable to update password" });
    }

    const { error: clearErr } = await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", actor.id);

    if (clearErr) {
      return jsonResponse(req, 500, {
        error: "Password updated, but profile state could not be finalized",
      });
    }

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: actor.id,
      action: isRecovery ? "user_password_recovered" : "user_password_changed",
      entity_type: "profiles",
      entity_id: actor.id,
      previous_values: { must_change_password: actor.mustChangePassword },
      new_values: { must_change_password: false },
    });

    return jsonResponse(req, 200, { success: true });
  } catch (err) {
    console.error("change-password error:", err instanceof Error ? err.message : "unknown");
    return jsonResponse(req, 500, {
      error: "An unexpected error occurred while changing your password",
    });
  }
});
