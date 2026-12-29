import { useEffect, useState, useMemo } from 'react'
import {
  Box, Typography, Paper, Button, IconButton, Tooltip,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField,
  MenuItem, Select, FormControl, InputLabel, CircularProgress,
  Collapse,
} from '@mui/material'
import CalendarMonthIcon  from '@mui/icons-material/CalendarMonth'
import AddIcon            from '@mui/icons-material/Add'
import EditIcon           from '@mui/icons-material/Edit'
import DeleteOutlineIcon  from '@mui/icons-material/DeleteOutline'
import PersonAddIcon      from '@mui/icons-material/PersonAdd'
import PersonRemoveIcon   from '@mui/icons-material/PersonRemove'
import ChevronLeftIcon    from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon   from '@mui/icons-material/ChevronRight'
import BoltIcon           from '@mui/icons-material/Bolt'
import { useApp }         from '../context/AppContext'
import { useBooking }     from '../context/BookingContext'
import { C }              from '../theme'
import { isAdmin, isFullAdmin, fmtTime, occupancyStr, isoToday, isPlanActive } from '../lib/bookingUtils'
import { isGuestClientName, isGuestBooking, bookingLabel, cleanGuestInfo } from '../lib/guestBooking'
import GuestInfoDialog, { GuestFields } from '../components/GuestInfoDialog'
import { hasStaffToken } from '../lib/staffApi'

// ── Constants ──────────────────────────────────────────────────
const HOURS       = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
// Only these coaches currently take studio shifts — keeps the picker short
// in the shift dialogs without touching the full `coaches` list used
// elsewhere in the app (messages, admin, etc.)
const SCHEDULABLE_COACHES = ['Елина', 'Ицко', 'Coach Momchil', 'Coach Valentin']
const WEEKDAYS_BG = ['Нед', 'Пон', 'Вт', 'Ср', 'Чет', 'Пет', 'Съб']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Fixed colors for known coaches; hash-based fallback for others
const SLOT_COLORS = [
  { bg: 'rgba(196,233,191,0.18)', bd: 'rgba(196,233,191,0.40)', txt: '#C4E9BF' }, // green
  { bg: 'rgba(200,197,255,0.18)', bd: 'rgba(200,197,255,0.40)', txt: '#C8C5FF' }, // purple
  { bg: 'rgba(255,184,122,0.18)', bd: 'rgba(255,184,122,0.40)', txt: '#FFB87A' }, // orange
  { bg: 'rgba(122,200,255,0.18)', bd: 'rgba(122,200,255,0.40)', txt: '#7AC8FF' }, // blue
  { bg: 'rgba(255,135,145,0.18)', bd: 'rgba(255,135,145,0.40)', txt: '#FF8791' }, // red/pink
  { bg: 'rgba(255,220,122,0.18)', bd: 'rgba(255,220,122,0.40)', txt: '#FFDC7A' }, // yellow
]
const FIXED_COACH_COLORS = {
  'Ицко':           { bg: 'rgba(200,197,255,0.18)', bd: 'rgba(200,197,255,0.40)', txt: '#C8C5FF' }, // purple
  'Елина':          { bg: 'rgba(196,233,191,0.18)', bd: 'rgba(196,233,191,0.40)', txt: '#C4E9BF' }, // green
  'Никола':         { bg: 'rgba(255,220,122,0.18)', bd: 'rgba(255,220,122,0.40)', txt: '#FFDC7A' }, // yellow
  'Coach Momchil':  { bg: 'rgba(122,200,255,0.18)', bd: 'rgba(122,200,255,0.40)', txt: '#7AC8FF' }, // blue
  'Coach Valentin': { bg: 'rgba(255,135,145,0.18)', bd: 'rgba(255,135,145,0.40)', txt: '#FF8791' }, // red/pink
  'Coach Teodora':  { bg: 'rgba(255,184,122,0.18)', bd: 'rgba(255,184,122,0.40)', txt: '#FFB87A' }, // orange
}
function coachColor(name) {
  if (!name) return SLOT_COLORS[0]
  if (FIXED_COACH_COLORS[name]) return FIXED_COACH_COLORS[name]
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffff
  return SLOT_COLORS[h % SLOT_COLORS.length]
}

// ── Helpers ────────────────────────────────────────────────────
function addDays(isoDate, n) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + n)
  return date.toISOString().slice(0, 10)
}
function p2(n) { return String(n).padStart(2, '0') }

const inputSx = {
  '& .MuiInputBase-input':                                    { color: C.text },
  '& .MuiOutlinedInput-notchedOutline':                       { borderColor: C.border },
  '& .MuiInputLabel-root':                                    { color: C.muted },
  '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' },
}

