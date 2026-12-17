// The "amazon-link" Edge Function: finds the product behind a short Amazon
// link. Sharing from the Amazon app copies links like https://a.co/d/06ih5hZe,
// which don't say which product they mean until they're opened. Browsers
// aren't allowed to look inside another site's redirect, so this does it.
//
// It only ever contacts the short-link addresses below and reads where they
// point; it never opens the Amazon page itself. It holds no secret keys.
//
// Request:  POST { url: "https://a.co/d/…" } from someone who is signed in
// Response: 200 { code: "B0XXXXXXXX" } or 4xx/5xx { error: "A plain-English message." }

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SHORT_LINK_HOSTS = ["a.co", "amzn.to", "amzn.com"];
const MAX_HOPS = 4;

function reply(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function shortLink(value: string): URL | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!SHORT_LINK_HOSTS.includes(host) || url.port || url.username) return null;
    url.protocol = "https:";
    return url;
  } catch {
    return null;
  }
}

/** The 10-character product code in an amazon.com address. Keep in step with amazonCode() in the app. */
function productCode(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host !== "amazon.com" && !host.endsWith(".amazon.com")) return null;
  return url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?=\/|$)/i)?.[1].toUpperCase() ?? null;
}

/** Asks Supabase whether the request carries a real, current sign-in. */
async function isSignedIn(req: Request): Promise<boolean> {
  const authorization = req.headers.get("Authorization");
  const apikey = req.headers.get("apikey");
  const base = Deno.env.get("SUPABASE_URL");
  if (!authorization || !apikey || !base) return false;
  const res = await fetch(`${base}/auth/v1/user`, { headers: { Authorization: authorization, apikey } });
  await res.body?.cancel();
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  try {
    if (!(await isSignedIn(req))) return reply({ error: "Please sign in again." }, 401);
    const body = await req.json().catch(() => null);
    let next = shortLink(typeof body?.url === "string" ? body.url.trim() : "");
    if (!next) return reply({ error: "That isn't a short Amazon link." }, 400);

    for (let hop = 0; next && hop < MAX_HOPS; hop++) {
      const res: Response = await fetch(next, { redirect: "manual", signal: AbortSignal.timeout(8000) });
      await res.body?.cancel();
      const location = res.headers.get("location");
      if (!location) break;
      const target: URL = new URL(location, next);
      const code = productCode(target);
      if (code) return reply({ code });
      // Only follow on to another short link, never to any other address.
      next = shortLink(target.toString());
    }
    return reply({ error: "That link doesn't lead to one product." }, 422);
  } catch (error) {
    console.error("amazon-link:", error instanceof Error ? error.message : error);
    return reply({ error: "Amazon didn't answer. Please try again." }, 502);
  }
});
