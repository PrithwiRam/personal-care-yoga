"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { clearStudioCache } from "@/lib/cache/studio-cache";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseEnvConfig } from "@/lib/supabase/env";
import type { Profile, PublicStudioInfo, StudioSettings, UserRole } from "@/types/database";

const DEFAULT_STUDIO_INFO: PublicStudioInfo = {
  studio_name: "Personal Care Yoga",
  studio_logo: null,
  timezone: "Asia/Kolkata",
  theme_preference: "sage",
};

function normalizeStudioName(name?: string | null): string {
  if (!name || name === "Serenity Yoga Studio") {
    return DEFAULT_STUDIO_INFO.studio_name;
  }
  return name;
}

interface AuthContextValue {
  isConfigured: boolean;
  missingEnvVars: string[];
  isLoading: boolean;
  user: User | null;
  profile: Profile | null;
  studioSettings: StudioSettings | null;
  publicStudio: PublicStudioInfo;
  authNotice: string | null;
  clearAuthNotice: () => void;
  refreshProfile: () => Promise<Profile | null>;
  refreshStudioSettings: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const envConfig = getSupabaseEnvConfig();
  const [isLoading, setIsLoading] = useState<boolean>(envConfig.isConfigured);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [studioSettings, setStudioSettings] = useState<StudioSettings | null>(null);
  const [publicStudio, setPublicStudio] = useState<PublicStudioInfo>(DEFAULT_STUDIO_INFO);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const profileRef = useRef<Profile | null>(null);
  const studioSettingsRef = useRef<StudioSettings | null>(null);

