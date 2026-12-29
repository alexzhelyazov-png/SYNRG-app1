import { useEffect, useState } from 'react'
import {
  Box, Typography, Button, TextField, Dialog, DialogTitle, DialogContent, DialogActions,
  CircularProgress,
} from '@mui/material'
import { C } from '../theme'
import { fmtTime } from '../lib/bookingUtils'
import { cleanGuestInfo } from '../lib/guestBooking'
import { hasStaffToken, STAFF_RELOGIN_MSG } from '../lib/staffApi'

function ReloginNote() {
  return (
    <Typography sx={{ fontSize: '13px', color: C.orange || '#FFB87A', p: 1.5, borderRadius: '10px', border: `1px solid ${C.border}` }}>
      {STAFF_RELOGIN_MSG}
    </Typography>
  )
}

const inputSx = {
  '& .MuiInputBase-input':              { color: C.text },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
  '& .MuiInputLabel-root':              { color: C.muted },
}

// Name / phone / notes for a free trial.
export function GuestFields({ value, onChange }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  if (!hasStaffToken()) return <ReloginNote />

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <TextField label="Име" size="small" value={value.name || ''} onChange={set('name')} sx={inputSx} />
      <TextField label="Телефон" size="small" value={value.phone || ''} onChange={set('phone')} sx={inputSx} />
      <TextField label="Какво знаем от разговора" size="small" multiline minRows={3}
        placeholder="Цел, болки, травми, с какво се занимава…"
        value={value.notes || ''} onChange={set('notes')} sx={inputSx} />
    </Box>
  )
}

// What the coach sees when tapping a "Нов клиент" booking.
export default function GuestInfoDialog({ open, onClose, booking, slot, onSave }) {
  const info = booking?.guest_info || {}
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(info)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (open) { setDraft(booking?.guest_info || {}); setEditing(!booking?.guest_info); setErr('') }
  }, [open, booking])

  async function save() {
    setSaving(true); setErr('')
    const res = await onSave(booking, cleanGuestInfo(draft))
    setSaving(false)
    if (res?.error) { setErr(res.error); return }
    setEditing(false)
  }

  const row = (label, val) => val ? (
    <Box sx={{ mb: 1.5 }}>
      <Typography sx={{ fontSize: '11px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px' }}>{label}</Typography>
      <Typography sx={{ fontSize: '14px', color: C.text, whiteSpace: 'pre-wrap' }}>{val}</Typography>
    </Box>
  ) : null

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth
      PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
      <DialogTitle sx={{ fontWeight: 700, fontStyle: 'italic', color: C.text, pb: 0.5 }}>
        Нов клиент · пробна тренировка
      </DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        {slot && (
          <Typography sx={{ fontSize: '13px', color: C.muted, mb: 2 }}>
            {slot.slot_date} · {fmtTime(slot.start_time)}{slot.coach_name ? ` · ${slot.coach_name}` : ''}
          </Typography>
        )}
        {!hasStaffToken() ? (
          <ReloginNote />
        ) : editing ? (
          <GuestFields value={draft} onChange={setDraft} />
        ) : (
          <>
            {row('Име', info.name)}
            {info.phone && (
              <Box sx={{ mb: 1.5 }}>
                <Typography sx={{ fontSize: '11px', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.6px' }}>Телефон</Typography>
                <a href={`tel:${info.phone.replace(/\s+/g, '')}`} style={{ fontSize: '14px', color: C.primary, fontWeight: 700, textDecoration: 'none' }}>{info.phone}</a>
              </Box>
            )}
            {row('Какво знаем от разговора', info.notes)}
          </>
        )}
        {err && <Typography sx={{ fontSize: '12px', color: '#F87171', mt: 1 }}>{err}</Typography>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        {!hasStaffToken() ? (
          <Button variant="contained" onClick={onClose}
            sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>Затвори</Button>
        ) : editing ? (
          <>
            <Button onClick={() => (booking?.guest_info ? setEditing(false) : onClose())} sx={{ color: C.muted }}>Отказ</Button>
            <Button variant="contained" onClick={save} disabled={saving}
              sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
              {saving ? <CircularProgress size={16} /> : 'Запази'}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setEditing(true)} sx={{ color: C.muted }}>Редактирай</Button>
            <Button variant="contained" onClick={onClose}
              sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>Затвори</Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}
