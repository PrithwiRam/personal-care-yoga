import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export interface AuthenticatedActor {
  id: string;
  email: string;
  role: "admin" | "client";
  isActive: boolean;
  fullName: string;
  mustChangePassword: boolean;
  token: string;
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !serviceRoleKey) {
    throw new Error("Server configuration missing Supabase service credentials");
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function createAnonClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");

  if (!url || !anonKey) {
    throw new Error("Server configuration missing Supabase public credentials");
  }

  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function requireActiveUser(
  req: Request,
  supabaseAdmin: SupabaseClient,
): Promise<{ actor: AuthenticatedActor } | { status: number; message: string }> {
  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return { status: 401, message: "Missing or invalid authorization header" };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { status: 401, message: "Missing access token" };
  }

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !userData?.user) {
    return { status: 401, message: "Invalid or expired authentication session" };
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("id, email, role, is_active, full_name, must_change_password")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return { status: 403, message: "Account profile not found" };
  }

  if (!profile.is_active) {
    return { status: 403, message: "Account is inactive. Please contact the studio administrator." };
  }

  return {
    actor: {
      id: profile.id,
      email: profile.email,
      role: profile.role,
      isActive: profile.is_active,
      fullName: profile.full_name,
      mustChangePassword: profile.must_change_password,
      token,
    },
  };
}

export async function requireActiveAdmin(
  req: Request,
  supabaseAdmin: SupabaseClient,
): Promise<{ actor: AuthenticatedActor } | { status: number; message: string }> {
  const result = await requireActiveUser(req, supabaseAdmin);
  if ("status" in result) {
    return result;
  }

  if (result.actor.role !== "admin") {
    return { status: 403, message: "Administrator privileges are required for this action" };
  }

  return result;
}

export async function getStudioToday(supabaseAdmin: SupabaseClient): Promise<string> {
  const { data } = await supabaseAdmin
    .from("studio_settings")
    .select("timezone")
    .eq("singleton_key", true)
    .maybeSingle();

  const tz = data?.timezone || "Asia/Kolkata";
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

export function subtractDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - days);
  return dt.toISOString().slice(0, 10);
}
