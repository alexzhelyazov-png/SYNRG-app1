import { createContext, useContext, useState, useCallback } from 'react'
import { DB } from '../lib/db'
import { staffCall, hasStaffToken, StaffAuthError, STAFF_RELOGIN_MSG } from '../lib/staffApi'
import { isGuestClientName } from '../lib/guestBooking'

// Trial ("Нов клиент") details are staff-only: fetched through staff-data and
// attached to the booking objects as guest_info. Clients have no token, so
// for them this is a no-op.
async function attachGuestInfo(bySlot) {
  if (!hasStaffToken()) return
  const ids = Object.values(bySlot).flat().filter(b => isGuestClientName(b?.client_name)).map(b => b.id)
  if (!ids.length) return
  try {
    const { guests } = await staffCall('guest.list', { booking_ids: ids })
    const map = new Map((guests || []).map(g => [g.booking_id, g]))
    for (const list of Object.values(bySlot)) {
      for (const b of list || []) {
        const g = map.get(b.id)
        if (g) b.guest_info = { name: g.name, phone: g.phone, notes: g.notes }
      }
    }
  } catch (e) { console.warn('[guest.list]', e) }
}
import { isoToday, isoDatePlusDays, PLAN_CONFIGS } from '../lib/bookingUtils'
import { ADMIN_MANAGEABLE_MODULES, FREE_MODULES } from '../lib/modules'
import { useApp } from './AppContext'

const BookingCtx = createContext(null)
export const useBooking = () => useContext(BookingCtx)

