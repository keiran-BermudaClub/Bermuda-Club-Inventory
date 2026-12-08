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

/** The data of a successful response: a list, a row, or `row | null` for maybeSingle(). */
type SuccessData<R> = R extends { error: null; data: infer D } ? D : never;
type MustData<R extends { data: unknown }> = [SuccessData<R>] extends [never] ? NonNullable<R["data"]> : SuccessData<R>;

/** Throws the error from a Supabase response, so React Query / try-catch can handle it. */
export function must<R extends { data: unknown; error: unknown }>(result: R): MustData<R> {
  if (result.error) throw result.error;
  return result.data as MustData<R>;
}

/**
 * Every row of a list, fetched 1,000 at a time. The database hands back at
 * most 1,000 rows per request, so longer lists would otherwise be cut short.
 * The query must have a stable order (e.g. by name, then id).
 */
export async function selectAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < size) return rows;
  }
}

/** Turns Supabase / network errors into plain-English messages for staff. */
export function friendlyError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error ?? "");
  if (/locations_sibling_name_key/.test(message)) {
    return "There's already a location with that name in the same place. Choose a different name.";
  }
  if (/categories_name_key/.test(message)) return "A category with that name already exists.";
  if (/vendors_name_key/.test(message)) return "A vendor with that name already exists.";
  if (/items_name_key/.test(message)) {
    return "There's already an item with that name. Use a more specific name, like “Shampoo – lavender”.";
  }
  if (/items_barcode_key/.test(message)) return "Another item already has that barcode.";
  if (/items_purchase_url_check/.test(message)) return "The purchase link should start with https://";
  if (/maximum allowed size|payload too large|entity too large/i.test(message)) {
    return "That photo is too large. Try a different one.";
  }
  if (/mime type|invalid_mime/i.test(message)) return "That kind of file can't be used as a photo.";
  if (/invalid input syntax for type (numeric|integer)/i.test(message)) return "Please enter a number.";
  if (/row-level security|permission denied/i.test(message)) {
    return "You don't have permission to do that. Ask an admin if you think you should.";
  }
  if (/inside an archived location/i.test(message)) {
    return "The location it sits inside is archived. Restore that one first.";
  }
  if (/invalid login credentials/i.test(message)) {
    return "That email and password don't match. Check for typos and try again.";
  }
  if (/email not confirmed/i.test(message)) {
    return "This account hasn't been confirmed yet. Ask an admin to confirm it.";
  }
  if (/user is banned|user_banned/i.test(message)) {
    return "This account is switched off. Ask an admin to switch it back on.";
  }
  if (/different from the old password|same_password/i.test(message)) {
    return "Your new password must be different from the one you have now.";
  }
  if (/reauthenticat/i.test(message)) {
    return "For your security, sign out and sign back in, then change your password.";
  }
  if (/could not find the function|schema cache/i.test(message)) {
    return "The app was just updated. Reload the page and try again.";
  }
  if (/failed to fetch|network|load failed/i.test(message)) {
    return "Can't reach the server. Check your internet connection and try again.";
  }
  if (/rate limit|too many/i.test(message)) {
    return "Too many attempts. Please wait a minute and try again.";
  }
  return message || "Something went wrong. Please try again.";
}
