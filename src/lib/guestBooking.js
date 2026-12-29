// Free trial sessions are booked on the shared "Нов клиент" placeholder
// account. The real person's details from the phone call live on the booking
// itself, in slot_bookings.guest_info = { name, phone, notes }.

export const isGuestClientName = (name) =>
  String(name || '').trim().toLowerCase() === 'нов клиент'

export const isGuestBooking = (b) =>
  !!b && (isGuestClientName(b.client_name) || !!b.guest_info)

// What to show in the schedule instead of the bare "Нов клиент".
export const bookingLabel = (b) =>
  b?.guest_info?.name ? `Нов: ${b.guest_info.name}` : (b?.client_name || '')

export const cleanGuestInfo = (info) => {
  const out = {}
  for (const k of ['name', 'phone', 'notes']) {
    const v = String(info?.[k] || '').trim()
    if (v) out[k] = v
  }
  return Object.keys(out).length ? out : null
}
