/**
 * Supabase Edge Function: staff-data
 *
 * The ONLY way to read/write staff-only personal data. The tables behind it
 * (client_coach_cards, trial_guest_info, trial_leads) are closed to the public
 * anon key; this function uses the service role and requires a valid coach
 * token (x-staff-token, issued by auth-login).
 *
 * POST { action, ... }
 *   card.get     { client_id }                       → { card }
 *   card.save    { client_id, health, goal, notes }  → { card }
 *   guest.list   { booking_ids: [] }                 → { guests: [{booking_id,name,phone,notes}] }
 *   guest.save   { booking_id, name, phone, notes }  → { guest }
 *   leads.list   {}                                  → { leads }
 *   leads.update { id, patch }                       → { ok }
 *   calls.list   {}                                  → { bookings } (intro-call bookings, name/phone)
 *   calls.update { id, trial_booked }                → { ok }
 *
 * Auth: x-staff-token (coach), OR x-page-key for the website /zapitvania/
 * page — that key only unlocks leads.* and calls.*, and only its SHA-256 is
 * stored here (the page itself no longer contains it; it comes from the link).
 *
 * Deploy:
 *   npx supabase functions deploy staff-data --no-verify-jwt --project-ref nzrtdqlgljcipfmectwp
 */
import { verifyStaffToken } from "../_shared/staffToken.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const ALLOWED_ORIGINS = [
  "https://synrg-beyondfitness.com",
  "https://www.synrg-beyondfitness.com",
  "https://aleksandarzhelyazov.github.io",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://localhost:3030",
];
function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-staff-token, x-page-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const PAGE_KEY_SHA256 = "9f81c8882b69d76b92cea4aaed18aafb913caa0bf525aef49586885338049831";
const PAGE_ACTIONS = new Set(["leads.list", "leads.update", "calls.list", "calls.update"]);
async function pageKeyOk(k: string | null) {
  if (!k) return false;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(k)));
  const hex = Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
  let diff = hex.length ^ PAGE_KEY_SHA256.length;
  for (let i = 0; i < hex.length && i < PAGE_KEY_SHA256.length; i++) diff |= hex.charCodeAt(i) ^ PAGE_KEY_SHA256.charCodeAt(i);
  return diff === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAD_FIELDS = new Set(["contacted", "call_outcome", "call_outcome_at", "call_later_note"]);
const clip = (v: unknown, n = 2000) => {
  const s = String(v ?? "").trim().slice(0, n);
  return s || null;
};

async function rest(path: string, init: RequestInit = {}) {
  return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: "invalid JSON" }, 400); }
  const action = String(body.action || "");

  let staff = await verifyStaffToken(req.headers.get("x-staff-token"));
  if (!staff && PAGE_ACTIONS.has(action) && await pageKeyOk(req.headers.get("x-page-key"))) {
    staff = { cid: "", name: "zapitvania" };
  }
  if (!staff) return json({ error: "unauthorized" }, 401);

  try {
    if (action === "card.get") {
      if (!UUID.test(body.client_id)) return json({ error: "client_id" }, 400);
      const r = await rest(`client_coach_cards?select=client_id,health,goal,notes,updated_by,updated_at&client_id=eq.${body.client_id}&limit=1`);
      const rows = await r.json();
      return json({ card: rows[0] || null });
    }

    if (action === "card.save") {
      if (!UUID.test(body.client_id)) return json({ error: "client_id" }, 400);
      const row = {
        client_id: body.client_id,
        health: clip(body.health), goal: clip(body.goal, 500), notes: clip(body.notes),
        updated_by: staff.name, updated_at: new Date().toISOString(),
      };
      const r = await rest(`client_coach_cards?on_conflict=client_id&select=client_id,health,goal,notes,updated_by,updated_at`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(row),
      });
      if (!r.ok) return json({ error: await r.text() }, 500);
      return json({ card: (await r.json())[0] });
    }

    if (action === "guest.list") {
      const ids = (Array.isArray(body.booking_ids) ? body.booking_ids : []).filter((x: string) => UUID.test(x)).slice(0, 500);
      if (!ids.length) return json({ guests: [] });
      const r = await rest(`trial_guest_info?select=booking_id,name,phone,notes&booking_id=in.(${ids.join(",")})`);
      return json({ guests: await r.json() });
    }

    if (action === "guest.save") {
      if (!UUID.test(body.booking_id)) return json({ error: "booking_id" }, 400);
      const name = clip(body.name, 200), phone = clip(body.phone, 50), notes = clip(body.notes);
      if (!name && !phone && !notes) {
        await rest(`trial_guest_info?booking_id=eq.${body.booking_id}`, { method: "DELETE" });
        return json({ guest: null });
      }
      const r = await rest(`trial_guest_info?on_conflict=booking_id&select=booking_id,name,phone,notes`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ booking_id: body.booking_id, name, phone, notes, updated_by: staff.name, updated_at: new Date().toISOString() }),
      });
      if (!r.ok) return json({ error: await r.text() }, 500);
      return json({ guest: (await r.json())[0] });
    }

    if (action === "leads.list") {
      const r = await rest(`trial_leads?select=*&order=created_at.desc&limit=2000`);
      return json({ leads: await r.json() });
    }

    if (action === "leads.update") {
      if (!UUID.test(body.id)) return json({ error: "id" }, 400);
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(body.patch || {})) if (LEAD_FIELDS.has(k)) patch[k] = v;
      if (!Object.keys(patch).length) return json({ error: "nothing to update" }, 400);
      const r = await rest(`trial_leads?id=eq.${body.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
      if (!r.ok) return json({ error: await r.text() }, 400);
      return json({ ok: true });
    }

    if (action === "calls.list") {
      const r = await rest(`intro_call_bookings?select=id,slot_id,name,phone,status,trial_booked&status=eq.active&limit=5000`);
      return json({ bookings: await r.json() });
    }

    if (action === "calls.update") {
      if (!UUID.test(body.id)) return json({ error: "id" }, 400);
      const r = await rest(`intro_call_bookings?id=eq.${body.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ trial_booked: !!body.trial_booked }) });
      if (!r.ok) return json({ error: await r.text() }, 400);
      return json({ ok: true });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
