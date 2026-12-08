"use client";

import { getSupabaseBrowserClient } from "./client";
import { getSupabaseEnvConfig } from "./env";

export async function invokeEdgeFunction<TResponse>(
  functionName: string,
  payload: Record<string, unknown>,
): Promise<TResponse> {
  const supabase = getSupabaseBrowserClient();
  const { url, publishableKey } = getSupabaseEnvConfig();

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Your session has expired. Please log in again.");
  }

  const response = await fetch(`${url}/functions/v1/${functionName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      apikey: publishableKey,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      data && typeof data.error === "string"
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data as TResponse;
}
