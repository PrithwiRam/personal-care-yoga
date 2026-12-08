"use client";

import { createClient, type SupabaseClient, type SupportedStorage } from "@supabase/supabase-js";
import { getSupabaseEnvConfig } from "./env";

const PERSISTENCE_KEY = "ys_session_persistence";

export function setRememberSessionPreference(remember: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PERSISTENCE_KEY, remember ? "local" : "session");
  } catch {
    // Ignore storage restriction errors
  }
}

export function getRememberSessionPreference(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(PERSISTENCE_KEY) !== "session";
  } catch {
    return true;
  }
}

const adaptiveStorage: SupportedStorage = {
  getItem(key: string): string | null {
    if (typeof window === "undefined") return null;
    try {
      const preferLocal = getRememberSessionPreference();
      if (preferLocal) {
        return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
      }
      return window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    if (typeof window === "undefined") return;
    try {
      const preferLocal = getRememberSessionPreference();
      if (preferLocal) {
        window.sessionStorage.removeItem(key);
        window.localStorage.setItem(key, value);
      } else {
        window.localStorage.removeItem(key);
        window.sessionStorage.setItem(key, value);
      }
    } catch {
      // Ignore storage quota errors
    }
  },
  removeItem(key: string): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore
    }
  },
};

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient {
  if (browserClient) return browserClient;

  const config = getSupabaseEnvConfig();
  if (!config.isConfigured) {
    throw new Error(
      `Supabase environment variables missing: ${config.missingVars.join(", ")}. Please configure .env.local.`,
    );
  }

  browserClient = createClient(config.url, config.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: adaptiveStorage,
    },
  });

  return browserClient;
}
