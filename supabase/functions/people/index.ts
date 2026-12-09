// The "people" Edge Function: adds accounts, resets passwords, switches
// accounts off and on, and removes accounts nobody has used.
//
// It runs on Supabase's servers because these actions need the project's
// secret server key, which must never be in the app itself. Every request
// must come from a signed-in, active admin; that is checked below, on top
// of Supabase's own check that the request carries a valid sign-in.
//
// Request:  POST { action: "create" | "reset-password" | "set-active" | "remove", ...details }
// Response: 200 { ok: true, ... } or 4xx/5xx { error: "A plain-English message." }

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ROLES = ["admin", "manager", "staff"] as const;
type Role = (typeof ROLES)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Switched-off accounts are banned for 100 years: sign-in is refused until an admin switches them back on.
const BAN_FOREVER = "876000h";

/** A problem to show the admin as-is. */
class Problem extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function reply(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** The project's secret server key. New-style keys first, then the older service_role key. */
function serverKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    try {
      const key = JSON.parse(keys)?.default;
      if (typeof key === "string" && key) return key;
    } catch {
      // fall through to the older key
    }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("The server key isn't available to this function.");
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function personId(value: unknown): string {
  const id = text(value);
  if (!UUID.test(id)) throw new Problem("That person wasn't found. Reload the page and try again.");
  return id;
}

function checkPassword(value: unknown): string {
  const password = typeof value === "string" ? value : "";
  if (password.length < 8) throw new Problem("The temporary password needs at least 8 characters.");
  if (password.length > 72) throw new Problem("The temporary password can be at most 72 characters.");
  return password;
}

/** Turns errors from Supabase's account service into plain English. */
function accountProblem(error: { message?: string; code?: string; status?: number }): Problem {
  const message = error.message ?? "";
  if (error.code === "email_exists" || /already (been )?registered|already exists/i.test(message)) {
    return new Problem("Someone with that email already has an account.", 409);
  }
  if (error.code === "weak_password" || /password/i.test(message)) {
    return new Problem(`That temporary password wasn't accepted: ${message}`);
  }
  if (error.code === "user_not_found" || error.status === 404) {
    return new Problem("That person wasn't found. Reload the page and try again.", 404);
  }
  return new Problem(`The account service said: ${message || "unknown error"}`, 502);
}

/** Plain English for the database's safety rules (see the profiles guard). */
function databaseProblem(error: { message?: string }): Problem {
  const message = error.message ?? "";
  if (/only admin/i.test(message)) return new Problem("This is the only admin. Make someone else an admin first.");
  if (/your own account/i.test(message)) return new Problem("You can't switch off your own account.");
  if (/inventory_transactions|foreign key/i.test(message)) {
    return new Problem("This person has stock history, so they can't be removed. Switch them off instead.");
  }
  return new Problem(`The database said: ${message || "unknown error"}`, 500);
}

async function targetProfile(admin: SupabaseClient, id: string) {
  const { data, error } = await admin.from("profiles").select("id, full_name, role, is_active").eq("id", id).maybeSingle();
  if (error) throw databaseProblem(error);
  if (!data) throw new Problem("That person wasn't found. Reload the page and try again.", 404);
  return data as { id: string; full_name: string; role: Role; is_active: boolean };
}

// ---------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------

async function createPerson(admin: SupabaseClient, body: Record<string, unknown>) {
  const email = text(body.email).toLowerCase();
  const fullName = text(body.fullName);
  const role = text(body.role) as Role;
  const siteIds = Array.isArray(body.siteIds) ? [...new Set(body.siteIds.map(text))] : [];
  const password = checkPassword(body.password);

  if (!EMAIL.test(email) || email.length > 254) throw new Problem("Enter a valid email address.");
  if (!fullName) throw new Problem("Enter the person's name.");
  if (fullName.length > 120) throw new Problem("The name can be at most 120 characters.");
  if (!ROLES.includes(role)) throw new Problem("Choose a role.");
  if (siteIds.some((id) => !UUID.test(id))) throw new Problem("One of the clubs wasn't found. Reload the page and try again.");
  if (role !== "admin" && siteIds.length === 0) throw new Problem("Choose at least one club for this person.");

  if (siteIds.length) {
    const { data: sites, error } = await admin.from("sites").select("id").in("id", siteIds).eq("is_archived", false);
    if (error) throw databaseProblem(error);
    if ((sites ?? []).length !== siteIds.length) throw new Problem("One of the clubs wasn't found. Reload the page and try again.");
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) throw accountProblem(error ?? {});
  const id = data.user.id;

  // The database makes the profile automatically; fill in the rest.
  // If anything fails, take the new account away again so the admin can retry cleanly.
  try {
    const { error: profileError } = await admin
      .from("profiles")
      .update({ full_name: fullName, role, must_change_password: true })
      .eq("id", id);
    if (profileError) throw databaseProblem(profileError);
    // With one club the database has already linked them to it, so links that exist are fine.
    if (role !== "admin" && siteIds.length) {
      const { error: membersError } = await admin
        .from("site_members")
        .upsert(siteIds.map((site_id) => ({ site_id, user_id: id })), { onConflict: "site_id,user_id", ignoreDuplicates: true });
      if (membersError) throw databaseProblem(membersError);
    }
    // Admins see every club; they don't need (or keep) a link to one.
    if (role === "admin") {
      const { error: membersError } = await admin.from("site_members").delete().eq("user_id", id);
      if (membersError) throw databaseProblem(membersError);
    }
  } catch (e) {
    await admin.auth.admin.deleteUser(id);
    throw e;
  }

  return { ok: true, id };
}

async function resetPassword(admin: SupabaseClient, callerId: string, body: Record<string, unknown>) {
  const id = personId(body.userId);
  if (id === callerId) throw new Problem("To change your own password, use Your account.");
  const password = checkPassword(body.password);
  await targetProfile(admin, id);

  const { error } = await admin.auth.admin.updateUserById(id, { password });
  if (error) throw accountProblem(error);
  // Changing the password clears the flag (database trigger), so set it afterwards.
  const { error: flagError } = await admin.from("profiles").update({ must_change_password: true }).eq("id", id);
  if (flagError) throw databaseProblem(flagError);
  return { ok: true };
}

async function setActive(admin: SupabaseClient, callerId: string, body: Record<string, unknown>) {
  const id = personId(body.userId);
  const active = body.active === true;
  if (id === callerId && !active) throw new Problem("You can't switch off your own account.");
  await targetProfile(admin, id);

  if (active) {
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: "none" });
    if (error) throw accountProblem(error);
    const { error: dbError } = await admin.from("profiles").update({ is_active: true }).eq("id", id);
    if (dbError) throw databaseProblem(dbError);
  } else {
    // The database first: it stops all access at once and enforces the last-admin rule.
    const { error: dbError } = await admin.from("profiles").update({ is_active: false }).eq("id", id);
    if (dbError) throw databaseProblem(dbError);
    const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: BAN_FOREVER });
    if (error) {
      throw new Problem("They're switched off, but signing in couldn't be blocked yet. Try switching them off again.", 502);
    }
  }
  return { ok: true };
}