// ── Quick Shift Dialog ─────────────────────────────────────────
// Creates multiple hourly slots in one go (e.g. Ицко 09:00-14:00)
function QuickShiftDialog({ open, onClose, onSave, coaches, defaultDate, t }) {
  const today = isoToday()
  const [date,     setDate]     = useState(defaultDate || today)
  const [coach,    setCoach]    = useState(coaches[0]?.name || '')
  const [fromH,    setFromH]    = useState(9)
  const [toH,      setToH]      = useState(14)
  const [capacity, setCapacity] = useState(3)
  const [notes,    setNotes]    = useState('')
  const [saving,   setSaving]   = useState(false)
  const [done,     setDone]     = useState(null)

  useEffect(() => {
    if (open) { setDate(defaultDate || today); setDone(null) }
  }, [open, defaultDate])

  const count    = Math.max(0, toH - fromH)
  const hourList = Array.from({ length: count }, (_, i) => `${p2(fromH + i)}:00–${p2(fromH + i + 1)}:00`)

  async function handleSave() {
    if (count === 0) return
    setSaving(true)
    const c = coaches.find(c => c.name === coach)
    const res = await onSave({
      date, coachId: c?.id || null, coachName: coach,
      fromHour: fromH, toHour: toH,
      capacity: Number(capacity), notes,
    })
    setSaving(false)
    setDone(res?.created ?? count)
  }

  function close() { onClose(); setDone(null) }

  return (
    <Dialog open={open} onClose={close} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text, display: 'flex', alignItems: 'center', gap: 1 }}>
        <BoltIcon sx={{ color: C.orange, fontSize: 20 }} /> {t('newShiftTitle')}
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
        {/* Date */}
        <TextField label={t('slotDateLbl')} type="date" size="small"
          value={date} onChange={e => setDate(e.target.value)}
          InputLabelProps={{ shrink: true }} sx={inputSx} />

        {/* Coach */}
        <FormControl fullWidth size="small">
          <InputLabel sx={{ color: C.muted }}>{t('slotCoachLbl')}</InputLabel>
          <Select value={coach} onChange={e => setCoach(e.target.value)} label={t('slotCoachLbl')}
            sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
            {coaches.map(c => <MenuItem key={c.name} value={c.name}>{c.name}</MenuItem>)}
          </Select>
        </FormControl>

        {/* From – To hour */}
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <FormControl size="small" sx={{ flex: 1 }}>
            <InputLabel sx={{ color: C.muted }}>{t('fromLbl')}</InputLabel>
            <Select value={fromH} onChange={e => setFromH(Number(e.target.value))} label={t('fromLbl')}
              sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
              {HOURS.map(h => <MenuItem key={h} value={h}>{p2(h)}:00</MenuItem>)}
            </Select>
          </FormControl>
          <Typography sx={{ color: C.muted, fontWeight: 700, flexShrink: 0 }}>–</Typography>
          <FormControl size="small" sx={{ flex: 1 }}>
            <InputLabel sx={{ color: C.muted }}>{t('toLbl')}</InputLabel>
            <Select value={toH} onChange={e => setToH(Number(e.target.value))} label={t('toLbl')}
              sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
              {HOURS.slice(1).map(h => <MenuItem key={h} value={h}>{p2(h)}:00</MenuItem>)}
            </Select>
          </FormControl>
        </Box>

        {/* Capacity */}
        <TextField label={t('slotCapacityLbl')} type="number" size="small"
          value={capacity} onChange={e => setCapacity(e.target.value)}
          inputProps={{ min: 1, max: 30 }} sx={inputSx} />

        {/* Notes (optional) */}
        <TextField label={t('slotNotesLbl')} size="small"
          value={notes} onChange={e => setNotes(e.target.value)} sx={inputSx} />

        {/* Preview */}
        {count > 0 && !done && (
          <Box sx={{ p: 1.5, borderRadius: '10px', background: C.primaryContainer, border: `1px solid ${C.primaryA20}` }}>
            <Typography sx={{ fontSize: '12px', color: C.text, fontWeight: 700, mb: 0.5 }}>
              {t('willCreateSlots')} {count} {t('hoursLbl')}:
            </Typography>
            <Typography sx={{ fontSize: '11px', color: C.muted, lineHeight: 1.6 }}>
              {hourList.join(' · ')}
            </Typography>
          </Box>
        )}
        {done !== null && (
          <Box sx={{ p: 1.5, borderRadius: '10px', background: 'rgba(170,169,205,0.1)', border: `1px solid ${C.primaryA20}` }}>
            <Typography sx={{ fontSize: '13px', color: C.text, fontWeight: 700 }}>
              ✓ {t('addedSlots')} {done} {t('hoursLbl')}
            </Typography>
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
        <Button variant="contained" onClick={handleSave} disabled={saving || count === 0}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {saving ? <CircularProgress size={16} /> : t('createShiftBtn')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Cell Add Dialog ────────────────────────────────────────────
// Lightweight popup when admin clicks an empty calendar cell
function CellAddDialog({ open, onClose, onSave, coaches, date, hour, t }) {
  const [coach,    setCoach]    = useState(coaches[0]?.name || '')
  const [capacity, setCapacity] = useState(3)
  const [saving,   setSaving]   = useState(false)
  const [err,      setErr]      = useState('')

  useEffect(() => { if (open) { setCoach(coaches[0]?.name || ''); setErr('') } }, [open])

  async function handleSave() {
    setSaving(true); setErr('')
    const c = coaches.find(c => c.name === coach)
    const res = await onSave({
      slot_date:  date,
      start_time: `${p2(hour)}:00`,
      end_time:   `${p2(hour + 1)}:00`,
      coach_id:   c?.id || null,
      coach_name: coach,
      capacity:   Number(capacity),
      notes:      null,
    })
    setSaving(false)
    if (res?.error) { setErr(res.error); return }
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text, fontSize: '15px' }}>
        {date} · {p2(hour)}:00 – {p2(hour + 1)}:00
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        <FormControl fullWidth size="small">
          <InputLabel sx={{ color: C.muted }}>{t('slotCoachLbl')}</InputLabel>
          <Select value={coach} onChange={e => setCoach(e.target.value)} label={t('slotCoachLbl')}
            sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
            {coaches.map(c => <MenuItem key={c.name} value={c.name}>{c.name}</MenuItem>)}
          </Select>
        </FormControl>
        <TextField label={t('slotCapacityLbl')} type="number" size="small"
          value={capacity} onChange={e => setCapacity(e.target.value)}
          inputProps={{ min: 1, max: 30 }} sx={inputSx} />
        {err && <Typography sx={{ fontSize: '12px', color: '#F87171' }}>{err}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
        <Button variant="contained" onClick={handleSave} disabled={saving}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {saving ? <CircularProgress size={16} /> : t('createSlotBtn')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Edit Slot Dialog ───────────────────────────────────────────
function EditSlotDialog({ open, onClose, onSave, slot, coaches, bookings = [], onRemoveClient, onOpenGuest, t }) {
  const [capacity,  setCapacity]  = useState(slot?.capacity || 3)
  const [coachName, setCoachName] = useState(slot?.coach_name || '')
  const [notes,     setNotes]     = useState(slot?.notes || '')
  const [loading,   setLoading]   = useState(false)

  useEffect(() => {
    if (slot) { setCapacity(slot.capacity); setCoachName(slot.coach_name); setNotes(slot.notes || '') }
  }, [slot])

  async function handleSave() {
    setLoading(true)
    const coach = coaches.find(c => c.name === coachName)
    const res = await onSave(slot.id, {
      capacity:   Number(capacity),
      coach_name: coachName,
      coach_id:   coach?.id || null,
      notes:      notes || null,
    })
    setLoading(false)
    if (!res?.error) onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text }}>{t('editSlotTitle')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {slot && (
          <Typography sx={{ fontSize: '13px', color: C.muted }}>
            {slot.slot_date} · {fmtTime(slot.start_time)} – {fmtTime(slot.end_time)}
          </Typography>
        )}
        <FormControl fullWidth size="small">
          <InputLabel sx={{ color: C.muted }}>{t('slotCoachLbl')}</InputLabel>
          <Select value={coachName} onChange={e => setCoachName(e.target.value)} label={t('slotCoachLbl')}
            sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
            {coaches.map(c => <MenuItem key={c.name} value={c.name}>{c.name}</MenuItem>)}
          </Select>
        </FormControl>
        <TextField label={t('slotCapacityLbl')} type="number" size="small"
          value={capacity} onChange={e => setCapacity(e.target.value)}
          inputProps={{ min: 1, max: 30 }} sx={inputSx} />
        <TextField label={t('slotNotesLbl')} size="small" multiline rows={2}
          value={notes} onChange={e => setNotes(e.target.value)} sx={inputSx} />

        {/* Booked clients list */}
        {bookings.length > 0 && (
          <Box sx={{ p: 1.5, borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: `1px solid ${C.border}` }}>
            <Typography sx={{ fontSize: '11px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.7px', mb: 1 }}>
              {t('bookedClientsLbl') || 'Записани клиенти'} ({bookings.length})
            </Typography>
            {bookings.map(b => (
              <Box key={b.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5,
                borderBottom: `1px solid rgba(255,255,255,0.04)`, '&:last-child': { borderBottom: 'none' } }}>
                <Typography sx={{ fontSize: '13px', fontWeight: 600, color: C.text, flex: 1 }}>{bookingLabel(b)}</Typography>
                {isGuestBooking(b) && onOpenGuest && (
                  <Button size="small" onClick={() => onOpenGuest(b, slot)}
                    sx={{ minWidth: 'auto', fontSize: '11px', color: C.purple, fontWeight: 700, px: 1 }}>
                    Детайли
                  </Button>
                )}
                <Button size="small" onClick={() => onRemoveClient(slot.id, b.client_id, b.client_name)}
                  sx={{ minWidth: 'auto', fontSize: '11px', color: '#F87171', fontWeight: 700, px: 1,
                    '&:hover': { background: 'rgba(248,113,113,0.1)' } }}>
                  {t('removeBtn') || 'Премахни'}
                </Button>
              </Box>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
        <Button variant="contained" onClick={handleSave} disabled={loading}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {loading ? <CircularProgress size={16} /> : t('saveBtn')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Add Client to Slot Dialog ──────────────────────────────────
function AddClientDialog({ open, onClose, onAdd, slot, realClients: allClients, t }) {
  // Archived clients (lapsed 6+ months, etc.) have no path to a valid plan —
  // don't offer them here, that's how a stale account ends up in a slot.
  const realClients = allClients.filter(c => !c.is_archived)
  const { auth } = useApp()
  const [selId,         setSelId]         = useState('')
  const [useCredit,     setUseCredit]     = useState(true)
  const [overrideUnpaid, setOverrideUnpaid] = useState(false)
  const [loading,       setLoading]       = useState(false)
  const [err,           setErr]           = useState('')
  const [guest,         setGuest]         = useState({})

  const selClient = realClients.find(c => c.id === selId)
  const isGuest = isGuestClientName(selClient?.name)

  function pickClient(id) {
    setSelId(id)
    // The free trial uses no credit.
    const c = realClients.find(x => x.id === id)
    if (isGuestClientName(c?.name)) setUseCredit(false)
  }

  async function handleAdd() {
    if (!selId) return
    if (isGuest && hasStaffToken() && !String(guest.name || '').trim()) { setErr('Въведи името на новия клиент'); return }
    setLoading(true); setErr('')
    const res = await onAdd(slot.id, selId, selClient.name, useCredit, overrideUnpaid, isGuest && hasStaffToken() ? cleanGuestInfo(guest) : null)
    setLoading(false)
    if (res?.error) { setErr(res.error); return }
    onClose(); setSelId(''); setUseCredit(true); setOverrideUnpaid(false); setGuest({})
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, color: C.text }}>{t('addToSlotTitle')}</DialogTitle>
      <DialogContent>
        {slot && (
          <Typography sx={{ fontSize: '13px', color: C.muted, mb: 2 }}>
            {slot.slot_date} · {fmtTime(slot.start_time)} – {fmtTime(slot.end_time)}
          </Typography>
        )}
        <FormControl fullWidth size="small" sx={{ mb: 2 }}>
          <InputLabel sx={{ color: C.muted }}>{t('selectClientLbl')}</InputLabel>
          <Select value={selId} onChange={e => pickClient(e.target.value)} label={t('selectClientLbl')}
            sx={{ color: C.text, '.MuiOutlinedInput-notchedOutline': { borderColor: C.border } }}>
            {realClients.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </Select>
        </FormControl>
        {isGuest && (
          <Box sx={{ mb: 2, p: 1.5, borderRadius: '12px', border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)' }}>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: C.muted, mb: 1.5 }}>
              Пробна тренировка: кой идва? Треньорът ще го види в графика.
            </Typography>
            <GuestFields value={guest} onChange={setGuest} />
          </Box>
        )}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <input type="checkbox" id="useCredit" checked={useCredit} onChange={e => setUseCredit(e.target.checked)} />
          <label htmlFor="useCredit" style={{ fontSize: '13px', color: C.muted, cursor: 'pointer' }}>
            {t('useCredit')}
          </label>
        </Box>
        {isFullAdmin(auth) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
            <input type="checkbox" id="overrideUnpaid" checked={overrideUnpaid} onChange={e => setOverrideUnpaid(e.target.checked)} />
            <label htmlFor="overrideUnpaid" style={{ fontSize: '13px', color: C.muted, cursor: 'pointer' }}>
              {t('overrideUnpaidLbl') || 'Пропусни блокировката за неплатен план'}
            </label>
          </Box>
        )}
        {err && <Typography sx={{ fontSize: '12px', color: '#F87171', mt: 1 }}>{err}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted }}>{t('cancelBtn')}</Button>
        <Button variant="contained" onClick={handleAdd} disabled={!selId || loading}
          sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
          {loading ? <CircularProgress size={16} /> : t('addClientToSlot')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ── Convert hex color to rgba ─────────────────────────────────
function hexRgba(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${a})`
}

// ── Slot Card inside a calendar cell — horizontal pill row ────
function SlotCell({ slot, adminMode, onEdit, onDelete, onAddClient, onRemoveClient, onOpenGuest, bookings = [] }) {
  const [hover,        setHover]        = useState(false)
  const [confirmDel,   setConfirmDel]   = useState(false)
  const { auth, realClients, setSelIdx, setCoachClientMode, setActiveSlotClients, setActiveSessionDate } = useApp()
  const color    = coachColor(slot.coach_name)
  const base     = color.txt
  const capacity = Math.min(slot.capacity || 3, 6)
  // Array of capacity length: filled with booking or null
  const cells    = Array.from({ length: capacity }, (_, i) => bookings[i] || null)

  function openClient(booking) {
    if (auth.role === 'client') return
    // Free trial: show who is coming instead of the shared placeholder profile.
    if (isGuestBooking(booking)) { onOpenGuest?.(booking, slot); return }
    const idx = realClients.findIndex(c => c.id === booking.client_id)
    if (idx >= 0) {
      setSelIdx(idx)
      // Opened from the admin Schedule grid, not "Днес"/"Следваща смяна" — no
      // stale quick-switch siblings from a previous session-view visit.
      setActiveSlotClients([])
      setActiveSessionDate(null)
      setCoachClientMode(true)
    }
  }

  const [showActions, setShowActions] = useState(false)

  return (
    <Box
      onClick={adminMode ? (e) => { e.stopPropagation(); setShowActions(s => !s); setConfirmDel(false) } : undefined}
      onMouseLeave={() => { setShowActions(false); setConfirmDel(false) }}
      sx={{ position: 'relative', mb: '1px', userSelect: 'none', cursor: adminMode ? 'pointer' : 'default' }}
    >
      {/* Pills stacked vertically — booked=full card, empty=thin line */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
        {cells.map((booking, i) => (
          booking ? (
            <Box key={i} onClick={
              // Trial guest: tapping the pill opens who is coming, for admins too.
              isGuestBooking(booking)
                ? (e) => { e.stopPropagation(); onOpenGuest?.(booking, slot) }
                : (adminMode ? undefined : () => openClient(booking))
            } sx={{
              borderRadius: '4px',
              px: '3px', py: '1px',
              background: hexRgba(base, 0.30),
              border: `1px solid ${hexRgba(base, 0.58)}`,
              overflow: 'hidden',
            }}>
              <Typography sx={{
                fontSize: '8px', fontWeight: 700,
                color: base,
                lineHeight: 1.15,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}>
                {bookingLabel(booking)}
              </Typography>
            </Box>
          ) : (
            <Box key={i} sx={{
              borderRadius: '3px',
              height: '5px',
              background: hexRgba(base, 0.07),
              border: `1px solid ${hexRgba(base, 0.15)}`,
            }} />
          )
        ))}
      </Box>

      {/* Admin action buttons — shown on tap (mobile) or hover (desktop) */}
      {adminMode && showActions && !confirmDel && (
        <Box sx={{
          position: 'absolute', inset: 0, borderRadius: '5px',
          background: 'rgba(12,10,9,0.88)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1,
          zIndex: 10,
        }}>
          <IconButton size="small"
            onClick={e => { e.stopPropagation(); onAddClient(slot); setShowActions(false) }}
            sx={{ p: '6px', color: C.purple, background: 'rgba(200,197,255,0.12)', borderRadius: '8px' }}>
            <PersonAddIcon sx={{ fontSize: 20 }} />
          </IconButton>
          <IconButton size="small"
            onClick={e => { e.stopPropagation(); onEdit(slot); setShowActions(false) }}
            sx={{ p: '6px', color: C.purple, background: 'rgba(200,197,255,0.12)', borderRadius: '8px' }}>
            <EditIcon sx={{ fontSize: 20 }} />
          </IconButton>
          <IconButton size="small"
            onClick={e => { e.stopPropagation(); setConfirmDel(true); setShowActions(false) }}
            sx={{ p: '6px', color: '#F87171', background: 'rgba(248,113,113,0.12)', borderRadius: '8px' }}>
            <DeleteOutlineIcon sx={{ fontSize: 20 }} />
          </IconButton>
        </Box>
      )}

      {/* Delete confirmation overlay */}
      {confirmDel && (
        <Box sx={{
          position: 'absolute', inset: 0, borderRadius: '5px',
          background: 'rgba(12,10,9,0.92)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
          zIndex: 10,
        }}>
          <Button size="small"
            onClick={e => { e.stopPropagation(); onDelete(slot.id); setConfirmDel(false) }}
            sx={{ fontSize: '11px', fontWeight: 700, color: '#F87171', minWidth: 0, px: 1, py: 0.25 }}>
            Трий
          </Button>
          <Button size="small"
            onClick={e => { e.stopPropagation(); setConfirmDel(false) }}
            sx={{ fontSize: '11px', color: C.muted, minWidth: 0, px: 1, py: 0.25 }}>
            Назад
          </Button>
        </Box>
      )}
    </Box>
  )
}

// ── Main Schedule Page ─────────────────────────────────────────
export default function Schedule() {
  const { auth, coaches: allCoaches, realClients, t, lang, showSnackbar } = useApp()
  const coaches = useMemo(
    () => allCoaches.filter(c => SCHEDULABLE_COACHES.includes(c.name)),
    [allCoaches]
  )
  const {
    slots, slotBookings,
    loadSlots, loadSlotBookings,
    createSlot, createShiftSlots,
    updateSlot, deleteSlot,
    adminAddToSlot, adminRemoveFromSlot, updateGuestInfo,
    allPlans, loadAllPlans,
  } = useBooking()

  // Load all studio plans once so the "add client" picker can be limited to
  // clients with an ACTIVE plan (8/12/unlimited) — freemium/lead users without
  // a plan must not appear in the schedule.
  useEffect(() => { loadAllPlans() }, [loadAllPlans])

  // Only clients with an active studio plan can be booked into a slot.
  const studioClients = useMemo(() => {
    const activeIds = new Set(
      (allPlans || []).filter(isPlanActive).map(p => p.client_id)
    )
    return realClients.filter(c => activeIds.has(c.id))
  }, [realClients, allPlans])

  const admin = isAdmin(auth)
  const today = isoToday()

  const [viewStart,    setViewStart]    = useState(today)
  const [loaded,       setLoaded]       = useState(false)
  const [editTarget,   setEditTarget]   = useState(null)
  const [addTarget,    setAddTarget]    = useState(null)
  const [showEditDlg,  setShowEditDlg]  = useState(false)
  const [showAddDlg,   setShowAddDlg]   = useState(false)
  const [showShiftDlg, setShowShiftDlg] = useState(false)
  const [guestView,    setGuestView]    = useState(null) // { booking, slot } for a "Нов клиент" trial
  const [cellTarget,   setCellTarget]   = useState(null) // { date, hour }
  const [showCellDlg,  setShowCellDlg]  = useState(false)

  const viewDates = [viewStart, addDays(viewStart, 1), addDays(viewStart, 2)]

  // Load slots whenever the view changes
  useEffect(() => {
    setLoaded(false)
    async function load() {
      const end     = addDays(viewStart, 2)
      const fetched = await loadSlots(viewStart, end)
      if (fetched.length > 0) await loadSlotBookings(fetched.map(s => s.id))
      setLoaded(true)
    }
    load()
  }, [viewStart])

  // Group slots by date so the grid can look them up quickly
  const slotsMap = useMemo(() => {
    const m = {}
    for (const s of slots) {
      if (!m[s.slot_date]) m[s.slot_date] = []
      m[s.slot_date].push(s)
    }
    return m
  }, [slots])

  // ── Handlers ────────────────────────────────────────────────
  function refreshView() {
    const end = addDays(viewStart, 2)
    return loadSlots(viewStart, end).then(fetched => {
      if (fetched.length > 0) loadSlotBookings(fetched.map(s => s.id))
    })
  }

  async function handleCreateSlot(data) {
    const res = await createSlot(data)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('slotSavedMsg'))
    await refreshView()
    return res
  }

  async function handleCreateShift(data) {
    const res = await createShiftSlots(data)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    if (res?.created > 0) {
      showSnackbar(`✓ ${res.created} часа добавени`)
      await refreshView()
    }
    return res
  }

  async function handleUpdateSlot(slotId, patch) {
    const res = await updateSlot(slotId, patch)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return res }
    showSnackbar(t('slotSavedMsg'))
    await refreshView()
    return res
  }

  async function handleDeleteSlot(slotId) {
    const res = await deleteSlot(slotId)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return }
    showSnackbar(t('slotDeletedMsg'))
    await refreshView()
  }

  async function handleRemoveClient(slotId, clientId, clientName) {
    if (!confirm(`${t('removeClientConfirm') || 'Премахни'} ${clientName}?`)) return
    const res = await adminRemoveFromSlot(slotId, clientId, true)
    if (res?.error) { showSnackbar('Грешка: ' + res.error); return }
    showSnackbar(`${clientName} ${t('removedFromSlot') || 'премахнат'}`)
    await refreshView()
  }

  async function handleAddClient(slotId, clientId, clientName, useCredit, overrideUnpaid, guestInfo) {
    const res = await adminAddToSlot(slotId, clientId, clientName, useCredit, overrideUnpaid, guestInfo)
    if (!res?.error) showSnackbar(`${guestInfo?.name || clientName} добавен в часа`)
    return res
  }

  // ── Day-column header ───────────────────────────────────────
  function DayHeader({ date }) {
    const isToday_ = date === today
    const [y, m, day] = date.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1, day))
    const wd = lang === 'bg' ? WEEKDAYS_BG[d.getUTCDay()] : WEEKDAYS_EN[d.getUTCDay()]
    return (
      <Box sx={{ borderLeft: `1px solid ${C.border}`, py: 0.5, textAlign: 'center' }}>
        <Typography sx={{
          fontSize: '9px', fontWeight: 700, textTransform: 'uppercase',
          letterSpacing: '0.5px', color: isToday_ ? C.purple : C.muted, lineHeight: 1,
        }}>
          {wd}
        </Typography>
        <Box sx={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 24, height: 24, borderRadius: '50%', mt: 0.25,
          background: isToday_ ? C.primary : 'transparent',
        }}>
          <Typography sx={{ fontSize: '13px', fontWeight: 800, color: isToday_ ? '#0f1c11' : C.text, lineHeight: 1 }}>
            {d.getUTCDate()}
          </Typography>
        </Box>
      </Box>
    )
  }

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto' }}>
      {/* ── Page header ──────────────────────────────── */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, gap: 1 }}>
        {/* Navigation */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {viewStart !== today && (
            <Button size="small" onClick={() => setViewStart(today)}
              sx={{ color: C.muted, fontSize: '11px', textTransform: 'none', px: 1, py: 0.25,
                border: `1px solid ${C.border}`, borderRadius: '8px', minWidth: 0 }}>
              Днес
            </Button>
          )}
          <IconButton onClick={() => setViewStart(addDays(viewStart, -3))} size="small"
            sx={{ color: C.muted, border: `1px solid ${C.border}`, borderRadius: '8px', p: 0.5 }}>
            <ChevronLeftIcon sx={{ fontSize: 18 }} />
          </IconButton>
          <Typography sx={{ fontSize: '11px', color: C.muted, minWidth: 95, textAlign: 'center' }}>
            {viewStart} – {addDays(viewStart, 2)}
          </Typography>
          <IconButton onClick={() => setViewStart(addDays(viewStart, 3))} size="small"
            sx={{ color: C.muted, border: `1px solid ${C.border}`, borderRadius: '8px', p: 0.5 }}>
            <ChevronRightIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {admin && (
          <Button
            startIcon={<BoltIcon sx={{ fontSize: '13px !important' }} />}
            onClick={() => setShowShiftDlg(true)}
            size="small"
            sx={{
              background: 'rgba(255,184,122,0.12)', color: C.orange,
              fontWeight: 700, fontSize: '11px', borderRadius: '8px',
              border: '1px solid rgba(255,184,122,0.25)',
              px: 1, py: 0.25, textTransform: 'none', minWidth: 0,
              '&:hover': { background: 'rgba(255,184,122,0.2)' },
            }}
          >
            Нова смяна
          </Button>
          )}
        </Box>
      </Box>

      {/* ── Calendar Grid ─────────────────────────────── */}
      <Paper sx={{ borderRadius: '16px', border: `1px solid ${C.border}`, overflow: 'hidden' }}>
        {/* Day header row */}
        <Box sx={{
          display: 'grid', gridTemplateColumns: '36px repeat(3, 1fr)',
          borderBottom: `2px solid ${C.border}`,
          background: C.card, position: 'sticky', top: 0, zIndex: 2,
        }}>
          <Box /> {/* spacer for time column */}
          {viewDates.map(d => <DayHeader key={d} date={d} />)}
        </Box>

        {/* Loading spinner */}
        {!loaded ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress size={28} sx={{ color: C.primary }} />
          </Box>
        ) : (
          HOURS.map(hour => (
            <Box key={hour} sx={{
              display: 'grid',
              gridTemplateColumns: '36px repeat(3, 1fr)',
              borderBottom: `1px solid ${C.border}`,
              '&:last-child': { borderBottom: 'none' },
              minHeight: 28,
            }}>
              {/* Time label */}
              <Box sx={{
                display: 'flex', alignItems: 'flex-start',
                justifyContent: 'flex-end', pr: '3px', pt: '3px',
                borderRight: `1px solid ${C.border}`,
              }}>
                <Typography sx={{ fontSize: '9px', color: C.muted, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {p2(hour)}:00
                </Typography>
              </Box>

              {/* 3 day cells */}
              {viewDates.map(date => {
                const cellSlots = (slotsMap[date] || []).filter(s =>
                  s.start_time.startsWith(p2(hour))
                )
                const isEmpty = cellSlots.length === 0
                return (
                  <Box
                    key={date}
                    onClick={admin && isEmpty ? () => { setCellTarget({ date, hour }); setShowCellDlg(true) } : undefined}
                    sx={{
                      borderLeft: `1px solid ${C.border}`,
                      p: '2px 3px',
                      minHeight: 22,
                      minWidth: 0, overflow: 'hidden',
                      cursor: admin && isEmpty ? 'pointer' : 'default',
                      '&:hover': admin && isEmpty ? { background: C.primaryA5 } : {},
                      display: 'flex', flexDirection: 'column', position: 'relative',
                    }}
                  >
                    {cellSlots.map(slot => (
                      <SlotCell
                        key={slot.id}
                        slot={slot}
                        adminMode={admin}
                        bookings={slotBookings[slot.id] || []}
                        onEdit={s => { setEditTarget(s); setShowEditDlg(true) }}
                        onDelete={handleDeleteSlot}
                        onAddClient={s => { setAddTarget(s); setShowAddDlg(true) }}
                        onRemoveClient={handleRemoveClient}
                        onOpenGuest={(booking, slot) => setGuestView({ booking, slot })}
                      />
                    ))}
                    {/* "+" hint for empty admin cells — always visible */}
                    {admin && isEmpty && (
                      <Box sx={{
                        position: 'absolute', inset: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        opacity: 0.4,
                      }}>
                        <AddIcon sx={{ fontSize: 18, color: C.muted }} />
                      </Box>
                    )}
                  </Box>
                )
              })}
            </Box>
          ))
        )}
      </Paper>

      {/* ── Dialogs ───────────────────────────────────── */}
      <QuickShiftDialog
        open={showShiftDlg}
        onClose={() => setShowShiftDlg(false)}
        onSave={handleCreateShift}
        coaches={coaches}
        defaultDate={viewStart}
        t={t}
      />

      {showCellDlg && cellTarget && (
        <CellAddDialog
          open={showCellDlg}
          onClose={() => setShowCellDlg(false)}
          onSave={handleCreateSlot}
          coaches={coaches}
          date={cellTarget.date}
          hour={cellTarget.hour}
          t={t}
        />
      )}

      {showEditDlg && editTarget && (
        <EditSlotDialog
          open={showEditDlg}
          onClose={() => setShowEditDlg(false)}
          onSave={handleUpdateSlot}
          slot={editTarget}
          coaches={coaches}
          bookings={editTarget ? (slotBookings[editTarget.id] || []) : []}
          onRemoveClient={handleRemoveClient}
          onOpenGuest={(booking, slot) => setGuestView({ booking, slot })}
          t={t}
        />
      )}

      {showAddDlg && addTarget && (
        <AddClientDialog
          open={showAddDlg}
          onClose={() => setShowAddDlg(false)}
          onAdd={handleAddClient}
          slot={addTarget}
          realClients={studioClients}
          t={t}
        />
      )}

      <GuestInfoDialog
        open={!!guestView}
        onClose={() => setGuestView(null)}
        // Re-read from state so an edit shows immediately.
        booking={guestView ? ((slotBookings[guestView.slot.id] || []).find(b => b.id === guestView.booking.id) || guestView.booking) : null}
        slot={guestView?.slot}
        onSave={updateGuestInfo}
      />
    </Box>
  )
}
