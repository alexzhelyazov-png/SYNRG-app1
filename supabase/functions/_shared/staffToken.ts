/**
 * Signed staff (coach) session token.
 *
 * The app's data API is reachable with the public anon key, so anything that
 * must be staff-only (health notes = GDPR special-category data) lives in
 * tables anon cannot read, and is served by the `staff-data` function, which
 * requires this token. auth-login issues it to coaches after a password check.
 *
 * Format: base64url(JSON {cid, name, exp}) + "." + base64url(HMAC-SHA256).
 * Key derived from the service-role key (never leaves the server).
 */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const enc = new TextEncoder();
export const STAFF_TOKEN_DAYS = 30;

let keyP: Promise<CryptoKey> | null = null;
function key() {
  keyP ??= crypto.subtle.importKey("raw", enc.encode("staff-token:v1:" + SERVICE_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return keyP;
}

function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string) {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(t + "===".slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));
}

export async function issueStaffToken(cid: string, name: string): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ cid, name, exp: Date.now() + STAFF_TOKEN_DAYS * 86400000 })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(), enc.encode(payload)));
  return `${payload}.${b64url(sig)}`;
}

export type Staff = { cid: string; name: string };

/** Valid signature, not expired, AND still a coach in the DB (so removing a coach revokes access). */
export async function verifyStaffToken(token: string | null): Promise<Staff | null> {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  let ok = false;
  try {
    ok = await crypto.subtle.verify("HMAC", await key(), unb64url(sig), enc.encode(payload));
  } catch { return null; }
  if (!ok) return null;
  let data: { cid?: string; name?: string; exp?: number };
  try { data = JSON.parse(new TextDecoder().decode(unb64url(payload))); } catch { return null; }
  if (!data.cid || !data.exp || data.exp < Date.now()) return null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/clients?select=id,name,is_coach&id=eq.${encodeURIComponent(data.cid)}&limit=1`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  const rows = res.ok ? await res.json() : [];
  if (!rows[0]?.is_coach) return null;
  return { cid: rows[0].id, name: rows[0].name };
}
