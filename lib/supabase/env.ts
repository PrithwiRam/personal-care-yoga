export interface SupabaseEnvConfig {
  url: string;
  publishableKey: string;
  appUrl: string;
  isConfigured: boolean;
  missingVars: string[];
}

export function getSupabaseEnvConfig(): SupabaseEnvConfig {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    ""
  ).trim();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();

  const missingVars: string[] = [];
  if (!url) missingVars.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!publishableKey) missingVars.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

  const isValidUrl = url.startsWith("https://") || url.startsWith("http://");

  return {
    url,
    publishableKey,
    appUrl,
    isConfigured: missingVars.length === 0 && isValidUrl,
    missingVars,
  };
}