  useEffect(() => {
    profileRef.current = profile;
    studioSettingsRef.current = studioSettings;
  }, [profile, studioSettings]);

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const loadPublicStudio = useCallback(async () => {
    if (!envConfig.isConfigured) return;
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("get_public_studio_info");
      if (!error && Array.isArray(data) && data.length > 0) {
        const row = data[0] as PublicStudioInfo;
        setPublicStudio({
          studio_name: normalizeStudioName(row.studio_name),
          studio_logo: row.studio_logo ?? null,
          timezone: row.timezone || "Asia/Kolkata",
          theme_preference: row.theme_preference || "sage",
        });
      }
    } catch {
      // Keep default fallback branding if offline or not yet migrated
    }
  }, [envConfig.isConfigured]);

  const loadStudioSettings = useCallback(async () => {
    if (!envConfig.isConfigured) return;
    try {
      const supabase = getSupabaseBrowserClient();
      const { data } = await supabase
        .from("studio_settings")
        .select("*")
        .eq("singleton_key", true)
        .maybeSingle();
      if (data) {
        const settings = data as StudioSettings;
        const normalizedName = normalizeStudioName(settings.studio_name);
        setStudioSettings({
          ...settings,
          studio_name: normalizedName,
        });
        setPublicStudio({
          studio_name: normalizedName,
          studio_logo: settings.studio_logo ?? null,
          timezone: settings.timezone || "Asia/Kolkata",
          theme_preference: settings.theme_preference || "sage",
        });
      }
    } catch {
      // Non-fatal
    }
  }, [envConfig.isConfigured]);

  const loadProfileForUser = useCallback(
    async (authUser: User | null): Promise<Profile | null> => {
      if (!authUser || !envConfig.isConfigured) {
        setProfile(null);
        setStudioSettings(null);
        return null;
      }

      const supabase = getSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", authUser.id)
        .maybeSingle();

      if (error || !data || !data.is_active) {
        await supabase.auth.signOut().catch(() => null);
        setUser(null);
        setProfile(null);
        setStudioSettings(null);
        setAuthNotice(
          "Your account is inactive or unavailable. Please contact the studio administrator.",
        );
        return null;
      }

      const typedProfile = data as Profile;
      setProfile(typedProfile);
      await loadStudioSettings();
      return typedProfile;
    },
    [envConfig.isConfigured, loadStudioSettings],
  );

  const refreshProfile = useCallback(async (): Promise<Profile | null> => {
    if (!envConfig.isConfigured) return null;
    const supabase = getSupabaseBrowserClient();
    const {
      data: { user: currentUser },
    } = await supabase.auth.getUser();
    setUser(currentUser ?? null);
    return loadProfileForUser(currentUser ?? null);
  }, [envConfig.isConfigured, loadProfileForUser]);

  const signOut = useCallback(async () => {
    clearStudioCache();
    if (!envConfig.isConfigured) return;
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut().catch(() => null);
    setUser(null);
    setProfile(null);
    setStudioSettings(null);
  }, [envConfig.isConfigured]);

  useEffect(() => {
    if (!envConfig.isConfigured) {
      return;
    }

    let mounted = true;
    const supabase = getSupabaseBrowserClient();

    async function init() {
      const [, sessionRes] = await Promise.all([
        loadPublicStudio(),
        supabase.auth.getSession(),
      ]);
      const {
        data: { session },
      } = sessionRes;

      if (!mounted) return;

      if (session?.user) {
        const {
          data: { user: verifiedUser },
          error,
        } = await supabase.auth.getUser();

        if (!mounted) return;
        if (error || !verifiedUser) {
          await supabase.auth.signOut().catch(() => null);
          setUser(null);
          setProfile(null);
        } else {
          setUser(verifiedUser);
          await loadProfileForUser(verifiedUser);
        }
      } else {
        setUser(null);
        setProfile(null);
      }

      if (mounted) {
        setIsLoading(false);
      }
    }

    init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;
      if (event === "SIGNED_OUT" || !session?.user) {
        clearStudioCache();
        setUser(null);
        setProfile(null);
        setStudioSettings(null);
        setIsLoading(false);
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        setUser(session.user);
        if (
          profileRef.current?.id === session.user.id &&
          studioSettingsRef.current !== null
        ) {
          return;
        }
        await loadProfileForUser(session.user);
        if (mounted) setIsLoading(false);
        return;
      }

      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        setUser(session.user);
        await loadProfileForUser(session.user);
        if (mounted) setIsLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [envConfig.isConfigured, loadProfileForUser, loadPublicStudio]);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      isConfigured: envConfig.isConfigured,
      missingEnvVars: envConfig.missingVars,
      isLoading,
      user,
      profile,
      studioSettings,
      publicStudio,
      authNotice,
      clearAuthNotice,
      refreshProfile,
      refreshStudioSettings: loadStudioSettings,
      signOut,
    }),
    [
      envConfig.isConfigured,
      envConfig.missingVars,
      isLoading,
      user,
      profile,
      studioSettings,
      publicStudio,
      authNotice,
      clearAuthNotice,
      refreshProfile,
      loadStudioSettings,
      signOut,
    ],
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}

export function useRoleGuard(options?: {
  requiredRole?: UserRole;
  allowTemporaryPassword?: boolean;
}) {
  const router = useRouter();
  const auth = useAuth();
  const requiredRole = options?.requiredRole;
  const allowTemporaryPassword = options?.allowTemporaryPassword ?? false;

  const { isConfigured, isLoading, user, profile, signOut } = auth;

  useEffect(() => {
    if (!isConfigured || isLoading) return;

    if (!user || !profile) {
      router.replace("/login");
      return;
    }

    if (!profile.is_active) {
      signOut().finally(() => {
        router.replace("/login?reason=inactive");
      });
      return;
    }

    if (profile.must_change_password && !allowTemporaryPassword) {
      router.replace("/change-password");
      return;
    }

    if (requiredRole && profile.role !== requiredRole) {
      router.replace(profile.role === "admin" ? "/admin" : "/client");
    }
  }, [
    isConfigured,
    isLoading,
    user,
    profile,
    signOut,
    allowTemporaryPassword,
    requiredRole,
    router,
  ]);

  const isAuthorized =
    auth.isConfigured &&
    !auth.isLoading &&
    !!auth.user &&
    !!auth.profile &&
    auth.profile.is_active &&
    (!auth.profile.must_change_password || allowTemporaryPassword) &&
    (!requiredRole || auth.profile.role === requiredRole);

  return { ...auth, isAuthorized };
}