async function removePerson(admin: SupabaseClient, callerId: string, body: Record<string, unknown>) {
  const id = personId(body.userId);
  if (id === callerId) throw new Problem("You can't remove your own account.");
  await targetProfile(admin, id);

  const { count, error } = await admin
    .from("inventory_transactions")
    .select("id", { count: "exact", head: true })
    .eq("created_by", id);
  if (error) throw databaseProblem(error);
  if ((count ?? 0) > 0) {
    throw new Problem("This person has stock history, so they can't be removed. Switch them off instead.");
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(id);
  if (deleteError) {
    if (/database error/i.test(deleteError.message ?? "")) {
      throw new Problem("This person has history in the app, so they can't be removed. Switch them off instead.");
    }
    throw accountProblem(deleteError);
  }
  return { ok: true };
}

// ---------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    if (!url) throw new Error("SUPABASE_URL isn't available to this function.");
    const admin = createClient(url, serverKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Who is asking? They must be signed in, an admin, and switched on.
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) throw new Problem("Please sign in again.", 401);
    const { data: caller, error: callerError } = await admin.auth.getUser(token);
    if (callerError || !caller.user) throw new Problem("Please sign in again.", 401);
    const { data: callerProfile } = await admin
      .from("profiles")
      .select("role, is_active")
      .eq("id", caller.user.id)
      .maybeSingle();
    if (!callerProfile || callerProfile.role !== "admin" || !callerProfile.is_active) {
      throw new Problem("Only an admin can manage people.", 403);
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      throw new Problem("The request couldn't be read.");
    }

    switch (body?.action) {
      case "create":
        return reply(await createPerson(admin, body));
      case "reset-password":
        return reply(await resetPassword(admin, caller.user.id, body));
      case "set-active":
        return reply(await setActive(admin, caller.user.id, body));
      case "remove":
        return reply(await removePerson(admin, caller.user.id, body));
      default:
        throw new Problem("Unknown action.");
    }
  } catch (e) {
    if (e instanceof Problem) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Something went wrong on the server. Please try again." }, 500);
  }
});
