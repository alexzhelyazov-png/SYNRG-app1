// Staff-only data (health notes, trial guest details, website enquiries) is
// NOT readable with the public anon key. It goes through the `staff-data`
// edge function, which needs the signed token auth-login gives coaches.

const URL_ = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/staff-data`
const KEY = 'synrg_staff_token'

export const getStaffToken = () => localStorage.getItem(KEY)
export const setStaffToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY))
export const hasStaffToken = () => !!getStaffToken()

export class StaffAuthError extends Error {}

export async function staffCall(action, payload = {}) {
  const token = getStaffToken()
  if (!token) throw new StaffAuthError('no token')
  const res = await fetch(URL_, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
      'x-staff-token': token,
    },
    body: JSON.stringify({ action, ...payload }),
  })
  if (res.status === 401) throw new StaffAuthError('unauthorized')
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `staff-data ${res.status}`)
  return data
}

export const STAFF_RELOGIN_MSG = 'За да видиш тези данни, излез и влез отново в профила си.'
