import { useEffect, useState } from 'react'
import {
  Box, Typography, Button, TextField, Dialog, DialogTitle, DialogContent, DialogActions, CircularProgress,
} from '@mui/material'
import { C } from '../theme'
import { staffCall, hasStaffToken, StaffAuthError, STAFF_RELOGIN_MSG } from '../lib/staffApi'

const RED = '#F87171'
const inputSx = {
  '& .MuiInputBase-input':              { color: C.text },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
  '& .MuiInputLabel-root':              { color: C.muted },
}

// "Важно за клиента" — health limits, goal, notes. Shown at the top of the
// client the moment a coach opens them. Health notes are GDPR special-category
// data, so this goes through staff-data, never the public anon key.
export default function ClientCoachCard({ clientId }) {
  const [card, setCard] = useState(null)
  const [state, setState] = useState('loading') // loading | ready | relogin | error
  const [edit, setEdit] = useState(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    setCard(null)
    if (!hasStaffToken()) { setState('relogin'); return }
    setState('loading')
    staffCall('card.get', { client_id: clientId })
      .then(d => { if (alive) { setCard(d.card); setState('ready') } })
      .catch(e => { if (alive) setState(e instanceof StaffAuthError ? 'relogin' : 'error') })
    return () => { alive = false }
  }, [clientId])

  async function save() {
    setSaving(true); setErr('')
    try {
      const d = await staffCall('card.save', { client_id: clientId, ...edit })
      setCard(d.card); setEdit(null)
    } catch (e) {
      setErr(e instanceof StaffAuthError ? STAFF_RELOGIN_MSG : 'Не се записа. Опитай пак.')
    } finally { setSaving(false) }
  }

  if (state === 'relogin') {
    return (
      <Box sx={{ mb: 2, p: 1.5, borderRadius: '12px', border: `1px dashed ${C.border}` }}>
        <Typography sx={{ fontSize: '12.5px', color: C.muted }}>Важно за клиента: {STAFF_RELOGIN_MSG}</Typography>
      </Box>
    )
  }
  if (state === 'loading') return null

  const has = card && (card.health || card.goal || card.notes)
  const label = (txt, color = C.muted) => (
    <Typography sx={{ fontSize: '10.5px', fontWeight: 800, color, textTransform: 'uppercase', letterSpacing: '0.6px', mb: 0.25 }}>{txt}</Typography>
  )

  return (
    <>
      {has ? (
        <Box onClick={() => setEdit({ health: card.health || '', goal: card.goal || '', notes: card.notes || '' })}
          sx={{ mb: 2, p: 1.75, borderRadius: '14px', cursor: 'pointer', background: 'rgba(255,255,255,0.03)',
            border: `1px solid ${card.health ? 'rgba(248,113,113,0.55)' : C.border}` }}>
          {card.health && (
            <Box sx={{ mb: card.goal || card.notes ? 1.25 : 0 }}>
              {label('Здраве / ограничения', RED)}
              <Typography sx={{ fontSize: '14px', color: C.text, fontWeight: 700, whiteSpace: 'pre-wrap' }}>{card.health}</Typography>
            </Box>
          )}
          {card.goal && (
            <Box sx={{ mb: card.notes ? 1.25 : 0 }}>
              {label('Цел')}
              <Typography sx={{ fontSize: '13.5px', color: C.text, whiteSpace: 'pre-wrap' }}>{card.goal}</Typography>
            </Box>
          )}
          {card.notes && (
            <Box>
              {label('Бележки')}
              <Typography sx={{ fontSize: '13px', color: C.text, whiteSpace: 'pre-wrap' }}>{card.notes}</Typography>
            </Box>
          )}
          {card.updated_by && (
            <Typography sx={{ fontSize: '10.5px', color: C.muted, mt: 1 }}>
              Последно: {card.updated_by}, {new Date(card.updated_at).toLocaleDateString('bg-BG')}
            </Typography>
          )}
        </Box>
      ) : (
        <Button size="small" onClick={() => setEdit({ health: '', goal: '', notes: '' })}
          sx={{ mb: 2, color: C.purple, fontWeight: 700, textTransform: 'none', pl: 0 }}>
          + Важно за клиента (здраве, цел)
        </Button>
      )}
      {state === 'error' && (
        <Typography sx={{ fontSize: '12px', color: RED, mb: 1 }}>Картата не се зареди. Опитай пак по-късно.</Typography>
      )}

      <Dialog open={!!edit} onClose={() => setEdit(null)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
        <DialogTitle sx={{ fontWeight: 700, fontStyle: 'italic', color: C.text }}>Важно за клиента</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, pt: '8px !important' }}>
          {edit && (
            <>
              <TextField label="Здраве / ограничения" size="small" multiline minRows={2}
                placeholder="напр. дискова херния L5, болка в дясно коляно"
                value={edit.health} onChange={e => setEdit({ ...edit, health: e.target.value })} sx={inputSx} />
              <TextField label="Цел" size="small" multiline minRows={1}
                value={edit.goal} onChange={e => setEdit({ ...edit, goal: e.target.value })} sx={inputSx} />
              <TextField label="Бележки" size="small" multiline minRows={2}
                value={edit.notes} onChange={e => setEdit({ ...edit, notes: e.target.value })} sx={inputSx} />
              <Typography sx={{ fontSize: '11px', color: C.muted }}>
                Вижда се само от треньорите. Пиши само това, което е нужно за безопасна тренировка.
              </Typography>
            </>
          )}
          {err && <Typography sx={{ fontSize: '12px', color: RED }}>{err}</Typography>}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setEdit(null)} sx={{ color: C.muted }}>Отказ</Button>
          <Button variant="contained" onClick={save} disabled={saving}
            sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
            {saving ? <CircularProgress size={16} /> : 'Запази'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
