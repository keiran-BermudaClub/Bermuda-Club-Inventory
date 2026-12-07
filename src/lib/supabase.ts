import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || undefined;
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || undefined;

/** False until `.env.local` (or the hosting dashboard) has the Supabase values. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

/**
 * The single shared database client. `null` until Supabase is configured, so
 * screens can show a friendly "not connected yet" state instead of crashing.
 * Sessions are kept on the device, so people stay signed in.
 */
export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl!, supabaseKey!, {
      auth: { persistSession: true, autoRefreshToken: true },
    })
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

/** Turns Supabase / network errors into plain-English messages for staff. */
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. Check for typos and try again.";
  }
  if (/email not confirmed/i.test(message)) {
    return "This account hasn't been confirmed yet. Ask an admin to confirm it.";
  }
  if (/failed to fetch|network|load failed/i.test(message)) {
    return "Can't reach the server. Check your internet connection and try again.";
  }
  if (/rate limit|too many/i.test(message)) {
    return "Too many attempts. Please wait a minute and try again.";
  }
  return message || "Something went wrong. Please try again.";
}
