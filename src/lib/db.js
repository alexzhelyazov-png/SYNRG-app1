// ── Detect if Supabase is configured ────────────────────────
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
export const isUsingSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY)

// ── Supabase REST helpers (direct fetch — no supabase-js) ────
function sbHeaders(extra = {}) {
  return {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache, no-store',
    'Pragma': 'no-cache',
    ...extra,
  }
}

function sbUrl(table, params = '') {
  return `${SUPABASE_URL}/rest/v1/${table}${params}`
}

async function sbFetch(url, options) {
  const res = await fetch(url, options)
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Supabase ${res.status}: ${text}`)
  }
  if (res.status === 204) return null
  return res.json()
}

// Safe fetch — returns null instead of throwing (for optional tables).
// Retries once after a flaky network blip/transient error so a dropped
// request doesn't silently render as "no data" (e.g. empty workout history).
async function sbFetchSafe(url, options, _retried = false) {
  try {
    const res = await fetch(url, options)
    if (!res.ok) {
      if (!_retried) { await new Promise(r => setTimeout(r, 500)); return sbFetchSafe(url, options, true) }
      return null
    }
    if (res.status === 204) return null
    return res.json()
  } catch {
    if (!_retried) { await new Promise(r => setTimeout(r, 500)); return sbFetchSafe(url, options, true) }
    return null
  }
}

// Paginated select — bypasses PostgREST's server-side max-rows cap by fetching
// in chunks of PAGE_SIZE using offset/limit. Without this, queries with
// limit=100000 silently return only the first 1000 rows (PostgREST default cap),
// causing admin to miss clients' meals/weights/steps → wrong XP computation.
// We use offset/limit instead of Range headers because an offset past the end
// returns 200 OK with [] — while Range past end returns 416 which would throw
// and abort the entire syncFresh, breaking XP updates.
const PAGE_SIZE = 1000

// Tables with column-level access restrictions — anon cannot SELECT *.
// For these we explicitly list the safe columns to avoid permission errors.
const SAFE_SELECTS = {
  clients: 'id,name,calorie_target,protein_target,carbs_target,fat_target,created_at,is_coach,is_archived,modules,email,dismissed_badges,synrg_started_at,synrg_quiz,account_type,xp_monthly,xp_total,xp_level,earned_ids,monthly_earned_ids,assigned_coach_id,challenge_started_on,challenge_status,phone,water_target_ml,nutrition_mode,nutrition_profile',
}
function selectColumns(table) {
  return SAFE_SELECTS[table] || '*'
}

// Max page requests fired at once. Turns N sequential round-trips (≈N × RTT)
// into ≈ceil(N/CONCURRENCY) waves — e.g. 20 pages of meals go from ~12s to ~2s.
const PAGE_CONCURRENCY = 8

// Fetch one page AND read the total row count from the Content-Range header
// (needs `Prefer: count=exact`). Returns { data, total } where total is null
// if the server didn't report it.
async function sbFetchPageWithCount(url, options) {
  const res = await fetch(url, options)
  if (!res.ok) { const text = await res.text(); throw new Error(`Supabase ${res.status}: ${text}`) }
  if (res.status === 204) return { data: [], total: 0 }
  const data = await res.json()
  const cr = res.headers.get('content-range') // e.g. "0-999/19993"
  let total = null
  if (cr) { const m = cr.match(/\/(\d+)\s*$/); if (m) total = parseInt(m[1], 10) }
  return { data: data || [], total }
}

async function sbFetchPaginated(table, extra = '') {
  const sel = selectColumns(table)
  // Respect caller's explicit limit — if it's <= PAGE_SIZE just do a single request
  const limitMatch = extra.match(/(?:^|&)limit=(\d+)/)
  const explicitLimit = limitMatch ? parseInt(limitMatch[1], 10) : Infinity
  if (explicitLimit <= PAGE_SIZE) {
    return (await sbFetch(sbUrl(table, `?select=${sel}` + extra), { headers: sbHeaders(), cache: 'no-store' })) || []
  }
  // Strip caller's limit — we'll control it per-page via limit/offset
  const extraNoLimit = extra.replace(/(?:^|&)limit=\d+/g, '')
  const hardCap = Math.min(explicitLimit, 500000)

  // First page carries an exact count so we can fetch the rest in parallel
  // instead of one-page-at-a-time (the old loop serialised every round-trip).
  const first = await sbFetchPageWithCount(
    sbUrl(table, `?select=${sel}${extraNoLimit}&limit=${PAGE_SIZE}&offset=0`),
    { headers: sbHeaders({ Prefer: 'count=exact' }), cache: 'no-store' }
  )
  if (first.data.length < PAGE_SIZE) return first.data // everything fit in one page

  const total = first.total != null ? Math.min(first.total, hardCap) : null

  // Fallback: server didn't report a count → keep the safe sequential loop.
  if (total == null) {
    const all = [...first.data]
    let offset = PAGE_SIZE
    while (offset < hardCap) {
      const page = await sbFetch(
        sbUrl(table, `?select=${sel}${extraNoLimit}&limit=${PAGE_SIZE}&offset=${offset}`),
        { headers: sbHeaders(), cache: 'no-store' }
      ) || []
      all.push(...page)
      if (page.length < PAGE_SIZE) break
      offset += PAGE_SIZE
    }
    return all
  }

  // Remaining page offsets, fetched by a small pool of parallel workers.
  const offsets = []
  for (let off = PAGE_SIZE; off < total; off += PAGE_SIZE) offsets.push(off)
  const pages = new Array(offsets.length)
  let cursor = 0
  async function worker() {
    while (cursor < offsets.length) {
      const my = cursor++
      pages[my] = (await sbFetch(
        sbUrl(table, `?select=${sel}${extraNoLimit}&limit=${PAGE_SIZE}&offset=${offsets[my]}`),
        { headers: sbHeaders(), cache: 'no-store' }
      )) || []
    }
  }
  await Promise.all(Array.from({ length: Math.min(PAGE_CONCURRENCY, offsets.length) }, worker))
  return first.data.concat(...pages)
}

const SB = {
  async selectAll(table, extra = '') {
    return sbFetchPaginated(table, extra)
  },
  // For column-restricted tables (clients.password_hash is not readable by
  // anon), return=representation must name the columns, or PostgREST tries
  // to return * and the whole write fails with "permission denied".
  async insert(table, row) {
    const data = await sbFetch(sbUrl(table, SAFE_SELECTS[table] ? `?select=${SAFE_SELECTS[table]}` : ''), {
      method: 'POST',
      headers: sbHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(row),
      keepalive: true, // Survive page unload / iOS PWA backgrounding
    })
    return Array.isArray(data) ? data[0] : data
  },
  async update(table, id, patch) {
    const sel = SAFE_SELECTS[table] ? `&select=${SAFE_SELECTS[table]}` : ''
    const data = await sbFetch(sbUrl(table, `?id=eq.${id}${sel}`), {
      method: 'PATCH',
      headers: sbHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify(patch),
    })
    return Array.isArray(data) ? data[0] : data
  },
  async deleteById(table, id) {
    await sbFetch(sbUrl(table, `?id=eq.${id}`), {
      method: 'DELETE',
      headers: sbHeaders(),
    })
  },
  async findWhere(table, field, value) {
    return (await sbFetch(sbUrl(table, `?select=*&${field}=eq.${encodeURIComponent(value)}`), { headers: sbHeaders(), cache: 'no-store' })) || []
  },
}

// ── localStorage fallback (no .env / dev) ───────────────────
function lsUuid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)
}

const LS = {
  async selectAll(table) {
    const rows = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(table + ':')) {
        try { rows.push(JSON.parse(localStorage.getItem(k))) } catch {}
      }
    }
    return rows.filter(Boolean)
  },
  async insert(table, row) {
    const record = { ...row, id: lsUuid(), created_at: new Date().toISOString() }
    localStorage.setItem(table + ':' + record.id, JSON.stringify(record))
    return record
  },
  async update(table, id, patch) {
    const key  = table + ':' + id
    const row  = JSON.parse(localStorage.getItem(key) || 'null')
    if (!row) return null
    const updated = { ...row, ...patch }
    localStorage.setItem(key, JSON.stringify(updated))
    return updated
  },
  async deleteById(table, id) {
    localStorage.removeItem(table + ':' + id)
  },
  async findWhere(table, field, value) {
    const all = await this.selectAll(table)
    return all.filter(r => r[field] === value)
  },
}

const impl = isUsingSupabase ? SB : LS

// Fetch rows for a bounded set of client ids, batched to stay well under
// PostgREST/proxy URL-length limits (~150 uuids/request is safe). Used to
// scope per-client history tables (meals/workouts/weights/steps/water) to
// just the studio-active roster instead of every client ever created.
const ID_BATCH_SIZE = 150
async function sbFetchForClientIds(table, clientIds, extra = '') {
  if (!clientIds.length) return []
  const batches = []
  for (let i = 0; i < clientIds.length; i += ID_BATCH_SIZE) batches.push(clientIds.slice(i, i + ID_BATCH_SIZE))
  const results = await Promise.all(
    batches.map(ids => sbFetchPaginated(table, `&client_id=in.(${ids.join(',')})${extra}`))
  )
  return results.flat()
}

// ── Public API ───────────────────────────────────────────────
export const DB = {
  selectAll:  (table, extra)        => impl.selectAll(table, extra),
  selectAllForClientIds: (table, clientIds, extra) => isUsingSupabase
    ? sbFetchForClientIds(table, clientIds, extra)
    : impl.selectAll(table, extra).then(all => all.filter(r => clientIds.includes(r.client_id))),
  getRankingRows: ()                => impl.getRankingRows(),
  getMyXP:    (clientId)            => impl.getMyXP(clientId),
  insert:     (table, row)          => impl.insert(table, row),
  update:     (table, id, patch)    => impl.update(table, id, patch),
  deleteById: (table, id)           => impl.deleteById(table, id),
  findWhere:  (table, field, value) => impl.findWhere(table, field, value),

  async upsertByFields(table, row, matchFields) {
    if (isUsingSupabase) {
      const params = matchFields.map(f => `${f}=eq.${encodeURIComponent(row[f])}`).join('&')
      const existing = await sbFetch(sbUrl(table, `?select=id&${params}`), { headers: sbHeaders() })
      if (existing && existing.length > 0) return SB.update(table, existing[0].id, row)
      return SB.insert(table, row)
    }
    const all      = await LS.selectAll(table)
    const existing = all.find(r => matchFields.every(f => r[f] === row[f]))
    if (existing) return LS.update(table, existing.id, row)
    return LS.insert(table, row)
  },

  // ── Notifications (Supabase only, optional table) ─────────
  // `targetCoach` routes the notification: a row naming a coach reaches that
  // coach and the managers; a row without one is a manager-only concern
  // (registrations, wall activity). The push trigger on this table reads it.
  async insertNotification(fromCoach, clientName, actionType, content, targetCoach = null) {
    if (!isUsingSupabase) return
    try {
      await sbFetch(sbUrl('notifications'), {
        method: 'POST',
        headers: sbHeaders({ 'Prefer': 'return=minimal' }),
        body: JSON.stringify({ from_coach: fromCoach, client_name: clientName, action_type: actionType, content, target_coach: targetCoach }),
      })
    } catch { /* table may not exist yet */ }
  },

  // Ranking rows — the ONLY reason a client ever needs every other client.
  // Seven columns instead of the full 25 (which drag along modules, synrg_quiz,
  // nutrition_profile and other jsonb): ~38 KB for the whole gym vs ~660 KB.
  // Called lazily when the Класация screen opens, never on app start.
  async getRankingRows() {
    if (!isUsingSupabase) return []
    const data = await sbFetchSafe(
      sbUrl('clients', '?select=id,name,is_coach,xp_monthly,xp_total,xp_level,earned_ids,monthly_earned_ids&is_archived=is.false&limit=100000'),
      { headers: sbHeaders() }
    )
    return data || []
  },

  // A single client's XP fields — replaces re-reading the whole clients table
  // every 5 minutes just to refresh one person's numbers.
  async getMyXP(clientId) {
    if (!isUsingSupabase || !clientId) return null
    const data = await sbFetchSafe(
      sbUrl('clients', `?select=id,xp_monthly,xp_total,xp_level,earned_ids,monthly_earned_ids&id=eq.${clientId}`),
      { headers: sbHeaders() }
    )
    return data?.[0] || null
  },

  async getNotifications(sinceHours = 48) {
    if (!isUsingSupabase) return []
    const since = new Date(Date.now() - sinceHours * 3600000).toISOString()
    const data = await sbFetchSafe(
      sbUrl('notifications', `?select=*&created_at=gte.${since}&order=created_at.desc&limit=50`),
      { headers: sbHeaders() }
    )
    return data || []
  },

  // ── Booking: get upcoming slots ────────────────────────────
  async getSlots(from, to) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('booking_slots',
          `?select=*&slot_date=gte.${from}&slot_date=lte.${to}&status=eq.active&order=slot_date.asc,start_time.asc`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('booking_slots')
    return all
      .filter(s => s.slot_date >= from && s.slot_date <= to && s.status === 'active')
      .sort((a, b) => a.slot_date.localeCompare(b.slot_date) || a.start_time.localeCompare(b.start_time))
  },

  // ── Booking: count active bookings per slot ─────────────────
  async getSlotBookingCounts(slotIds) {
    if (!slotIds || !slotIds.length) return {}
    if (isUsingSupabase) {
      const inClause = slotIds.map(id => `"${id}"`).join(',')
      const data = await sbFetchSafe(
        sbUrl('slot_bookings', `?select=slot_id&status=eq.active&slot_id=in.(${slotIds.join(',')})`),
        { headers: sbHeaders() }
      ) || []
      const counts = {}
      for (const b of data) {
        counts[b.slot_id] = (counts[b.slot_id] || 0) + 1
      }
      return counts
    }
    const all = await LS.selectAll('slot_bookings')
    const counts = {}
    for (const b of all.filter(b => slotIds.includes(b.slot_id) && b.status === 'active')) {
      counts[b.slot_id] = (counts[b.slot_id] || 0) + 1
    }
    return counts
  },

  // ── Booking: full bookings for a slot (coach/admin) ─────────
  async getSlotBookings(slotId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('slot_bookings', `?select=*&slot_id=eq.${slotId}&status=eq.active&order=booked_at.asc`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('slot_bookings')
    return all.filter(b => b.slot_id === slotId && b.status === 'active')
  },

  // Same data as looping getSlotBookings per id, but ONE request (chunked at
  // ID_BATCH_SIZE) instead of N sequential round-trips — a coach's "Днес"/
  // "Следваща смяна" view was fetching bookings for ~20-30 slots one at a
  // time, which stretched to ~a minute on mobile networks.
  async getSlotBookingsForSlots(slotIds) {
    if (!slotIds || !slotIds.length) return {}
    const grouped = {}
    if (isUsingSupabase) {
      const batches = []
      for (let i = 0; i < slotIds.length; i += ID_BATCH_SIZE) batches.push(slotIds.slice(i, i + ID_BATCH_SIZE))
      const results = await Promise.all(batches.map(ids => sbFetchSafe(
        sbUrl('slot_bookings', `?select=*&status=eq.active&slot_id=in.(${ids.join(',')})&order=booked_at.asc`),
        { headers: sbHeaders() }
      )))
      for (const data of results) {
        for (const b of (data || [])) (grouped[b.slot_id] ||= []).push(b)
      }
      return grouped
    }
    const all = await LS.selectAll('slot_bookings')
    for (const b of all) {
      if (slotIds.includes(b.slot_id) && b.status === 'active') (grouped[b.slot_id] ||= []).push(b)
    }
    return grouped
  },

  // ── Booking: a client's active bookings ─────────────────────
  async getClientBookings(clientId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('slot_bookings', `?select=*&client_id=eq.${clientId}&status=eq.active`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('slot_bookings')
    return all.filter(b => b.client_id === clientId && b.status === 'active')
  },

  // ── Booking: client's upcoming bookings with slot info ───────
  async getClientUpcomingBookings(clientId) {
    if (isUsingSupabase) {
      const data = (await sbFetchSafe(
        sbUrl('slot_bookings', `?select=*,booking_slots(slot_date,start_time,coach_name)&client_id=eq.${clientId}&status=eq.active`),
        { headers: sbHeaders() }
      )) || []
      const today = new Date().toISOString().slice(0, 10)
      return data
        .filter(b => b.booking_slots && b.booking_slots.slot_date >= today)
        .sort((a, b) => a.booking_slots.slot_date.localeCompare(b.booking_slots.slot_date))
        .map(b => ({ ...b, slots: { date: b.booking_slots.slot_date, start_time: b.booking_slots.start_time, coach_name: b.booking_slots.coach_name } }))
    }
    return []
  },

  // ── Booking: client's past attended bookings (status=active, date < today) ──
  async getClientPastBookings(clientId) {
    if (isUsingSupabase) {
      const data = (await sbFetchSafe(
        sbUrl('slot_bookings', `?select=*,booking_slots(slot_date,start_time,coach_name)&client_id=eq.${clientId}&status=eq.active`),
        { headers: sbHeaders() }
      )) || []
      const today = new Date().toISOString().slice(0, 10)
      return data
        .filter(b => b.booking_slots && b.booking_slots.slot_date < today)
        .sort((a, b) => b.booking_slots.slot_date.localeCompare(a.booking_slots.slot_date))
        .map(b => ({ ...b, slots: { date: b.booking_slots.slot_date, start_time: b.booking_slots.start_time, coach_name: b.booking_slots.coach_name } }))
    }
    return []
  },

  // ── Booking: all past bookings for ALL clients (for gamification) ──────
  // Returns [{ clientId, date: 'DD.MM.YYYY', coach }] so gamification can
  // count booked sessions alongside manually-logged workout-tracker entries.
  async getAllPastBookings() {
    if (!isUsingSupabase) return []
    const today = new Date().toISOString().slice(0, 10)
    // Paginate past PostgREST's 1000-row cap — a single limit=50000 request is
    // still truncated to 1000, which under-counted booked sessions for XP.
    const data = []
    const PAGE = 1000
    let offset = 0
    while (offset < 500000) {
      const page = (await sbFetchSafe(
        sbUrl('slot_bookings', `?select=client_id,booking_slots(slot_date,coach_name)&status=eq.active&limit=${PAGE}&offset=${offset}`),
        { headers: sbHeaders() }
      )) || []
      data.push(...page)
      if (page.length < PAGE) break
      offset += PAGE
    }
    return data
      .filter(b => b.booking_slots?.slot_date && b.booking_slots.slot_date < today)
      .map(b => {
        const [y, m, d] = b.booking_slots.slot_date.split('-')
        return { clientId: b.client_id, date: `${d}.${m}.${y}`, coach: b.booking_slots.coach_name || '' }
      })
  },

  // ── Ranking: batch-update xp_monthly / xp_total / xp_level on clients ───
  async batchUpdateXP(updates) {
    // updates: [{ id, xp_monthly, xp_total, xp_level, earned_ids?, monthly_earned_ids? }, ...]
    if (!isUsingSupabase || !updates.length) return
    // Surface failures instead of silently swallowing — previous version used
    // sbFetchSafe which returned null on RLS-denied / column-missing errors,
    // leaving DB stale and clients seeing wrong XP vs admin's local compute.
    // One PATCH per client, but at most XP_WRITE_CONCURRENCY in flight. A flat
    // Promise.all over every client opened thousands of sockets at once, which
    // the browser refuses (ERR_INSUFFICIENT_RESOURCES) and the database
    // struggles to absorb — the failures then looked like RLS errors.
    const XP_WRITE_CONCURRENCY = 8
    async function writeOne(u) {
      try {
        const patch = { xp_monthly: u.xp_monthly, xp_total: u.xp_total, xp_level: u.xp_level }
        // Persist badge id lists too (read by clients for the ranking profile dialog).
        if (u.earned_ids)         patch.earned_ids         = u.earned_ids
        if (u.monthly_earned_ids) patch.monthly_earned_ids = u.monthly_earned_ids
        const res = await fetch(sbUrl('clients', `?id=eq.${u.id}`), {
          method:  'PATCH',
          headers: { ...sbHeaders(), Prefer: 'return=minimal' },
          body:    JSON.stringify(patch),
        })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          return { id: u.id, ok: false, status: res.status, err: text }
        }
        return { id: u.id, ok: true }
      } catch (err) {
        return { id: u.id, ok: false, err: String(err) }
      }
    }
    const results = new Array(updates.length)
    let next = 0
    async function xpWorker() {
      while (next < updates.length) {
        const mine = next++
        results[mine] = await writeOne(updates[mine])
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(XP_WRITE_CONCURRENCY, updates.length) }, xpWorker)
    )
    const failed = results.filter(r => !r.ok)
    if (failed.length) {
      console.error('[batchUpdateXP] Failed writes:', failed.length, '/', updates.length, failed.slice(0, 3))
      // Throw so caller can log the first failure — but only if ALL failed
      // (partial failures are logged but don't break the sync cycle).
      if (failed.length === updates.length) {
        throw new Error(`batchUpdateXP: all ${updates.length} writes failed. First error: ${JSON.stringify(failed[0])}`)
      }
    }
  },

  // ── Booking: all completed bookings with coach info ────────
  async getAllCompletedBookings() {
    if (isUsingSupabase) {
      // Paginate past PostgREST's 1000-row cap — total active bookings exceed
      // it (>1000), so a single request truncated the coach session counts.
      const all = []
      const PAGE = 1000
      let offset = 0
      while (offset < 500000) {
        const page = (await sbFetchSafe(
          sbUrl('slot_bookings', `?select=id,booking_slots(slot_date,coach_name)&status=eq.active&limit=${PAGE}&offset=${offset}`),
          { headers: sbHeaders() }
        )) || []
        all.push(...page)
        if (page.length < PAGE) break
        offset += PAGE
      }
      return all
    }
    return []
  },

  // ── Clients: fetch a single client row by id ─────────────────
  async getClient(clientId) {
    if (isUsingSupabase) {
      const data = await sbFetchSafe(
        sbUrl('clients', `?select=${selectColumns('clients')}&id=eq.${clientId}&limit=1`),
        { headers: sbHeaders() }
      )
      return (data && data[0]) || null
    }
    const all = await LS.selectAll('clients')
    return all.find(c => c.id === clientId) || null
  },

  // ── Plans: get client's current active plan ──────────────────
  async getClientActivePlan(clientId) {
    if (isUsingSupabase) {
      const data = await sbFetchSafe(
        sbUrl('client_plans', `?select=*&client_id=eq.${clientId}&status=eq.active&order=created_at.desc&limit=1`),
        { headers: sbHeaders() }
      )
      return (data && data[0]) || null
    }
    const all = await LS.selectAll('client_plans')
    const plans = all
      .filter(p => p.client_id === clientId && p.status === 'active')
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    return plans[0] || null
  },

  // ── Plans: all plans (admin) ─────────────────────────────────
  async getAllClientPlans() {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('client_plans', `?select=*&order=created_at.desc`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('client_plans')
    return all.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
  },

  // ── Studio-active client ids — only these clients' meals/weights/steps/
  // workouts/XP matter to a coach. `client_plans` is tiny (one row per active
  // plan) vs. the full `clients` table (thousands of freemium leads), so this
  // is cheap even though it runs on every coach/admin load.
  async getActiveStudioClientIds() {
    if (!isUsingSupabase) {
      const all = await LS.selectAll('client_plans')
      return [...new Set(all.filter(p => p.status === 'active').map(p => p.client_id))]
    }
    // No explicit &select= here — sbFetchPaginated already prepends its own
    // (default '*' for this table, since it's not in SAFE_SELECTS); adding a
    // second select= param produces a duplicate-param URL.
    const rows = await sbFetchPaginated('client_plans', '&status=eq.active&limit=100000')
    return [...new Set((rows || []).map(p => p.client_id))]
  },

  // ── Call Supabase RPC (with localStorage fallback) ───────────
  async callRpc(funcName, params) {
    if (isUsingSupabase) {
      return sbFetch(`${SUPABASE_URL}/rest/v1/rpc/${funcName}`, {
        method: 'POST',
        headers: sbHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(params),
      })
    }
    return this._localRpc(funcName, params)
  },

  // ── localStorage RPC fallback (non-atomic, for dev only) ─────
  async _localRpc(funcName, params) {
    if (funcName === 'book_slot') {
      const { p_slot_id, p_client_id, p_client_name } = params
      const slots = await LS.selectAll('booking_slots')
      const slot  = slots.find(s => s.id === p_slot_id)
      if (!slot || slot.status === 'cancelled') return { error: 'Слотът не е намерен' }
      const bookings = await LS.selectAll('slot_bookings')
      const active   = bookings.filter(b => b.slot_id === p_slot_id && b.status === 'active')
      if (active.length >= slot.capacity)            return { error: 'Този час вече е запълнен' }
      if (active.some(b => b.client_id === p_client_id)) return { error: 'Вече сте записани за този час' }
      const plan = await this.getClientActivePlan(p_client_id)
      if (!plan) return { error: 'Нямате активен план' }
      let credit_used = false
      if (plan.plan_type !== 'unlimited') {
        if (plan.credits_used >= plan.credits_total) return { error: 'Нямате оставащи кредити' }
        credit_used = true
        await LS.update('client_plans', plan.id, { credits_used: plan.credits_used + 1 })
      }
      await LS.insert('slot_bookings', {
        slot_id: p_slot_id, client_id: p_client_id, client_name: p_client_name,
        status: 'active', credit_used,
      })
      return { success: true }
    }

    if (funcName === 'cancel_booking') {
      const { p_slot_id, p_client_id } = params
      const all     = await LS.selectAll('slot_bookings')
      const booking = all.find(b => b.slot_id === p_slot_id && b.client_id === p_client_id && b.status === 'active')
      if (!booking) return { error: 'Не сте записани за този час' }
      await LS.update('slot_bookings', booking.id, { status: 'cancelled', cancelled_at: new Date().toISOString() })
      if (booking.credit_used) {
        const plan = await this.getClientActivePlan(p_client_id)
        if (plan && plan.credits_used > 0) {
          await LS.update('client_plans', plan.id, { credits_used: plan.credits_used - 1 })
        }
      }
      return { success: true }
    }

    if (funcName === 'admin_book_slot') {
      const { p_slot_id, p_client_id, p_client_name, p_use_credit } = params
      const slots = await LS.selectAll('booking_slots')
      const slot  = slots.find(s => s.id === p_slot_id)
      if (!slot || slot.status === 'cancelled') return { error: 'Слотът не е намерен' }
      const bookings = await LS.selectAll('slot_bookings')
      const active   = bookings.filter(b => b.slot_id === p_slot_id && b.status === 'active')
      if (active.length >= slot.capacity)                return { error: 'Слотът е запълнен' }
      if (active.some(b => b.client_id === p_client_id)) return { error: 'Клиентът вече е записан' }
      let credit_used = false
      if (p_use_credit) {
        const plan = await this.getClientActivePlan(p_client_id)
        if (plan && plan.plan_type !== 'unlimited' && plan.credits_used < plan.credits_total) {
          credit_used = true
          await LS.update('client_plans', plan.id, { credits_used: plan.credits_used + 1 })
        }
      }
      await LS.insert('slot_bookings', {
        slot_id: p_slot_id, client_id: p_client_id, client_name: p_client_name,
        status: 'active', credit_used,
      })
      return { success: true }
    }

    if (funcName === 'admin_cancel_booking') {
      const { p_slot_id, p_client_id, p_return_credit } = params
      const all     = await LS.selectAll('slot_bookings')
      const booking = all.find(b => b.slot_id === p_slot_id && b.client_id === p_client_id && b.status === 'active')
      if (!booking) return { error: 'Клиентът не е записан за този час' }
      await LS.update('slot_bookings', booking.id, { status: 'cancelled', cancelled_at: new Date().toISOString() })
      if (p_return_credit && booking.credit_used) {
        const plan = await this.getClientActivePlan(p_client_id)
        if (plan && plan.credits_used > 0) {
          await LS.update('client_plans', plan.id, { credits_used: plan.credits_used - 1 })
        }
      }
      return { success: true }
    }

    return { error: `Unknown RPC: ${funcName}` }
  },

  // ── Website CMS ────────────────────────────────────────────
  async getSiteItems(table) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl(table, '?select=*&order=display_order.asc'),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll(table)
    return all.sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
  },

  async getContentBlocks(page) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('site_content_blocks', `?select=*&page=eq.${encodeURIComponent(page)}`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('site_content_blocks')
    return all.filter(r => r.page === page)
  },

  async upsertContentBlock(page, section, key, valueBg, valueEn) {
    return this.upsertByFields('site_content_blocks', {
      page, section, block_key: key,
      value_bg: valueBg, value_en: valueEn,
      updated_at: new Date().toISOString(),
    }, ['page', 'section', 'block_key'])
  },

  async getInquiries(status = null) {
    if (isUsingSupabase) {
      const params = status
        ? `?select=*&status=eq.${status}&order=created_at.desc&limit=100`
        : '?select=*&order=created_at.desc&limit=100'
      return (await sbFetchSafe(sbUrl('inquiries', params), { headers: sbHeaders() })) || []
    }
    const all = await LS.selectAll('inquiries')
    const filtered = status ? all.filter(r => r.status === status) : all
    return filtered.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
  },

  // ── Programs ──────────────────────────────────────────────
  async getPrograms(statusFilter = null) {
    if (isUsingSupabase) {
      const params = statusFilter
        ? `?select=*&status=eq.${statusFilter}&order=display_order.asc`
        : '?select=*&order=display_order.asc'
      return (await sbFetchSafe(sbUrl('programs', params), { headers: sbHeaders() })) || []
    }
    const all = await LS.selectAll('programs')
    const filtered = statusFilter ? all.filter(p => p.status === statusFilter) : all
    return filtered.sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
  },

  async getProgramModules(programId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('program_modules', `?select=*&program_id=eq.${programId}&order=display_order.asc`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('program_modules')
    return all.filter(m => m.program_id === programId).sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
  },

  async getProgramLessons(programId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('program_lessons', `?select=*&program_id=eq.${programId}&order=display_order.asc`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('program_lessons')
    return all.filter(l => l.program_id === programId).sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
  },

  async getClientProgress(clientId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('client_lesson_progress', `?select=*&client_id=eq.${clientId}`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('client_lesson_progress')
    return all.filter(p => p.client_id === clientId)
  },

  async markLessonComplete(clientId, lessonId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(sbUrl('client_lesson_progress'), {
        method: 'POST',
        headers: sbHeaders({ 'Prefer': 'return=representation,resolution=ignore-duplicates' }),
        body: JSON.stringify({ client_id: clientId, lesson_id: lessonId }),
      })) || {}
    }
    const all = await LS.selectAll('client_lesson_progress')
    if (all.some(p => p.client_id === clientId && p.lesson_id === lessonId)) return
    return LS.insert('client_lesson_progress', { client_id: clientId, lesson_id: lessonId })
  },

  async unmarkLessonComplete(clientId, lessonId) {
    if (isUsingSupabase) {
      await sbFetchSafe(
        sbUrl('client_lesson_progress', `?client_id=eq.${clientId}&lesson_id=eq.${lessonId}`),
        { method: 'DELETE', headers: sbHeaders() }
      )
      return
    }
    const all = await LS.selectAll('client_lesson_progress')
    const entry = all.find(p => p.client_id === clientId && p.lesson_id === lessonId)
    if (entry) await LS.deleteById('client_lesson_progress', entry.id)
  },

  // ── Resources ──────────────────────────────────────────
  async getResources(statusFilter = 'active') {
    if (isUsingSupabase) {
      const params = statusFilter
        ? `?select=*&status=eq.${statusFilter}&order=display_order.asc`
        : '?select=*&order=display_order.asc'
      return (await sbFetchSafe(sbUrl('resources', params), { headers: sbHeaders() })) || []
    }
    const all = await LS.selectAll('resources')
    const filtered = statusFilter ? all.filter(r => r.status === statusFilter) : all
    return filtered.sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
  },

  // ── Resource Steps + Progress ─────────────────────────────
  async getResourceSteps(resourceId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('resource_steps', `?select=*&resource_id=eq.${resourceId}&order=display_order.asc`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('resource_steps')
    return all.filter(s => s.resource_id === resourceId).sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
  },

  async getResourceProgress(clientId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('resource_step_progress', `?select=*&client_id=eq.${clientId}`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('resource_step_progress')
    return all.filter(p => p.client_id === clientId)
  },

  async markStepComplete(clientId, stepId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(sbUrl('resource_step_progress'), {
        method: 'POST',
        headers: sbHeaders({ 'Prefer': 'return=representation,resolution=ignore-duplicates' }),
        body: JSON.stringify({ client_id: clientId, step_id: stepId }),
      })) || {}
    }
    const all = await LS.selectAll('resource_step_progress')
    if (all.some(p => p.client_id === clientId && p.step_id === stepId)) return
    return LS.insert('resource_step_progress', { client_id: clientId, step_id: stepId })
  },

  async unmarkStepComplete(clientId, stepId) {
    if (isUsingSupabase) {
      await sbFetchSafe(
        sbUrl('resource_step_progress', `?client_id=eq.${clientId}&step_id=eq.${stepId}`),
        { method: 'DELETE', headers: sbHeaders() }
      )
      return
    }
    const all = await LS.selectAll('resource_step_progress')
    const entry = all.find(p => p.client_id === clientId && p.step_id === stepId)
    if (entry) await LS.deleteById('resource_step_progress', entry.id)
  },

  // ── Program Purchases ───────────────────────────────────
  async getClientPurchases(clientId) {
    if (isUsingSupabase) {
      return (await sbFetchSafe(
        sbUrl('program_purchases', `?select=*&client_id=eq.${clientId}&status=eq.active`),
        { headers: sbHeaders() }
      )) || []
    }
    const all = await LS.selectAll('program_purchases')
    return all.filter(p => p.client_id === clientId && p.status === 'active')
  },

  async createCheckoutSession(programId, clientId, stripePriceId, successUrl, cancelUrl, locale) {
    if (!isUsingSupabase) return null
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/create-checkout-session`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          line_items: [{ price: stripePriceId, quantity: 1 }],
          success_url: successUrl,
          cancel_url: cancelUrl,
          locale,
          metadata: { client_id: clientId, program_id: programId },
        }),
      })
      if (!res.ok) return null
      return res.json()
    } catch { return null }
  },

  // ── Seed coaches & their shadow profiles ──────────────────
  async seedIfEmpty() {
    const COACHES = [
      { name: 'АдминАлекс', password: '1234' },  // Admin
      { name: 'АдминКари',  password: '1234' },  // Admin
      { name: 'Виви',       password: 'vivi'  },
      { name: 'Кари',       password: 'kari'  },
      { name: 'Алекс',      password: 'alex'  },
      { name: 'Ицко',       password: 'icko'  },
      { name: 'Елина',      password: 'elina' },
      { name: 'Никола',     password: 'nikola'},
    ]

    let existingCoaches
    if (isUsingSupabase) {
      existingCoaches = (await sbFetchSafe(sbUrl('coaches', '?select=id,name&limit=10'), { headers: sbHeaders() })) || []
    } else {
      existingCoaches = await LS.selectAll('coaches')
    }

    if (existingCoaches.length === 0) {
      // Insert coaches
      for (const c of COACHES) {
        await this.insert('coaches', c)
      }
      // Insert shadow client profiles for coaches (for self-tracking)
      for (const c of COACHES) {
        await this.insert('clients', {
          name: c.name, password: c.password,
          calorie_target: 2500, protein_target: 160,
          is_coach: true,
        })
      }
    }
  },

  // ── Notify coaches about booking/cancellation ─────────────
  async notifyBookingChange(type, clientName, slotDate, slotTime) {
    if (!isUsingSupabase) return
    const action = type === 'booking' ? 'записа час' : 'отмени час'
    const subject = `${clientName} ${action}: ${slotDate} ${slotTime}`
    const color = type === 'booking' ? '#c4e9bf' : '#f27c92'
    const label = type === 'booking' ? 'Нов запис' : 'Отказан час'
    const html = `<div style="font-family:sans-serif;padding:24px;background:#1a1a1a;color:#e0e0e0;border-radius:16px;max-width:480px">`
      + `<h2 style="color:${color};margin:0 0 16px">${label}</h2>`
      + `<p><strong>Клиент:</strong> ${clientName}</p>`
      + `<p><strong>Дата:</strong> ${slotDate}</p>`
      + `<p><strong>Час:</strong> ${slotTime}</p>`
      + `<hr style="border:none;border-top:1px solid #333;margin:20px 0">`
      + `<p style="font-size:12px;color:#666">SYNRG App</p></div>`
    const recipients = [
      { email: 'info@synrg-beyondfitness.com', name: 'Алекс' },
      { email: 'elina.esokolova@gmail.com', name: 'Елина' },
    ]
    for (const r of recipients) {
      this.syncToMailerLite('send_email', r.email, r.name, {}, subject, html)
    }
  },

  // ── Feature usage analytics (fire and forget) ──────────────
  trackEvent(clientId, event, refId = null) {
    if (!isUsingSupabase || !clientId) return
    // Rate-limit: once per browser session per (event + refId) combo
    const sk = `evt_${event}_${refId || ''}`
    try { if (sessionStorage.getItem(sk)) return; sessionStorage.setItem(sk, '1') } catch {}
    // Fire and forget — never blocks UI, never throws
    sbFetch(sbUrl('app_events'), {
      method: 'POST',
      headers: sbHeaders({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify({ client_id: clientId, event, ref_id: refId }),
    }).catch(() => {})
  },

  // ── Coach Chat: fetch messages for a client (ordered oldest → newest) ──
  async getCoachMessages(clientId) {
    if (!isUsingSupabase || !clientId) return []
    const rows = await sbFetchSafe(
      sbUrl('coach_messages', `?select=*&client_id=eq.${clientId}&order=created_at.asc&limit=500`),
      { headers: sbHeaders(), cache: 'no-store' }
    )
    return rows || []
  },

  // ── Coach Chat: fetch all messages (for admin overview / coach inbox) ──
  async getAllCoachMessages(limit = 5000) {
    if (!isUsingSupabase) return []
    const rows = await sbFetchSafe(
      sbUrl('coach_messages', `?select=*&order=created_at.desc&limit=${limit}`),
      { headers: sbHeaders(), cache: 'no-store' }
    )
    return rows || []
  },

  // ── Coach Chat: send message ──────────────────────────────
  async sendCoachMessage({ clientId, coachId, senderRole, senderName, text }) {
    if (!isUsingSupabase) return null
    return await this.insert('coach_messages', {
      client_id:   clientId,
      coach_id:    coachId,
      sender_role: senderRole,
      sender_name: senderName || null,
      text,
    })
  },

  // ── Coach Chat: mark messages as read (client reads coach's, coach reads client's) ──
  async markCoachMessagesRead({ clientId, readerRole }) {
    if (!isUsingSupabase || !clientId) return
    // Reader is 'client' → marks coach's messages as read (and admin's).
    // Reader is 'coach' → marks client's messages as read.
    const senderFilter = readerRole === 'client'
      ? 'sender_role=in.(coach,admin)'
      : 'sender_role=eq.client'
    try {
      await sbFetch(sbUrl('coach_messages', `?client_id=eq.${clientId}&${senderFilter}&read_at=is.null`), {
        method: 'PATCH',
        headers: sbHeaders({ 'Prefer': 'return=minimal' }),
        body: JSON.stringify({ read_at: new Date().toISOString() }),
      })
    } catch { /* silent */ }
  },

  // ── Coach Chat: assign a coach to a client (admin override) ──
  async assignCoach(clientId, coachId) {
    if (!isUsingSupabase || !clientId) return null
    return await this.update('clients', clientId, { assigned_coach_id: coachId || null })
  },

  // ── MailerLite sync (via Supabase Edge Function) ──────────
  async syncToMailerLite(action, email, name, fields = {}, subject, html) {
    if (!isUsingSupabase || !email) return
    try {
      const body = { action, email, name, fields }
      if (subject) body.subject = subject
      if (html) body.html = html
      await fetch(`${SUPABASE_URL}/functions/v1/mailerlite-sync`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    } catch { /* silent — email sync should not block UI */ }
  },

  // Send a DB-backed template email (admin-editable in the Имейли tab).
  // Falls back to the supplied subject/html if the template row is missing.
  async sendTemplateEmail(key, email, name, vars = {}, fallbackSubject, fallbackHtml) {
    if (!isUsingSupabase || !email) return
    try {
      await fetch(`${SUPABASE_URL}/functions/v1/mailerlite-sync`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'send_template',
          key,
          email,
          name,
          vars,
          subject: fallbackSubject,
          html: fallbackHtml,
        }),
      })
    } catch { /* silent — email sync should not block UI */ }
  },
}
