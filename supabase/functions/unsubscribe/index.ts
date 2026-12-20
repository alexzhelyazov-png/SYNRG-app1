/**
 * Supabase Edge Function: unsubscribe
 *
 * Records a marketing-email opt-out in `email_unsubscribes`.
 *
 *   POST ?e=<b64url email>&t=<sig>           ← Gmail/Outlook one-click (RFC 8058)
 *   POST {e, t}                              ← the /otpisvane/ page on the site
 *   GET  ?e=..&t=..                          → 302 to the /otpisvane/ page
 *     (GET never unsubscribes: link scanners prefetch URLs.)
 *
 * Deploy:
 *   npx supabase functions deploy unsubscribe --no-verify-jwt --project-ref nzrtdqlgljcipfmectwp
 */
import { decodeEmail, signEmail } from "../_shared/unsubscribe.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAGE_URL = "https://synrg-beyondfitness.com/otpisvane/";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);

  if (req.method === "GET") {
    return new Response(null, { status: 302, headers: { ...CORS, Location: `${PAGE_URL}?${url.searchParams}` } });
  }
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  let e = url.searchParams.get("e") || "";
  let t = url.searchParams.get("t") || "";
  if (!e || !t) {
    const body = await req.json().catch(() => ({}));
    e = String(body.e || "");
    t = String(body.t || "");
  }

  let email = "";
  try { email = decodeEmail(e); } catch { /* invalid */ }
  if (!email || !email.includes("@") || !t || !timingSafeEqual(await signEmail(email), t)) {
    return json({ ok: false, error: "invalid_link" }, 400);
  }

  const source = url.searchParams.get("e") ? "list_unsubscribe_header" : "unsubscribe_page";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/email_unsubscribes?on_conflict=email`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify({ email, source }),
  });
  if (!res.ok) return json({ ok: false, error: "db" }, 500);
  return json({ ok: true });
});
