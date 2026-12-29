import { useEffect, useState } from 'react'
import {
  Box, Typography, Button, TextField, Paper, Dialog, DialogTitle, DialogContent, DialogActions,
  CircularProgress, IconButton,
} from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import { C } from '../theme'
import { DB } from '../lib/db'
import { isoToday } from '../lib/bookingUtils'

export const TEST_EXERCISES = [
  { key: 'squat',  label: 'Клек' },
  { key: 'pushup', label: 'Лицеви опори' },
  { key: 'pullup', label: 'Набирания' },
]

const inputSx = {
  '& .MuiInputBase-input':              { color: C.text },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: C.border },
  '& .MuiInputLabel-root':              { color: C.muted },
  '& .MuiInputBase-input::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' },
}

const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}` }
const fmtVal = (r) => [r.reps != null ? `${r.reps} повт.` : null, r.weight_kg != null ? `${Number(r.weight_kg)} кг` : null].filter(Boolean).join(' · ') || '—'

// One comparable number per test: kg × reps when both exist, else reps, else kg.
const score = (r) => (r.reps != null && r.weight_kg != null && Number(r.weight_kg) > 0)
  ? Number(r.weight_kg) * r.reps : (r.reps ?? Number(r.weight_kg ?? 0))

function Spark({ values }) {
  if (values.length < 2) return null
  const w = 90, h = 26, min = Math.min(...values), max = Math.max(...values), span = max - min || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 3 - ((v - min) / span) * (h - 6)}`).join(' ')
  return <svg width={w} height={h}><polyline points={pts} fill="none" stroke={C.primary} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>
}

