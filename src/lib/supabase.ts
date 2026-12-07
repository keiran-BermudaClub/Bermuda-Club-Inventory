import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || undefined;
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || undefined;

/** False until `.env.local` (or the hosting dashboard) has the Supabase values. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

/**
 * The single shared database client. `null` until Supabase is configured, so
 * screens can show a friendly "not connected yet" state instead of crashing.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!)
  : null;

/** Lightweight reachability check used by the System status page. Resolves to true when healthy. */
export async function checkSupabaseHealth(): Promise<true> {
  if (!supabaseUrl || !supabaseKey) throw new Error("Supabase is not configured yet.");
  const res = await fetch(`${supabaseUrl}/auth/v1/health`, {
    headers: { apikey: supabaseKey },
  });
  if (!res.ok) throw new Error(`Supabase responded with status ${res.status}.`);
  return true;
}