export function BookingProvider({ children }) {
  const { auth, showSnackbar, realClients, updateClientModules } = useApp()

  // ── State ─────────────────────────────────────────────────
  const [slots,        setSlots]        = useState([])   // enriched with booked_count
  const [slotBookings, setSlotBookings] = useState({})   // { slotId: [booking, ...] }
  const [myBookings,   setMyBookings]   = useState([])   // client's active bookings
  const [myPlan,       setMyPlan]       = useState(null) // client's active plan
  const [allPlans,     setAllPlans]     = useState([])   // admin: all plans
  const [bookingBusy,  setBookingBusy]  = useState(false)

  // ── Load slots (enriched with booked_count) ───────────────
  const loadSlots = useCallback(async (from = isoToday(), to = isoDatePlusDays(14)) => {
    try {
      const raw    = await DB.getSlots(from, to)
      const counts = await DB.getSlotBookingCounts(raw.map(s => s.id))
      const enriched = raw.map(s => ({ ...s, booked_count: counts[s.id] || 0 }))
      setSlots(enriched)
      return enriched
    } catch (e) {
      console.error('loadSlots error:', e)
      return []
    }
  }, [])

  // ── Load full client list per slot (coach/admin) ──────────
  const loadSlotBookings = useCallback(async (slotIds) => {
    if (!slotIds || !slotIds.length) return {}
    const result = {}
    for (const id of slotIds) {
      result[id] = await DB.getSlotBookings(id)
    }
    await attachGuestInfo(result)
    setSlotBookings(prev => ({ ...prev, ...result }))
    return result
  }, [])

  // Same as loadSlotBookings but ONE batched request instead of N sequential
  // ones — for views that need many slots' bookings at once (coach "Днес"/
  // "Следваща смяна"), where the per-slot loop above stretched to ~a minute
  // on mobile networks.
  const loadSlotBookingsBatch = useCallback(async (slotIds) => {
    if (!slotIds || !slotIds.length) return {}
    const result = await DB.getSlotBookingsForSlots(slotIds)
    await attachGuestInfo(result)
    setSlotBookings(prev => ({ ...prev, ...result }))
    return result
  }, [])

  // ── Load a client's own bookings ──────────────────────────
  const loadMyBookings = useCallback(async (clientId) => {
    if (!clientId) return []
    const data = await DB.getClientBookings(clientId)
    setMyBookings(data)
    return data
  }, [])

  // ── Load a client's active plan ───────────────────────────
  // If the DB still has the plan marked "active" but its validity window has
  // already passed, auto-expire it and drop the client down to FREE_MODULES.
  const loadMyPlan = useCallback(async (clientId) => {
    if (!clientId) return null
    const data = await DB.getClientActivePlan(clientId)
    if (data) {
      const expiryDate = data.extended_to || data.valid_to
      if (expiryDate && expiryDate < isoToday()) {
        try {
          await DB.update('client_plans', data.id, {
            status:     'expired',
            updated_at: new Date().toISOString(),
          })
          await updateClientModules(clientId, [...FREE_MODULES])
        } catch { /* non-fatal */ }
        setMyPlan(null)
        return null
      }
    }
    setMyPlan(data)
    return data
  }, [updateClientModules])

  // ── Load all plans (admin) ────────────────────────────────
  const loadAllPlans = useCallback(async () => {
    const data = await DB.getAllClientPlans()
    setAllPlans(data)
    return data
  }, [])

  // ── Refresh everything for client view ───────────────────
  const refreshClientView = useCallback(async (clientId, from, to) => {
    await Promise.all([
      loadSlots(from, to),
      loadMyBookings(clientId),
      loadMyPlan(clientId),
    ])
  }, [loadSlots, loadMyBookings, loadMyPlan])

  // ── Client: book a slot ───────────────────────────────────
  const bookSlot = useCallback(async (slotId) => {
    setBookingBusy(true)
    try {
      const result = await DB.callRpc('book_slot', {
        p_slot_id:     slotId,
        p_client_id:   auth.id,
        p_client_name: auth.name,
      })
      if (result?.error) return { error: result.error }
      await Promise.all([loadSlots(), loadMyBookings(auth.id), loadMyPlan(auth.id)])
      // Notify coaches/admins about the booking
      const slot = slots.find(s => s.id === slotId)
      const timeInfo = slot ? `${slot.slot_date} ${slot.start_time?.slice(0, 5)}` : ''
      DB.insertNotification(auth.name, auth.name, 'booking', `${auth.name} си записа час: ${timeInfo}`, slot?.coach_name || null)
      DB.notifyBookingChange('booking', auth.name, slot?.slot_date || '', slot?.start_time?.slice(0, 5) || '')
      return { ok: true }
    } catch (e) {
      return { error: e.message || 'Грешка при записване' }
    } finally {
      setBookingBusy(false)
    }
  }, [auth, slots, loadSlots, loadMyBookings, loadMyPlan])

  // ── Client: cancel booking ────────────────────────────────
  const cancelBookingForSlot = useCallback(async (slotId, { useFreePass = false } = {}) => {
    setBookingBusy(true)
    try {
      const slot = slots.find(s => s.id === slotId)
      const result = await DB.callRpc('cancel_booking', {
        p_slot_id:   slotId,
        p_client_id: auth.id,
      })
      if (result?.error) return { error: result.error }
      // Mark free pass as used on the active plan
      if (useFreePass && myPlan?.id) {
        await DB.update('client_plans', myPlan.id, { late_cancel_used: true })
      }
      await Promise.all([loadSlots(), loadMyBookings(auth.id), loadMyPlan(auth.id)])
      const timeInfo = slot ? `${slot.slot_date} ${slot.start_time?.slice(0, 5)}` : ''
      DB.insertNotification(auth.name, auth.name, 'cancel', `${auth.name} отмени час: ${timeInfo}`, slot?.coach_name || null)
      DB.notifyBookingChange('cancel', auth.name, slot?.slot_date || '', slot?.start_time?.slice(0, 5) || '')
      return { ok: true }
    } catch (e) {
      return { error: e.message || 'Грешка при отказ' }
    } finally {
      setBookingBusy(false)
    }
  }, [auth, myPlan, slots, loadSlots, loadMyBookings, loadMyPlan])

  // Coach/admin cancels a booking on behalf of a specific client
  const cancelBookingForClient = useCallback(async (slotId, clientId) => {
    setBookingBusy(true)
    try {
      const result = await DB.callRpc('cancel_booking', {
        p_slot_id:   slotId,
        p_client_id: clientId,
      })
      if (result?.error) return { error: result.error }
      await loadSlots()
      return { ok: true }
    } catch (e) {
      return { error: e.message || 'Error cancelling' }
    } finally {
      setBookingBusy(false)
    }
  }, [loadSlots])

  // ── Admin: create single slot ─────────────────────────────
  const createSlot = useCallback(async (data) => {
    try {
      const result = await DB.insert('booking_slots', {
        slot_date:  data.slot_date,
        start_time: data.start_time,
        end_time:   data.end_time,
        coach_id:   data.coach_id   || null,
        coach_name: data.coach_name,
        capacity:   data.capacity   || 3,
        notes:      data.notes      || null,
        status:     'active',
        created_by: auth.name,
      })
      await loadSlots()
      return result
    } catch (e) { return { error: e.message } }
  }, [auth, loadSlots])

  // ── Admin: create recurring slots ────────────────────────
  const createRecurringSlots = useCallback(async ({
    startDate, endDate, weekdays, startTime, endTime,
    coachId, coachName, capacity, notes,
  }) => {
    try {
      const d   = new Date(startDate + 'T00:00:00')
      const end = new Date(endDate   + 'T00:00:00')
      let count = 0
      while (d <= end) {
        if (weekdays.includes(d.getDay())) {
          await DB.insert('booking_slots', {
            slot_date:  d.toISOString().slice(0, 10),
            start_time: startTime,
            end_time:   endTime,
            coach_id:   coachId   || null,
            coach_name: coachName,
            capacity:   capacity  || 3,
            notes:      notes     || null,
            status:     'active',
            created_by: auth.name,
          })
          count++
        }
        d.setDate(d.getDate() + 1)
      }
      await loadSlots()
      return { created: count }
    } catch (e) { return { error: e.message, created: 0 } }
  }, [auth, loadSlots])

  // ── Admin: create hourly shift (N slots in one call) ─────────
  const createShiftSlots = useCallback(async ({ date, coachId, coachName, fromHour, toHour, capacity, notes }) => {
    let count = 0
    try {
      for (let h = fromHour; h < toHour; h++) {
        await DB.insert('booking_slots', {
          slot_date:  date,
          start_time: `${String(h).padStart(2, '0')}:00`,
          end_time:   `${String(h + 1).padStart(2, '0')}:00`,
          coach_id:   coachId || null,
          coach_name: coachName,
          capacity:   capacity || 3,
          notes:      notes || null,
          status:     'active',
          created_by: auth.name,
        })
        count++
      }
      return { created: count }
    } catch (e) { return { error: e.message, created: count } }
  }, [auth])

  // ── Admin: update slot ────────────────────────────────────
  const updateSlot = useCallback(async (slotId, patch) => {
    try {
      await DB.update('booking_slots', slotId, patch)
      await loadSlots()
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [loadSlots])

  // ── Admin: cancel/delete slot ─────────────────────────────
  const deleteSlot = useCallback(async (slotId) => {
    try {
      await DB.update('booking_slots', slotId, { status: 'cancelled' })
      await loadSlots()
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [loadSlots])

  // ── Admin: activate plan for client ──────────────────────
  // Activating ONLY ever grants access for a period — price and paid status
  // are never set here (always 0 / false). A plan becomes revenue exactly
  // once, the moment it's explicitly marked paid for a real amount (see
  // markPaidShared in Admin.jsx) — never implicitly at creation. That's what
  // makes it structurally impossible for one cash handover to end up priced
  // on two separate rows, which is exactly what happened live twice
  // (Мария Славкова, Християн Роев) when price+paid were set at activation.
  const activatePlan = useCallback(async (clientId, planType, validFrom, startCredits = null, validTo = null) => {
    try {
      const baseTotal = PLAN_CONFIGS[planType]?.credits ?? null
      const from = validFrom || isoToday()
      let to = validTo
      if (!to) { const toDate = new Date(from + 'T00:00:00'); toDate.setDate(toDate.getDate() + 30); to = toDate.toISOString().slice(0, 10) }
      const existing = await DB.getClientActivePlan(clientId)
      // Carry over unused credits from the previous active plan when renewing.
      // Only applies when both old and new plan are credit-based (not unlimited)
      // AND the admin did NOT manually specify a starting credits value
      // (explicit startCredits = admin override, respect it as-is).
      let carryover = 0
      if (existing && baseTotal !== null && startCredits === null
          && existing.plan_type !== 'unlimited' && existing.credits_total != null) {
        carryover = Math.max(0, (existing.credits_total || 0) - (existing.credits_used || 0))
      }
      // Guard: the client already has a plan created within the last few
      // hours and this activation would expire it and insert ANOTHER one —
      // almost always a double-click or forgetting the client already has an
      // active period, not a genuine same-day second signup.
      if (existing?.created_at &&
          (Date.now() - new Date(existing.created_at).getTime()) < 3 * 60 * 60 * 1000) {
        const ok = window.confirm(
          'Този клиент вече има план, създаден през последните няколко часа. ' +
          'Сигурен ли си, че искаш да създадеш нов?'
        )
        if (!ok) return { error: 'cancelled' }
      }
      if (existing) {
        await DB.update('client_plans', existing.id, { status: 'expired' })
      }
      // Compute final credits_total / credits_used:
      //   - If admin set startCredits explicitly: total stays at baseTotal, used = total - startCredits.
      //   - Otherwise: total = baseTotal + carryover (so remaining = base + leftover).
      const creditsTotal = baseTotal !== null ? baseTotal + carryover : null
      const creditsUsed  = (baseTotal !== null && startCredits !== null)
        ? Math.max(0, baseTotal - Number(startCredits))
        : 0
      const result = await DB.insert('client_plans', {
        client_id:     clientId,
        plan_type:     planType,
        credits_total: creditsTotal,
        credits_used:  creditsUsed,
        valid_from:    from,
        valid_to:      to,
        status:        'active',
        activated_by:  auth.name,
        price:         0,
        is_paid:       false,
        paid_at:       null,
        paid_by:       null,
      })
      // Auto-enable ALL studio modules when activating a plan. Studio access,
      // booking ("запази час"), tracking, etc. must ALWAYS be granted by default
      // — never left for the admin to toggle on manually. Works even when the
      // client isn't in the in-memory realClients array (fetch fresh from DB) so
      // the grant can never be silently skipped.
      let targetClient = realClients.find(c => c.id === clientId)
      if (!targetClient) targetClient = await DB.getClient(clientId)
      const currentModules = targetClient?.modules || []
      const merged = [...new Set([...currentModules, ...ADMIN_MANAGEABLE_MODULES])]
      const modulesChanged = merged.length !== currentModules.length || !merged.every(m => currentModules.includes(m))
      // A client archived while lapsed (hygiene sweep) must come back into view
      // the moment they're a paying client again — otherwise they silently
      // disappear from admin client lists and ranking despite an active plan.
      if (modulesChanged || targetClient?.is_archived) {
        await DB.update('clients', clientId, {
          ...(modulesChanged ? { modules: merged } : {}),
          ...(targetClient?.is_archived ? { is_archived: false } : {}),
        })
      }
      // Send plan activation email
      if (targetClient?.email) {
        DB.syncToMailerLite('plan_activated', targetClient.email, targetClient.name, {
          PLAN_TYPE: planType,
          PLAN_EXPIRES: to,
          PLAN_STATUS: 'active',
        })
      }
      await loadAllPlans()
      return result
    } catch (e) { return { error: e.message } }
  }, [auth, loadAllPlans, realClients])

  // ── Admin: extend plan ────────────────────────────────────
  // Extending is ALSO how a lapsed plan gets revived so its leftover credits can
  // be used, instead of activating a new 0-lv plan. Writing extended_to alone is
  // not enough: isPlanActive() also requires status === 'active', and loadMyPlan()
  // strips the client down to FREE_MODULES the moment a plan expires — so both
  // have to be put back, exactly like activatePlan does.
  const extendPlan = useCallback(async (planId, extendedTo, clientId = null) => {
    try {
      await DB.update('client_plans', planId, {
        extended_to: extendedTo,
        status:      'active',
        updated_at:  new Date().toISOString(),
      })
      const cid = clientId || allPlans.find(p => p.id === planId)?.client_id
      if (cid) {
        let target = realClients.find(c => c.id === cid)
        if (!target) target = await DB.getClient(cid)
        const currentModules = target?.modules || []
        const merged = [...new Set([...currentModules, ...ADMIN_MANAGEABLE_MODULES])]
        if (merged.length !== currentModules.length || !merged.every(m => currentModules.includes(m))) {
          await DB.update('clients', cid, { modules: merged })
        }
      }
      await loadAllPlans()
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [allPlans, realClients, loadAllPlans])

  // ── Admin: adjust credits used ────────────────────────────
  const adjustCredits = useCallback(async (planId, newCreditsUsed) => {
    try {
      await DB.update('client_plans', planId, {
        credits_used: Math.max(0, newCreditsUsed),
        updated_at:   new Date().toISOString(),
      })
      await loadAllPlans()
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [loadAllPlans])

  // ── Admin: deactivate plan ───────────────────────────────
  // Also resets the client's modules to the freemium baseline so that,
  // once their studio plan is gone, they see the free version of the app.
  const deactivatePlan = useCallback(async (planId) => {
    try {
      // Look up the plan first so we know which client to downgrade.
      const plan = allPlans.find(p => p.id === planId)
      await DB.update('client_plans', planId, {
        status:     'expired',
        updated_at: new Date().toISOString(),
      })
      if (plan?.client_id) {
        // Only downgrade if no OTHER active plan exists for this client.
        const other = await DB.getClientActivePlan(plan.client_id)
        if (!other) {
          await updateClientModules(plan.client_id, [...FREE_MODULES])
        }
      }
      await loadAllPlans()
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [allPlans, loadAllPlans, updateClientModules])

  // ── Admin: refund plan (partial or full) ──────────────────
  // Keeps the plan row (and its price) in place so Finance still sees the
  // net amount actually kept — unlike deleting the client, which erased the
  // whole payment record, portion-kept-as-revenue included.
  const refundPlan = useCallback(async (planId, refundAmount, reason = '') => {
    try {
      const plan = allPlans.find(p => p.id === planId)
      await DB.update('client_plans', planId, {
        status:        'refunded',
        refund_amount: Math.max(0, Number(refundAmount) || 0),
        refunded_at:   new Date().toISOString(),
        ...(reason ? { notes: reason } : {}),
        updated_at:    new Date().toISOString(),
      })
      if (plan?.client_id) {
        const other = await DB.getClientActivePlan(plan.client_id)
        if (!other) {
          await updateClientModules(plan.client_id, [...FREE_MODULES])
        }
      }
      await loadAllPlans()
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [allPlans, loadAllPlans, updateClientModules])

  // ── Admin: manually add client to slot ────────────────────
  // guestInfo: only for the "Нов клиент" placeholder — the real person's
  // name/phone/notes from the phone call, stored on the booking for the coach.
  const adminAddToSlot = useCallback(async (slotId, clientId, clientName, useCredit = false, overrideUnpaid = false, guestInfo = null) => {
    try {
      const result = await DB.callRpc('admin_book_slot', {
        p_slot_id:          slotId,
        p_client_id:        clientId,
        p_client_name:      clientName,
        p_use_credit:       useCredit,
        p_override_unpaid:  overrideUnpaid,
      })
      if (result?.error) return { error: result.error }
      if (guestInfo) {
        const rows = await DB.selectAll('slot_bookings', `&slot_id=eq.${slotId}&client_id=eq.${clientId}&status=eq.active&limit=1`)
        if (rows?.[0]?.id) {
          try { await staffCall('guest.save', { booking_id: rows[0].id, ...guestInfo }) }
          catch (e) { console.warn('[guest.save]', e) }
        }
      }
      await loadSlots()
      await loadSlotBookings([slotId])
      const slot = slots.find(s => s.id === slotId)
      const adminTimeInfo = slot ? `${slot.slot_date} ${slot.start_time?.slice(0, 5)}` : ''
      const who = guestInfo?.name ? `${clientName} (${guestInfo.name})` : clientName
      DB.insertNotification(auth.name, clientName, 'booking', `${who} е записан за час: ${adminTimeInfo}`, slot?.coach_name || null)
      DB.notifyBookingChange('booking', clientName, slot?.slot_date || '', slot?.start_time?.slice(0, 5) || '')
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [auth, loadSlots, loadSlotBookings, slots])

  // ── Trial ("Нов клиент") details on an existing booking ────
  const updateGuestInfo = useCallback(async (booking, guestInfo) => {
    try {
      await staffCall('guest.save', { booking_id: booking.id, ...(guestInfo || {}) })
      await loadSlotBookings([booking.slot_id])
      return { ok: true }
    } catch (e) { return { error: e instanceof StaffAuthError ? STAFF_RELOGIN_MSG : e.message } }
  }, [loadSlotBookings])

  // ── Admin: manually remove client from slot ───────────────
  const adminRemoveFromSlot = useCallback(async (slotId, clientId, returnCredit = true) => {
    try {
      const result = await DB.callRpc('admin_cancel_booking', {
        p_slot_id:       slotId,
        p_client_id:     clientId,
        p_return_credit: returnCredit,
      })
      if (result?.error) return { error: result.error }
      const slot = slots.find(s => s.id === slotId)
      const booking = slotBookings[slotId]?.find(b => b.client_id === clientId)
      const adminTimeInfo = slot ? `${slot.slot_date} ${slot.start_time?.slice(0, 5)}` : ''
      DB.insertNotification(auth.name, booking?.client_name || 'Клиент', 'cancel', `${booking?.client_name || 'Клиент'} е отписан от час: ${adminTimeInfo}`, slot?.coach_name || null)
      DB.notifyBookingChange('cancel', booking?.client_name || 'Клиент', slot?.slot_date || '', slot?.start_time?.slice(0, 5) || '')
      await loadSlots()
      await loadSlotBookings([slotId])
      return { ok: true }
    } catch (e) { return { error: e.message } }
  }, [auth, loadSlots, loadSlotBookings, slots, slotBookings])

  return (
    <BookingCtx.Provider value={{
      // State
      slots, slotBookings, myBookings, myPlan, allPlans, bookingBusy,
      // Loaders
      loadSlots, loadSlotBookings, loadSlotBookingsBatch, loadMyBookings, loadMyPlan, loadAllPlans,
      refreshClientView,
      // Client actions
      bookSlot, cancelBookingForSlot, cancelBookingForClient,
      // Admin slot actions
      createSlot, createRecurringSlots, createShiftSlots, updateSlot, deleteSlot,
      // Admin plan actions
      activatePlan, extendPlan, adjustCredits, deactivatePlan, refundPlan,
      // Admin booking management
      adminAddToSlot, adminRemoveFromSlot, updateGuestInfo,
    }}>
      {children}
    </BookingCtx.Provider>
  )
}
