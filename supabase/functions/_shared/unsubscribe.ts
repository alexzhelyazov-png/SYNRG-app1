/**
 * Marketing-email opt-out (GDPR чл. 21 / ЗЕС чл. 261).
 *
 * Every MARKETING email (nurture, re-engagement, broadcasts, buyer sequence)
 * must: skip people in `email_unsubscribes`, carry a visible unsubscribe link,
 * and send List-Unsubscribe headers so Gmail/Outlook show their own button.
 * Transactional mail (bookings, reminders, payments, password) does NOT use this.
 *
 * Links are signed with an HMAC of the email, keyed off the service-role key,
 * so nobody can unsubscribe someone else by guessing a URL.
 */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAGE_URL = "https://synrg-beyondfitness.com/otpisvane/";
const FN_URL = `${SUPABASE_URL}/functions/v1/unsubscribe`;

const enc = new TextEncoder();
let keyPromise: Promise<CryptoKey> | null = null;
function hmacKey() {
  keyPromise ??= crypto.subtle.importKey("raw", enc.encode("unsub:" + SERVICE_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return keyPromise;
}

function b64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function normEmail(email: string) {
  return String(email || "").trim().toLowerCase();
}

export async function signEmail(email: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(normEmail(email)));
  return b64url(new Uint8Array(sig)).slice(0, 32);
}

export function encodeEmail(email: string) {
  return b64url(enc.encode(normEmail(email)));
}

export function decodeEmail(e: string) {
  const s = e.replace(/-/g, "+").replace(/_/g, "/");
  return normEmail(new TextDecoder().decode(Uint8Array.from(atob(s + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))));
}

async function params(email: string) {
  return `e=${encodeEmail(email)}&t=${await signEmail(email)}`;
}

/** All unsubscribed emails (lower-case). Load once per run. */
export async function loadUnsubscribed(): Promise<Set<string>> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/email_unsubscribes?select=email`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  // Fail closed: if we can't read the list, the caller must not send marketing.
  if (!res.ok) throw new Error(`email_unsubscribes read failed: ${res.status}`);
  const rows: { email: string }[] = await res.json();
  return new Set(rows.map((r) => normEmail(r.email)));
}

/** Footer + Brevo `headers` for one marketing email. */
export async function unsubscribeParts(email: string) {
  const p = await params(email);
  const pageLink = `${PAGE_URL}?${p}`;
  const footer = `<div style="font-family:Helvetica,Arial,sans-serif;max-width:520px;margin:16px auto 0;padding:0 32px;color:#777;font-size:12px;line-height:1.5;text-align:center">
Получаваш този имейл, защото имаш профил в SYNRG Beyond Fitness.<br>
Не искаш повече такива имейли? <a href="${pageLink}" style="color:#999;text-decoration:underline">Отпиши се</a>. Служебните съобщения за резервации и плащания ще продължат.
</div>`;
  const headers = {
    "List-Unsubscribe": `<${FN_URL}?${p}>, <mailto:info@synrg-beyondfitness.com?subject=unsubscribe>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  return { footer, headers, pageLink };
}
