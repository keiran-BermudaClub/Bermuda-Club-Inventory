import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import type { Enums, Tables } from "./database.types";

export type Profile = Tables<"profiles">;
export type Site = Tables<"sites">;
export type AppRole = Enums<"app_role">;

export const ROLE_LABELS: Record<AppRole, { label: string; description: string }> = {
  admin: {
    label: "Admin",
    description: "Full access to every club: locations, categories, people and settings.",
  },
  manager: {
    label: "Manager",
    description: "Adds and edits items and vendors, places the weekly order; sees all activity at their clubs.",
  },
  staff: {
    label: "Staff",
    description: "Finds items, records what's taken, added or counted, and reports problems.",
  },
};

const SITE_STORAGE_KEY = "bci.currentSiteId";

type AuthContextValue = {
  /** loading: checking for a saved session · signed-out · signed-in */
  status: "loading" | "signed-out" | "signed-in";
  session: Session | null;
  /** loading · ready · inactive (deactivated or no profile) · error */
  profileStatus: "loading" | "ready" | "inactive" | "error";
  profileError: Error | null;
  profile: Profile | null;
  role: AppRole | null;
  isAdmin: boolean;
  isManager: boolean;
  sites: Site[];
  /** loading · ready · error: whether the list of clubs this person can use has arrived. */
  sitesStatus: "loading" | "ready" | "error";
  refreshSites: () => Promise<unknown>;
  currentSite: Site | null;
  setCurrentSiteId: (siteId: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<unknown>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [sessionChecked, setSessionChecked] = useState(!supabase);
  const [siteId, setSiteId] = useState<string | null>(() => localStorage.getItem(SITE_STORAGE_KEY));

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionChecked(true);
    });
    // Keep this callback synchronous: Supabase warns against awaiting inside it.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) queryClient.clear();
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  const userId = session?.user.id ?? null;

  const profileQuery = useQuery({
    queryKey: ["profile", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      // Deactivated people can't read profiles, so this returns null for them.
      const { data, error } = await supabase!.from("profiles").select("*").eq("id", userId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const profile = profileQuery.data ?? null;

  const sitesQuery = useQuery({
    queryKey: ["sites", userId],
    enabled: Boolean(profile),
    queryFn: async () => {
      const { data, error } = await supabase!
        .from("sites")
        .select("*")
        .eq("is_archived", false)
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const sites = useMemo(() => sitesQuery.data ?? [], [sitesQuery.data]);
  const currentSite = sites.find((s) => s.id === siteId) ?? sites[0] ?? null;

  const setCurrentSiteId = useCallback((id: string) => {
    localStorage.setItem(SITE_STORAGE_KEY, id);
    setSiteId(id);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error("The app isn't connected to the database yet.");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    queryClient.clear();
  }, [queryClient]);

  const status: AuthContextValue["status"] = !sessionChecked
    ? "loading"
    : session
      ? "signed-in"
      : "signed-out";

  let profileStatus: AuthContextValue["profileStatus"] = "loading";
  if (profileQuery.isError) profileStatus = "error";
  else if (profileQuery.isSuccess) profileStatus = profile ? "ready" : "inactive";

  const role = profile?.role ?? null;

  const value: AuthContextValue = {
    status,
    session,
    profileStatus,
    profileError: profileQuery.error,
    profile,
    role,
    isAdmin: role === "admin",
    isManager: role === "admin" || role === "manager",
    sites,
    sitesStatus: sitesQuery.isError ? "error" : sitesQuery.isSuccess ? "ready" : "loading",
    refreshSites: sitesQuery.refetch,
    currentSite,
    setCurrentSiteId,
    signIn,
    signOut,
    refreshProfile: profileQuery.refetch,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>.");
  return ctx;
}

/** "Keiran Smith" → "Keiran"; falls back gracefully. */
export function firstName(profile: Pick<Profile, "full_name"> | null): string {
  return profile?.full_name.trim().split(/\s+/)[0] ?? "";
}

/** "Keiran Smith" → "KS" */
export function initials(profile: Pick<Profile, "full_name"> | null): string {
  const parts = profile?.full_name.trim().split(/\s+/).filter(Boolean) ?? [];
  return (parts[0]?.[0] ?? "?").toUpperCase() + (parts[1]?.[0] ?? "").toUpperCase();
}