// "Контролни тестове": the coach logs a max-effort test now and then; this
// shows how each key lift moves. Kept separate from the free-text workout log,
// which is too abbreviated ("бг клек + бедрен сгъвач") to chart reliably.
export default function ExerciseTests({ clientId, coachName }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [add, setAdd] = useState(null) // { exercise, reps, weight_kg, test_date, notes }
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [openEx, setOpenEx] = useState(null)

  async function load() {
    try {
      const r = await DB.selectAll('exercise_tests', `&client_id=eq.${clientId}&order=test_date.asc,created_at.asc&limit=1000`)
      setRows(r || [])
    } catch { /* keep previous */ } finally { setLoading(false) }
  }
  useEffect(() => { setLoading(true); load() }, [clientId]) // eslint-disable-line

  async function save() {
    const reps = add.reps === '' ? null : Math.round(Number(add.reps))
    const kg = add.weight_kg === '' ? null : Number(String(add.weight_kg).replace(',', '.'))
    if ((reps == null || Number.isNaN(reps)) && (kg == null || Number.isNaN(kg))) { setErr('Въведи повторения или килограми'); return }
    setSaving(true); setErr('')
    try {
      await DB.insert('exercise_tests', {
        client_id: clientId, exercise: add.exercise, test_date: add.test_date,
        reps: Number.isNaN(reps) ? null : reps, weight_kg: Number.isNaN(kg) ? null : kg,
        notes: add.notes.trim() || null, coach: coachName || null,
      })
      setAdd(null); await load()
    } catch { setErr('Не се записа. Опитай пак.') } finally { setSaving(false) }
  }

  async function remove(id) {
    try { await DB.deleteById('exercise_tests', id); await load() } catch { /* ignore */ }
  }

  const startAdd = (exercise) => { setErr(''); setAdd({ exercise, reps: '', weight_kg: '', test_date: isoToday(), notes: '' }) }

  return (
    <Paper sx={{ p: 2.5, border: `1px solid ${C.border}`, borderRadius: '16px' }}>
      <Typography variant="h3" sx={{ mb: 0.5 }}>Контролни тестове</Typography>
      <Typography sx={{ fontSize: '12px', color: C.muted, mb: 1.5 }}>
        Веднъж месечно: максимум повторения (и тежест, ако има).
      </Typography>
      {loading ? <CircularProgress size={18} /> : TEST_EXERCISES.map(ex => {
        const list = rows.filter(r => r.exercise === ex.key)
        const last = list[list.length - 1], first = list[0]
        const delta = list.length > 1 ? score(last) - score(first) : null
        return (
          <Box key={ex.key} sx={{ py: 1.25, borderTop: `1px solid ${C.border}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ flex: 1, minWidth: 0, cursor: list.length ? 'pointer' : 'default' }}
                onClick={() => list.length && setOpenEx(openEx === ex.key ? null : ex.key)}>
                <Typography sx={{ fontSize: '14px', fontWeight: 700, color: C.text }}>{ex.label}</Typography>
                <Typography sx={{ fontSize: '12.5px', color: C.muted }}>
                  {last ? `${fmtVal(last)} · ${fmtDate(last.test_date)}` : 'Няма тест'}
                  {delta != null && (
                    <span style={{ color: delta > 0 ? C.primary : delta < 0 ? '#F87171' : C.muted, fontWeight: 700 }}>
                      {'  '}{delta > 0 ? '▲' : delta < 0 ? '▼' : '='} от {fmtDate(first.test_date)}
                    </span>
                  )}
                </Typography>
              </Box>
              <Spark values={list.slice(-8).map(score)} />
              <Button size="small" onClick={() => startAdd(ex.key)}
                sx={{ minWidth: 'auto', color: C.purple, fontWeight: 700, textTransform: 'none' }}>+ Тест</Button>
            </Box>
            {openEx === ex.key && (
              <Box sx={{ mt: 1, pl: 1 }}>
                {[...list].reverse().map(r => (
                  <Box key={r.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.25 }}>
                    <Typography sx={{ fontSize: '12.5px', color: C.muted, minWidth: 64 }}>{fmtDate(r.test_date)}</Typography>
                    <Typography sx={{ fontSize: '12.5px', color: C.text, flex: 1 }}>
                      {fmtVal(r)}{r.notes ? ` · ${r.notes}` : ''}{r.coach ? ` · ${r.coach}` : ''}
                    </Typography>
                    <IconButton size="small" onClick={() => remove(r.id)} sx={{ color: C.muted, p: '2px' }}>
                      <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )
      })}

      <Dialog open={!!add} onClose={() => setAdd(null)} maxWidth="xs" fullWidth
        PaperProps={{ sx: { borderRadius: '20px', background: C.card, border: `1px solid ${C.border}` } }}>
        <DialogTitle sx={{ fontWeight: 700, fontStyle: 'italic', color: C.text }}>
          Тест: {TEST_EXERCISES.find(e => e.key === add?.exercise)?.label}
        </DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, pt: '8px !important' }}>
          {add && (
            <>
              <Box sx={{ display: 'flex', gap: 1.5 }}>
                <TextField label="Повторения" size="small" type="number" inputProps={{ min: 0, inputMode: 'numeric' }}
                  value={add.reps} onChange={e => setAdd({ ...add, reps: e.target.value })} sx={inputSx} />
                <TextField label="Тежест, кг" size="small" inputProps={{ inputMode: 'decimal' }}
                  placeholder="по желание"
                  value={add.weight_kg} onChange={e => setAdd({ ...add, weight_kg: e.target.value })} sx={inputSx} />
              </Box>
              <TextField label="Дата" size="small" type="date" InputLabelProps={{ shrink: true }}
                value={add.test_date} onChange={e => setAdd({ ...add, test_date: e.target.value })} sx={inputSx} />
              <TextField label="Бележка" size="small" placeholder="напр. с ластик, до 90°"
                value={add.notes} onChange={e => setAdd({ ...add, notes: e.target.value })} sx={inputSx} />
            </>
          )}
          {err && <Typography sx={{ fontSize: '12px', color: '#F87171' }}>{err}</Typography>}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setAdd(null)} sx={{ color: C.muted }}>Отказ</Button>
          <Button variant="contained" onClick={save} disabled={saving}
            sx={{ background: C.primary, color: '#0f1c11', fontWeight: 700 }}>
            {saving ? <CircularProgress size={16} /> : 'Запази'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  )
}
